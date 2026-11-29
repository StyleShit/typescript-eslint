import type { TSESTree, ESLintUtils } from '@typescript-eslint/utils';

import { AST_NODE_TYPES } from '@typescript-eslint/utils';

import { prefetchTypes } from './utils';

/** The type nodes the rule asks after, flattening nested unions as it does. */
function getConstituentNodes(
  node: TSESTree.TSIntersectionType | TSESTree.TSUnionType,
): TSESTree.TypeNode[] {
  return node.types.flatMap(type =>
    type.type === AST_NODE_TYPES.TSUnionType
      ? getConstituentNodes(type)
      : [type],
  );
}

/**
 * The tsgo implementation of `no-redundant-type-constituents`.
 *
 * The rule asks after the type of every union and intersection constituent,
 * one round trip each through the adapters. Here they're fetched for the
 * whole file in one request first, and the rule runs unchanged on them.
 */
export function createTsgo<
  Options extends readonly unknown[],
  MessageIds extends string,
>(
  createDefault: ESLintUtils.RuleCreateWithOptions<Options, MessageIds>,
): ESLintUtils.RuleCreateWithOptions<Options, MessageIds> {
  return (context, options) =>
    prefetchTypes(
      context,
      createDefault(context, options),
      ['TSIntersectionType:exit', 'TSUnionType:exit'],
      getConstituentNodes,
    );
}
