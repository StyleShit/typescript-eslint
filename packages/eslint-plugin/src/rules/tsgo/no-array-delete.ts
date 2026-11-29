import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import { filterListenersByType, someConstituentEach } from './utils';

/**
 * The tsgo implementation of `no-array-delete`.
 *
 * The rule reports deleting a member of an array or tuple type: object
 * types. Here the objects' types of the whole file are checked for that in a
 * batched request or two, instead of one round trip each, and only the
 * deletes of a possible array reach the rule's own listener.
 */
export function createTsgo<
  Options extends readonly unknown[],
  MessageIds extends string,
>(
  createDefault: ESLintUtils.RuleCreateWithOptions<Options, MessageIds>,
): ESLintUtils.RuleCreateWithOptions<Options, MessageIds> {
  return (context, options) => {
    const { api } = ESLintUtils.getNativeParserServices(context).native;
    return filterListenersByType(
      context,
      createDefault(context, options),
      ['UnaryExpression[operator="delete"]'],
      (node: TSESTree.UnaryExpression) =>
        node.argument.type === AST_NODE_TYPES.MemberExpression && [
          node.argument.object,
        ],
      types =>
        someConstituentEach(
          api,
          types,
          part => !(part.flags & TypeFlags.Primitive),
        ),
    );
  };
}
