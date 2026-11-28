import type { TSESTree } from '@typescript-eslint/utils';
import type { Type } from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { SyntaxKind } from '@typescript/native/ast';

import type { MessageIds, Options } from '../unbound-method';

import { isSafeUse } from '../unbound-method';
import {
  batchEach,
  distinct,
  filterListener,
  getIntersectionConstituents,
  getUnionConstituents,
} from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

/** The declarations `checkIfMethod` can consider dangerous. */
const METHOD_LIKE_KINDS = new Set<number>([
  SyntaxKind.MethodDeclaration,
  SyntaxKind.MethodSignature,
  SyntaxKind.PropertyAssignment,
  SyntaxKind.PropertyDeclaration,
]);

/**
 * The tsgo implementation of `unbound-method`.
 *
 * For each member access that isn't called, the rule asks after the object's
 * symbol, its type, built-in-ness and the property per constituent, one round
 * trip per step through the adapters. It only reports a property declared as
 * a method, or as a property that may hold a function expression. Here those
 * declarations are looked up for every member access of the file in a few
 * batched requests, and only accesses that may name one reach the rule's own
 * `MemberExpression` listener. Destructuring is filtered the same way,
 * with the same property lookups the rule makes.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker, getNativeNode } =
      ESLintUtils.getNativeParserServices(context).native;

    /** Whether each property lookup finds a method-like declaration. */
    function namesMethodEach(
      lookups: readonly { name: string; type: Type }[],
    ): boolean[] {
      return batchEach(api, lookups, ({ name, type }) =>
        type.getProperty.gen(name),
      ).map(property => {
        const kind = property?.valueDeclaration?.kind;
        return kind != null && METHOD_LIKE_KINDS.has(kind);
      });
    }

    /** `unionConstituents(type).flatMap(intersectionConstituents)` for each type. */
    function constituentsEach(types: readonly Type[]): Type[][] {
      const unionParts = getUnionConstituents(api, types);
      const flatUnionParts = distinct(unionParts.flat());
      const intersectionLists = getIntersectionConstituents(
        api,
        flatUnionParts,
      );
      const intersectionParts = new Map(
        flatUnionParts.map((part, index) => [
          part.id,
          intersectionLists[index],
        ]),
      );
      return unionParts.map(parts =>
        parts.flatMap(part => intersectionParts.get(part.id) ?? []),
      );
    }

    function memberMayReport(
      nodes: readonly TSESTree.MemberExpression[],
    ): boolean[] {
      // Computed names need the property's type, so the rule checks them itself.
      const results = nodes.map(node => !isSafeUse(node) && node.computed);
      const named = nodes.flatMap((node, index) =>
        !isSafeUse(node) &&
        !node.computed &&
        node.property.type === AST_NODE_TYPES.Identifier
          ? [{ index, name: node.property.name, object: node.object }]
          : [],
      );
      if (!named.length) {
        return results;
      }
      const constituents = constituentsEach(
        checker.getTypeAtLocation(
          named.map(({ object }) => getNativeNode(object)),
        ),
      );
      const lookups = named.flatMap(({ index, name }, namedIndex) =>
        constituents[namedIndex].map(type => ({ index, name, type })),
      );
      namesMethodEach(lookups).forEach((names, lookupIndex) => {
        if (names) {
          results[lookups[lookupIndex].index] = true;
        }
      });
      return results;
    }

    function patternMayReport(
      nodes: readonly TSESTree.ObjectPattern[],
    ): boolean[] {
      const names = nodes.map(node =>
        node.properties.flatMap(property =>
          property.type === AST_NODE_TYPES.Property &&
          property.key.type === AST_NODE_TYPES.Identifier
            ? [property.key.name]
            : [],
        ),
      );
      // The rule's own choice of initializer.
      const initializers = nodes.map(node =>
        node.parent.type === AST_NODE_TYPES.VariableDeclarator
          ? node.parent.init
          : node.parent.type === AST_NODE_TYPES.AssignmentPattern ||
              node.parent.type === AST_NODE_TYPES.AssignmentExpression
            ? node.parent.right
            : null,
      );
      const withNames = nodes.flatMap((node, index) =>
        names[index].length ? [index] : [],
      );
      const results = nodes.map(() => false);
      if (!withNames.length) {
        return results;
      }

      const patternConstituents = constituentsEach(
        checker.getTypeAtLocation(
          withNames.map(index => getNativeNode(nodes[index])),
        ),
      );
      const withInitializer = withNames.filter(
        index => initializers[index] != null,
      );
      const initializerTypes = withInitializer.length
        ? checker.getTypeAtLocation(
            withInitializer.map(index =>
              getNativeNode(initializers[index] as TSESTree.Node),
            ),
          )
        : [];

      const lookups = [
        // The initializer's own property, as `getProperty` on its type.
        ...withInitializer.flatMap((index, initializerIndex) =>
          names[index].map(name => ({
            index,
            name,
            type: initializerTypes[initializerIndex],
          })),
        ),
        // The property on each constituent of the pattern's type.
        ...withNames.flatMap((index, namedIndex) =>
          patternConstituents[namedIndex].flatMap(type =>
            names[index].map(name => ({ index, name, type })),
          ),
        ),
      ];
      namesMethodEach(lookups).forEach((namesMethod, lookupIndex) => {
        if (namesMethod) {
          results[lookups[lookupIndex].index] = true;
        }
      });
      return results;
    }

    return filterListener(
      filterListener(
        createDefault(context, options),
        AST_NODE_TYPES.MemberExpression,
        memberMayReport,
      ),
      AST_NODE_TYPES.ObjectPattern,
      patternMayReport,
    );
  };
}
