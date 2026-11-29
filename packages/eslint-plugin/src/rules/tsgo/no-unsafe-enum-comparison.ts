import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import { filterListenersByType, someConstituentEach } from './utils';

/**
 * The tsgo implementation of `no-unsafe-enum-comparison`.
 *
 * The rule asks after both sides' types of every comparison and switch case,
 * one round trip each through the adapters. It only reports a comparison
 * where a side has an enum literal among its union constituents. Here the
 * types of the whole file are checked for that in a batched request or two,
 * and only the comparisons that pass reach the rule's own listeners.
 */
export function createTsgo<
  Options extends readonly unknown[],
  MessageIds extends string,
>(
  createDefault: ESLintUtils.RuleCreateWithOptions<Options, MessageIds>,
): ESLintUtils.RuleCreateWithOptions<Options, MessageIds> {
  return (context, options) => {
    const { api } = ESLintUtils.getNativeParserServices(context).native;
    const listeners = createDefault(context, options);
    return filterListenersByType(
      context,
      listeners,
      Object.keys(listeners),
      (node: TSESTree.BinaryExpression | TSESTree.SwitchCase) =>
        node.type === AST_NODE_TYPES.BinaryExpression
          ? [node.left, node.right]
          : node.test != null && [node.parent.discriminant, node.test],
      types =>
        someConstituentEach(
          api,
          types,
          part => !!(part.flags & TypeFlags.EnumLiteral),
        ),
    );
  };
}
