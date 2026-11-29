import type { TSESTree, ESLintUtils } from '@typescript-eslint/utils';

import { AST_NODE_TYPES } from '@typescript-eslint/utils';

import type { MessageIds, Options } from '../no-unnecessary-type-assertion';

import { prefetchTypes } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

/**
 * The tsgo implementation of `no-unnecessary-type-assertion`.
 *
 * The rule asks after the asserted and the original type of every
 * assertion, one round trip each through the adapters. Here they're fetched
 * for the whole file in one request first, and the rule runs unchanged on
 * them.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const listeners = createDefault(context, options);
    return prefetchTypes(
      context,
      listeners,
      Object.keys(listeners),
      (
        node:
          | TSESTree.TSAsExpression
          | TSESTree.TSNonNullExpression
          | TSESTree.TSTypeAssertion,
      ) =>
        node.type === AST_NODE_TYPES.TSNonNullExpression
          ? [node.expression]
          : [node, node.expression],
    );
  };
}
