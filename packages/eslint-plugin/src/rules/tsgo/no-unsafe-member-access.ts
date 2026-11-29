import type { TSESTree, ESLintUtils } from '@typescript-eslint/utils';
import type { Type } from '@typescript/native/sync';

import { TypeFlags } from '@typescript/native/sync';

import type { MessageIds, Options } from '../no-unsafe-member-access';

import { filterListenersByType } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

/**
 * The tsgo implementation of `no-unsafe-member-access`.
 *
 * The rule asks after the object's type of every member access, one round
 * trip each through the adapters, and only reports an access whose object
 * (or computed property) is typed `any`. Here those types are fetched for the
 * whole file in one request, and only the accesses that pass reach the
 * rule's own listeners. An access inside an unsafe chain is still reported
 * once: by its own listener, or by the chain's.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const isAny = (types: readonly Type[]): boolean[] =>
      types.map(type => !!(type.flags & TypeFlags.Any));
    const accesses = filterListenersByType(
      context,
      createDefault(context, options),
      [
        'MemberExpression:not(TSClassImplements MemberExpression, TSInterfaceHeritage MemberExpression)',
      ],
      (node: TSESTree.MemberExpression) => [node.object],
      isAny,
    );
    return filterListenersByType(
      context,
      accesses,
      ['MemberExpression[computed = true] > *.property'],
      (node: TSESTree.Node) => [node],
      isAny,
    );
  };
}
