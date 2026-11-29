import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import { filterListenersByType, mayContainAnyEach } from './utils';

/**
 * The tsgo implementation of `no-unsafe-assignment`.
 *
 * The rule asks after the receiver's type, often a contextual type, for
 * every assignment, one round trip each through the adapters. Yet it only
 * reports an assigned value whose type is `any` or has `any` among its type
 * arguments (`any[]` included). Here the assigned values of the whole file
 * are checked for that in a few batched requests, and only the assignments
 * that pass reach the rule's own listeners. Destructuring runs unchanged.
 */
export function createTsgo<
  Options extends readonly unknown[],
  MessageIds extends string,
>(
  createDefault: ESLintUtils.RuleCreateWithOptions<Options, MessageIds>,
): ESLintUtils.RuleCreateWithOptions<Options, MessageIds> {
  return (context, options) => {
    const { api, checker } =
      ESLintUtils.getNativeParserServices(context).native;
    return filterListenersByType(
      context,
      createDefault(context, options),
      [
        'AccessorProperty[value != null]',
        'ArrayExpression > SpreadElement',
        'AssignmentExpression[operator = "="], AssignmentPattern',
        'JSXAttribute[value != null]',
        'ObjectExpression > Property',
        'PropertyDefinition[value != null]',
        'VariableDeclarator[init != null]',
      ],
      (
        node:
          | TSESTree.AccessorProperty
          | TSESTree.AssignmentExpression
          | TSESTree.AssignmentPattern
          | TSESTree.JSXAttribute
          | TSESTree.Property
          | TSESTree.PropertyDefinition
          | TSESTree.SpreadElement
          | TSESTree.VariableDeclarator,
      ) => {
        switch (node.type) {
          case AST_NODE_TYPES.AccessorProperty:
          case AST_NODE_TYPES.Property:
          case AST_NODE_TYPES.PropertyDefinition:
            return node.value ? [node.value] : false;
          case AST_NODE_TYPES.AssignmentExpression:
          case AST_NODE_TYPES.AssignmentPattern:
            return isPattern(node.left) || [node.right];
          case AST_NODE_TYPES.JSXAttribute:
            return (
              node.value?.type === AST_NODE_TYPES.JSXExpressionContainer &&
              node.value.expression.type !==
                AST_NODE_TYPES.JSXEmptyExpression && [node.value.expression]
            );
          case AST_NODE_TYPES.SpreadElement:
            return [node.argument];
          case AST_NODE_TYPES.VariableDeclarator:
            return isPattern(node.id) || (node.init ? [node.init] : false);
        }
      },
      types => mayContainAnyEach(api, checker, types),
    );
  };
}

function isPattern(node: TSESTree.Node): boolean {
  return (
    node.type === AST_NODE_TYPES.ArrayPattern ||
    node.type === AST_NODE_TYPES.ObjectPattern
  );
}
