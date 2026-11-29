import type { TSESLint, TSESTree } from '@typescript-eslint/utils';
import type {
  API,
  APIRequestGenerator,
  Type,
  UnionOrIntersectionType,
} from '@typescript/native/sync';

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
 * Defers a stateless listener to `Program:exit`, where `mayReport` checks all
 * of its nodes at once. Only the nodes it can't rule out reach the original
 * listener, so `mayReport` must be sound: false only when the listener
 * would not report.
 */
export function filterListener(
  listeners: TSESLint.RuleListener,
  selector: string,
  // `never[]` so that filters may take the node type their selector matches.
  mayReport: (nodes: readonly never[]) => readonly boolean[],
): TSESLint.RuleListener {
  const listener = listeners[selector] as
    ((node: TSESTree.Node) => void) | undefined;
  if (!listener) {
    return listeners;
  }
  const exit = listeners['Program:exit'];
  const nodes: TSESTree.Node[] = [];
  return {
    ...listeners,
    'Program:exit'(program): void {
      const results = nodes.length ? mayReport(nodes as never[]) : [];
      nodes.forEach((node, index) => {
        if (results[index]) {
          listener(node);
        }
      });
      exit?.(program);
    },
    [selector]: (node: TSESTree.Node) => {
      nodes.push(node);
    },
  };
}

/** Sends one request per item, all in a single round trip. */
export function batchEach<Item, Result>(
  api: API,
  items: readonly Item[],
  request: (item: Item) => APIRequestGenerator<Result>,
): Result[] {
  return items.length ? api.batch(...items.map(request)) : [];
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
  const composites = distinct(types.filter(isComposite));
  const constituents = new Map(
    zip(
      composites.map(type => type.id),
      batchEach(api, composites, type => type.getTypes.gen()),
    ),
  );
  return types.map(type =>
    isComposite(type) ? (constituents.get(type.id) ?? []) : [type],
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
