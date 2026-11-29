import type { TSESTree } from '@typescript-eslint/utils';
import type { API, Checker, Type } from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageIds } from '../no-unsafe-argument';

import { batchEach, distinct, filterListener, zip } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<[], MessageIds>;

type CallLike =
  | TSESTree.CallExpression
  | TSESTree.NewExpression
  | TSESTree.TaggedTemplateExpression;

/**
 * The tsgo implementation of `no-unsafe-argument`.
 *
 * The rule resolves every call's signature and parameter types before
 * comparing arguments, several round trips per call through the adapters.
 * Yet `isUnsafeAssignment` only flags an argument whose type is `any` or has
 * `any` among its type arguments. Here the argument types of the whole file
 * are checked for that in a few batched requests, and only the calls that
 * pass (or spread an argument) reach the rule's own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker, getNativeNode } =
      ESLintUtils.getNativeParserServices(context).native;

    function mayReport(nodes: readonly CallLike[]): boolean[] {
      const argumentLists = nodes.map(node =>
        node.type === AST_NODE_TYPES.TaggedTemplateExpression
          ? node.quasi.expressions
          : node.arguments,
      );
      const spreads = argumentLists.map(list =>
        list.some(argument => argument.type === AST_NODE_TYPES.SpreadElement),
      );
      const checked = argumentLists.flatMap((list, index) =>
        spreads[index] ? [] : list,
      );
      const unsafe = new Map<TSESTree.Node, boolean>();
      if (checked.length) {
        const types = checker.getTypeAtLocation(checked.map(getNativeNode));
        containsAnyEach(api, checker, types).forEach((result, index) =>
          unsafe.set(checked[index], result),
        );
      }
      return argumentLists.map(
        (list, index) =>
          spreads[index] || list.some(argument => unsafe.get(argument)),
      );
    }

    let listeners = createDefault(context, options);
    for (const selector of [
      'CallExpression, NewExpression',
      AST_NODE_TYPES.TaggedTemplateExpression,
    ]) {
      listeners = filterListener(listeners, selector, mayReport);
    }
    return listeners;
  };
}

/**
 * Whether each type is `any`, or a type reference with `any` anywhere among
 * its type arguments. `isUnsafeAssignment` can only flag such types.
 */
function containsAnyEach(
  api: API,
  checker: Checker,
  types: readonly Type[],
): boolean[] {
  const results = types.map(type => !!(type.flags & TypeFlags.Any));
  const seen = types.map(() => new Set<number>());
  let pending = types.flatMap((type, root) =>
    !results[root] && type.isTypeReference() ? [{ root, type }] : [],
  );
  // One round trip per level of type arguments.
  while (pending.length) {
    const references = distinct(pending.map(({ type }) => type));
    const typeArguments = new Map(
      zip(
        references.map(type => type.id),
        batchEach(api, references, type => checker.getTypeArguments.gen(type)),
      ),
    );
    const next: typeof pending = [];
    for (const { root, type } of pending) {
      for (const argument of typeArguments.get(type.id) ?? []) {
        if (argument.flags & TypeFlags.Any) {
          results[root] = true;
        } else if (argument.isTypeReference() && !seen[root].has(argument.id)) {
          seen[root].add(argument.id);
          next.push({ root, type: argument });
        }
      }
    }
    pending = next.filter(({ root }) => !results[root]);
  }
  return results;
}
