import type { TSESLint, TSESTree } from '@typescript-eslint/utils';
import type {
  API,
  APIRequestGenerator,
  Checker,
  Symbol as NativeSymbol,
  Type,
  UnionOrIntersectionType,
} from '@typescript/native/sync';

import { ESLintUtils } from '@typescript-eslint/utils';
import { SymbolFlags, TypeFlags } from '@typescript/native/sync';

/*
 * Helpers for rules' tsgo implementations.
 *
 * On tsgo every checker question is an IPC round trip, and through the classic
 * adapters a rule asks its questions one node at a time. A tsgo implementation
 * instead collects a listener's nodes, checks in a few batched requests which
 * of them could possibly be reported, and runs the rule's own listener only for
 * those. Reports are unchanged as long as that check never rules out a node
 * the listener would report.
 */

/**
 * Defers listeners to `Program:exit`, where `mayReport` checks all of their
 * nodes at once. Only the nodes it can't rule out reach the original
 * listeners, in the order they were visited, so `mayReport` must be sound:
 * false only when the listener would not report.
 */
export function filterListeners(
  listeners: TSESLint.RuleListener,
  selectors: readonly string[],
  // `never[]` so that filters may take the node types their selectors match.
  mayReport: (nodes: readonly never[]) => readonly boolean[],
): TSESLint.RuleListener {
  const original = new Map(
    selectors.flatMap(selector => {
      const listener = listeners[selector] as
        ((node: TSESTree.Node) => void) | undefined;
      return listener ? [[selector, listener] as const] : [];
    }),
  );
  if (!original.size) {
    return listeners;
  }
  const exit = listeners['Program:exit'];
  const visited: { listener: (node: TSESTree.Node) => void; node: never }[] =
    [];
  return {
    ...listeners,
    ...Object.fromEntries(
      [...original].map(([selector, listener]) => [
        selector,
        (node: never) => {
          visited.push({ listener, node });
        },
      ]),
    ),
    'Program:exit'(program): void {
      const results = visited.length
        ? mayReport(visited.map(({ node }) => node))
        : [];
      visited.forEach(({ listener, node }, index) => {
        if (results[index]) {
          listener(node);
        }
      });
      exit?.(program);
    },
  };
}

/**
 * {@link filterListeners} for listeners that can only report when the type of
 * one of a node's `candidates` passes `mayReport`. `candidates` may also
 * decide a node without types: true keeps it, false drops it.
 */
export function filterListenersByType(
  context: Readonly<TSESLint.RuleContext<string, readonly unknown[]>>,
  listeners: TSESLint.RuleListener,
  selectors: readonly string[],
  candidates: (node: never) => boolean | readonly TSESTree.Node[],
  mayReport: (types: readonly Type[]) => readonly boolean[],
): TSESLint.RuleListener {
  const { getTypesAtLocations } =
    ESLintUtils.getNativeParserServices(context).native;
  return filterListeners(listeners, selectors, nodes => {
    const picked = nodes.map(candidates);
    const checked = [
      ...new Set(
        picked.flatMap(nodesOrResult =>
          typeof nodesOrResult === 'boolean' ? [] : nodesOrResult,
        ),
      ),
    ];
    const results = new Map(
      zip(
        checked,
        checked.length ? mayReport(getTypesAtLocations(checked)) : [],
      ),
    );
    return picked.map(nodesOrResult =>
      typeof nodesOrResult === 'boolean'
        ? nodesOrResult
        : nodesOrResult.some(node => results.get(node)),
    );
  });
}

/**
 * {@link filterListeners} that keeps every node, but first asks for the types
 * its listener will ask after in one request: the listener then finds them in
 * the shared cache instead of asking one at a time.
 */
export function prefetchTypes(
  context: Readonly<TSESLint.RuleContext<string, readonly unknown[]>>,
  listeners: TSESLint.RuleListener,
  selectors: readonly string[],
  locations: (node: never) => readonly TSESTree.Node[],
): TSESLint.RuleListener {
  const { getTypesAtLocations } =
    ESLintUtils.getNativeParserServices(context).native;
  return filterListeners(listeners, selectors, nodes => {
    getTypesAtLocations(nodes.flatMap(locations));
    return nodes.map(() => true);
  });
}

/** Whether any of each type's union constituents passes `predicate`. */
export function someConstituentEach(
  api: API,
  types: readonly Type[],
  predicate: (constituent: Type) => boolean,
): boolean[] {
  return getUnionConstituents(api, types).map(parts => parts.some(predicate));
}

const globalTypes = new WeakMap<
  Checker,
  Map<string, NativeSymbol | undefined>
>();

/**
 * Whether each type is a reference to one of the global types `names`, such
 * as `Promise<T>` or `Array<T>`.
 */
export function isGlobalReferenceEach(
  api: API,
  checker: Checker,
  names: readonly string[],
  types: readonly Type[],
): boolean[] {
  let byName = globalTypes.get(checker);
  if (!byName) {
    byName = new Map();
    globalTypes.set(checker, byName);
  }
  for (const name of names) {
    if (!byName.has(name)) {
      byName.set(name, checker.resolveName(name, SymbolFlags.Type));
    }
  }
  const globals = new Set(names.map(name => byName.get(name)));
  globals.delete(undefined);
  const references = types.filter(type => type.isTypeReference());
  const symbols = new Map<Type, NativeSymbol | undefined>(
    zip(
      references,
      batchEachCached(api, caches.symbol, references, type =>
        type.getSymbol.gen(),
      ),
    ),
  );
  return types.map(type => globals.has(symbols.get(type)));
}

/**
 * Whether each type is a reference to the global `Promise`, so always
 * thenable: lib's `then` takes a callback.
 */
export function isGlobalPromiseEach(
  api: API,
  checker: Checker,
  types: readonly Type[],
): boolean[] {
  return isGlobalReferenceEach(api, checker, ['Promise'], types);
}

/** `checker.getTypeArguments` for each type, none if not a type reference. */
export function getTypeArguments(
  api: API,
  checker: Checker,
  types: readonly Type[],
): (readonly Type[])[] {
  const references = types.filter(type => type.isTypeReference());
  const typeArguments = new Map<Type, readonly Type[]>(
    zip(
      references,
      batchEachCached(api, caches.typeArguments, references, type =>
        checker.getTypeArguments.gen(type),
      ),
    ),
  );
  return types.map(type => typeArguments.get(type) ?? []);
}

/**
 * Whether each type is `any`, or a type reference with `any` anywhere among
 * its type arguments. `isUnsafeAssignment` can only flag such types.
 */
export function mayContainAnyEach(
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
        batchEachCached(api, caches.typeArguments, references, type =>
          checker.getTypeArguments.gen(type),
        ),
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

/**
 * Whether each type may be thenable: it has a `then` property after the same
 * apparent-type and union steps as `tsutils.isThenableType`, which starts
 * with that lookup. So this is never false for a thenable type; it may be
 * true for a few others, which the rule then checks itself.
 */
export function mayBeThenableEach(
  api: API,
  checker: Checker,
  types: readonly Type[],
): boolean[] {
  // Rules take the apparent union constituents before calling
  // `isThenableType`, which takes them again.
  const outer = getUnionConstituents(
    api,
    getApparentTypes(api, checker, types),
  );
  const outerParts = distinct(outer.flat());
  const inner = getUnionConstituents(
    api,
    getApparentTypes(api, checker, outerParts),
  );
  const innerParts = distinct(inner.flat());
  const hasThen = new Map(
    zip(
      innerParts.map(part => part.id),
      batchEachCached(api, caches.then, innerParts, part =>
        part.getProperty.gen('then'),
      ).map(then => then != null),
    ),
  );
  const outerThenable = new Map(
    zip(
      outerParts.map(part => part.id),
      inner.map(parts => parts.some(part => hasThen.get(part.id))),
    ),
  );
  return outer.map(parts => parts.some(part => outerThenable.get(part.id)));
}

export function getApparentTypes(
  api: API,
  checker: Checker,
  types: readonly Type[],
): Type[] {
  return batchEachCached(api, caches.apparent, types, type =>
    checker.getApparentType.gen(type),
  );
}

/** Sends one request per item, all in a single round trip. */
export function batchEach<Item, Result>(
  api: API,
  items: readonly Item[],
  request: (item: Item) => APIRequestGenerator<Result>,
): Result[] {
  return items.length ? api.batch(...items.map(request)) : [];
}

/** Two {@link batchEach}es in a single round trip. */
export function batchEachTogether<First, FirstResult, Second, SecondResult>(
  api: API,
  first: readonly First[],
  firstRequest: (item: First) => APIRequestGenerator<FirstResult>,
  second: readonly Second[],
  secondRequest: (item: Second) => APIRequestGenerator<SecondResult>,
): [FirstResult[], SecondResult[]] {
  const results = batchEach<
    { first: First } | { second: Second },
    FirstResult | SecondResult
  >(
    api,
    [
      ...first.map(item => ({ first: item })),
      ...second.map(item => ({ second: item })),
    ],
    item =>
      'first' in item ? firstRequest(item.first) : secondRequest(item.second),
  );
  return [
    results.slice(0, first.length) as FirstResult[],
    results.slice(first.length) as SecondResult[],
  ];
}

/*
 * Answers that only depend on the type, kept across rules and files. Types
 * are interned per snapshot, so a type object stands for one type.
 */
const caches = {
  apparent: new WeakMap<Type, Type>(),
  constituents: new WeakMap<Type, readonly Type[]>(),
  symbol: new WeakMap<Type, NativeSymbol | undefined>(),
  then: new WeakMap<Type, NativeSymbol | undefined>(),
  typeArguments: new WeakMap<Type, readonly Type[]>(),
};

/** {@link batchEach} that only asks after the types not in `cache`. */
function batchEachCached<Item extends Type, Result>(
  api: API,
  cache: WeakMap<Type, Result>,
  types: readonly Item[],
  request: (type: Item) => APIRequestGenerator<Result>,
): Result[] {
  const missing = [...new Set(types.filter(type => !cache.has(type)))];
  batchEach(api, missing, request).forEach((result, index) => {
    cache.set(missing[index], result);
  });
  return types.map(type => cache.get(type) as Result);
}

/** `tsutils.unionConstituents` for each type. */
export function getUnionConstituents(
  api: API,
  types: readonly Type[],
): (readonly Type[])[] {
  return getConstituents(api, types, type => type.isUnionType());
}

/** `tsutils.intersectionConstituents` for each type. */
export function getIntersectionConstituents(
  api: API,
  types: readonly Type[],
): (readonly Type[])[] {
  return getConstituents(api, types, type => type.isIntersectionType());
}

function getConstituents(
  api: API,
  types: readonly Type[],
  isComposite: (type: Type) => type is UnionOrIntersectionType,
): (readonly Type[])[] {
  const composites = types.filter(isComposite);
  const constituents = new Map(
    zip(
      composites,
      batchEachCached(api, caches.constituents, composites, type =>
        type.getTypes.gen(),
      ),
    ),
  );
  return types.map(type =>
    isComposite(type) ? (constituents.get(type) ?? []) : [type],
  );
}

/** The items with distinct ids, in order. */
export function distinct<Item extends { id: number }>(
  items: readonly Item[],
): Item[] {
  return [...new Map(items.map(item => [item.id, item])).values()];
}

export function zip<Key, Value>(
  keys: readonly Key[],
  values: readonly Value[],
): [Key, Value][] {
  return keys.map((key, index) => [key, values[index]]);
}
