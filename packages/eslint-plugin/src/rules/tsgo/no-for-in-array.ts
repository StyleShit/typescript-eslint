import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import { filterListenersByType, someConstituentEach } from './utils';

/** Types without a number index signature, even through their apparent type. */
const NOT_ARRAY_LIKE =
  TypeFlags.BigIntLike |
  TypeFlags.BooleanLike |
  TypeFlags.ESSymbolLike |
  TypeFlags.Never |
  TypeFlags.Null |
  TypeFlags.NumberLike |
  TypeFlags.Undefined |
  TypeFlags.Void;

/**
 * The tsgo implementation of `no-for-in-array`.
 *
 * The rule reports a `for...in` over an array-like type: one with a number
 * index and a numeric `length`, which no number, boolean or other such
 * primitive has. Here the iterated types of the whole file are checked for
 * that in a batched request or two, instead of a few round trips each, and
 * only the loops that pass reach the rule's own listener.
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
      [AST_NODE_TYPES.ForInStatement],
      (node: TSESTree.ForInStatement) => [node.right],
      types =>
        someConstituentEach(api, types, part => !(part.flags & NOT_ARRAY_LIKE)),
    );
  };
}
