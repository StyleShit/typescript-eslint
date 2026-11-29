import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import type { MessageIds, Options } from '../no-duplicate-type-constituents';

import { isSameAstNode } from '../no-duplicate-type-constituents';
import { filterListeners } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

type UnionOrIntersection = TSESTree.TSIntersectionType | TSESTree.TSUnionType;

/**
 * The tsgo implementation of `no-duplicate-type-constituents`.
 *
 * The rule asks after the type of every constituent, one round trip each
 * through the adapters, and reports a constituent that repeats an earlier
 * one's text or type, or an `undefined` in an optional parameter's union.
 * Here the constituents' types of the whole file are fetched in one request,
 * and only the unions and intersections that may report reach the rule's
 * own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { checker, getNativeNode } =
      ESLintUtils.getNativeParserServices(context).native;

    function mayReport(nodes: readonly UnionOrIntersection[]): boolean[] {
      const constituentLists = nodes.map(node =>
        node.parent.type === node.type ? [] : getConstituents(node),
      );
      const results = nodes.map(
        (node, index) =>
          isOptionalParameterType(node) ||
          constituentLists[index].some((constituent, constituentIndex) =>
            constituentLists[index]
              .slice(0, constituentIndex)
              .some(previous => isSameAstNode(previous, constituent)),
          ),
      );
      const typed = constituentLists.filter((_, index) => !results[index]);
      const flat = typed.flat();
      const types = flat.length
        ? checker.getTypeAtLocation(flat.map(getNativeNode))
        : [];
      let offset = 0;
      constituentLists.forEach((constituents, index) => {
        if (results[index]) {
          return;
        }
        const ids = types
          .slice(offset, offset + constituents.length)
          .map(type => type.id);
        offset += constituents.length;
        results[index] = new Set(ids).size !== ids.length;
      });
      return results;
    }

    return filterListeners(
      createDefault(context, options),
      [AST_NODE_TYPES.TSIntersectionType, AST_NODE_TYPES.TSUnionType],
      mayReport,
    );
  };
}

/** The constituents `checkDuplicate` compares, nested ones included. */
function getConstituents(node: UnionOrIntersection): TSESTree.TypeNode[] {
  return node.types.flatMap(constituent =>
    constituent.type === node.type
      ? [constituent, ...getConstituents(constituent)]
      : [constituent],
  );
}

/** A union in an optional parameter's annotation may list a needless `undefined`. */
function isOptionalParameterType(node: UnionOrIntersection): boolean {
  return (
    node.type === AST_NODE_TYPES.TSUnionType &&
    node.parent.type === AST_NODE_TYPES.TSTypeAnnotation &&
    node.parent.parent.type === AST_NODE_TYPES.Identifier &&
    node.parent.parent.optional
  );
}
