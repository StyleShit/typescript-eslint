import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageIds, Options } from '../no-unsafe-unary-minus';

import { filterListenersByType, someConstituentEach } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

const ALLOWED =
  TypeFlags.Any | TypeFlags.BigIntLike | TypeFlags.Never | TypeFlags.NumberLike;

/**
 * The tsgo implementation of `no-unsafe-unary-minus`.
 *
 * The rule reports a negated value with a union constituent that isn't a
 * number, bigint, `any` or `never`. Here the negated values' types of the
 * whole file are checked for that in a batched request or two, instead of
 * one round trip each, and only the negations that pass reach the rule's
 * own listener.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api } = ESLintUtils.getNativeParserServices(context).native;
    return filterListenersByType(
      context,
      createDefault(context, options),
      [AST_NODE_TYPES.UnaryExpression],
      (node: TSESTree.UnaryExpression) =>
        node.operator === '-' && [node.argument],
      types => someConstituentEach(api, types, part => !(part.flags & ALLOWED)),
    );
  };
}
