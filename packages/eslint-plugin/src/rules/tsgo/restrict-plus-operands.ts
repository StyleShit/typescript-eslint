import type { TSESTree } from '@typescript-eslint/utils';
import type { Type } from '@typescript/native/sync';

import { ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageIds, Options } from '../restrict-plus-operands';

import { filterListeners } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

const KINDS = [
  TypeFlags.BigInt | TypeFlags.BigIntLiteral,
  TypeFlags.Number | TypeFlags.NumberLiteral,
  TypeFlags.String | TypeFlags.StringLiteral,
];

/** Which of `KINDS` the type's base literal type is, if one of them. */
function getKind(type: Type): number | undefined {
  return KINDS.find(kind => type.flags & kind && !(type.flags & ~kind));
}

/**
 * The tsgo implementation of `restrict-plus-operands`.
 *
 * The rule asks after both operands' (base literal) types of every `+`, a
 * few round trips each through the adapters, and allows two of the same
 * bigint, number or string type. Here the operands' types of the whole file
 * are fetched in one request, and only the additions that aren't plainly
 * of one kind reach the rule's own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { getTypesAtLocations } =
      ESLintUtils.getNativeParserServices(context).native;
    const listeners = createDefault(context, options);
    return filterListeners(
      listeners,
      Object.keys(listeners),
      (
        nodes: readonly (
          TSESTree.AssignmentExpression | TSESTree.BinaryExpression
        )[],
      ) => {
        const types = getTypesAtLocations(
          nodes.flatMap(node => [node.left, node.right]),
        );
        return nodes.map((_, index) => {
          const start = index * 2;
          const [left, right] = types.slice(start, start + 2);
          const kind = getKind(left);
          return kind == null || kind !== getKind(right);
        });
      },
    );
  };
}
