import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageIds, Options } from '../no-base-to-string';

import { filterListenersByType, someConstituentEach } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

/** Types whose `toString` is always useful to the rule. */
const PRIMITIVE =
  TypeFlags.Any |
  TypeFlags.BigIntLike |
  TypeFlags.BooleanLike |
  TypeFlags.ESSymbolLike |
  TypeFlags.Never |
  TypeFlags.Null |
  TypeFlags.NumberLike |
  TypeFlags.StringLike |
  TypeFlags.Undefined |
  TypeFlags.Void;

/**
 * The tsgo implementation of `no-base-to-string`.
 *
 * For every stringified value, the rule looks up the type's `toString`-like
 * properties and their declarations, a few round trips each through the
 * adapters. It never reports a value whose union constituents are all
 * primitives (or `any`), whose `toString` is the primitive's own. Here the
 * types of the whole file are checked for that in a batched request or two,
 * and only the nodes that pass reach the rule's own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api } = ESLintUtils.getNativeParserServices(context).native;
    const listeners = createDefault(context, options);
    return filterListenersByType(
      context,
      listeners,
      Object.keys(listeners),
      (
        node:
          | TSESTree.AssignmentExpression
          | TSESTree.BinaryExpression
          | TSESTree.CallExpression
          | TSESTree.Identifier
          | TSESTree.TemplateLiteral,
      ) => {
        switch (node.type) {
          case AST_NODE_TYPES.AssignmentExpression:
          case AST_NODE_TYPES.BinaryExpression:
            return [node.left, node.right];
          case AST_NODE_TYPES.CallExpression: {
            const argument = node.arguments.at(0);
            // `String(value)`; the rule checks it isn't shadowed.
            return (
              node.callee.type === AST_NODE_TYPES.Identifier &&
              // eslint-disable-next-line @typescript-eslint/internal/prefer-ast-types-enum
              node.callee.name === 'String' &&
              argument != null &&
              argument.type !== AST_NODE_TYPES.SpreadElement && [argument]
            );
          }
          case AST_NODE_TYPES.Identifier:
            // The `join`, `toString` or `toLocaleString` of a call.
            return [(node.parent as TSESTree.MemberExpression).object];
          case AST_NODE_TYPES.TemplateLiteral:
            return (
              node.parent.type !== AST_NODE_TYPES.TaggedTemplateExpression &&
              node.expressions
            );
        }
      },
      types =>
        someConstituentEach(api, types, part => !(part.flags & PRIMITIVE)),
    );
  };
}
