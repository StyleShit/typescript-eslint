import type { TSESTree } from '@typescript-eslint/utils';
import type { API, Checker, Type } from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import type { MessageId, Options } from '../no-misused-promises';

import {
  batchEach,
  distinct,
  filterListener,
  getUnionConstituents,
  zip,
} from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/**
 * The tsgo implementation of `no-misused-promises`.
 *
 * For `checksVoidReturn.arguments`, the rule walks the signatures and
 * parameters of every call's callee before it looks at the arguments, one
 * round trip per step through the adapters. It only reports an argument that
 * returns a thenable, so here every argument of the file is checked for that
 * in a few batched requests, and only calls with such an argument (or a
 * spread) reach the rule's own listeners. The other checks run unchanged.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker, getNativeNode } =
      ESLintUtils.getNativeParserServices(context).native;

    function mayReport(
      nodes: readonly (TSESTree.CallExpression | TSESTree.NewExpression)[],
    ): boolean[] {
      const spreads = nodes.map(node =>
        node.arguments.some(
          argument => argument.type === AST_NODE_TYPES.SpreadElement,
        ),
      );
      const checked = nodes.flatMap((node, index) =>
        spreads[index] ? [] : node.arguments,
      );
      const thenable = new Map<TSESTree.Node, boolean>();
      if (checked.length) {
        const types = checker.getTypeAtLocation(checked.map(getNativeNode));
        mayReturnThenableEach(api, checker, types).forEach((result, index) =>
          thenable.set(checked[index], result),
        );
      }
      return nodes.map(
        (node, index) =>
          spreads[index] ||
          node.arguments.some(argument => thenable.get(argument)),
      );
    }

    let listeners = createDefault(context, options);
    for (const selector of [
      AST_NODE_TYPES.CallExpression,
      AST_NODE_TYPES.NewExpression,
    ]) {
      listeners = filterListener(listeners, selector, mayReport);
    }
    return listeners;
  };
}

/**
 * Whether each type may be no-misused-promises' "returns a thenable": a
 * constituent of its apparent type has a call signature whose return type
 * may be thenable (see {@link mayBeThenableEach}).
 */
function mayReturnThenableEach(
  api: API,
  checker: Checker,
  types: readonly Type[],
): boolean[] {
  const parts = getUnionConstituents(
    api,
    batchEach(api, types, type => checker.getApparentType.gen(type)),
  );
  const owners = distinct(parts.flat());
  const signaturesOfOwners = batchEach(api, owners, owner =>
    owner.getCallSignatures.gen(),
  );
  const signatures = signaturesOfOwners.flat();
  const returnTypes = batchEach(api, signatures, signature =>
    signature.getReturnType.gen(),
  );
  const thenableReturn = new Map(
    zip(signatures, mayBeThenableEach(api, checker, returnTypes)),
  );
  const ownerReturnsThenable = new Map(
    zip(
      owners.map(owner => owner.id),
      signaturesOfOwners.map(ownerSignatures =>
        ownerSignatures.some(signature => thenableReturn.get(signature)),
      ),
    ),
  );
  return parts.map(constituents =>
    constituents.some(part => ownerReturnsThenable.get(part.id)),
  );
}

/**
 * Whether each type may be thenable: a constituent of its apparent type has
 * a `then` property. `tsutils.isThenableType` starts with that same lookup,
 * so this is never false for a thenable type; it may be true for a few
 * others, which the rule then checks itself.
 */
function mayBeThenableEach(
  api: API,
  checker: Checker,
  types: readonly Type[],
): boolean[] {
  const parts = getUnionConstituents(
    api,
    batchEach(api, types, type => checker.getApparentType.gen(type)),
  );
  const flatParts = distinct(parts.flat());
  const hasThen = new Map(
    zip(
      flatParts.map(part => part.id),
      batchEach(api, flatParts, part => part.getProperty.gen('then')).map(
        then => then != null,
      ),
    ),
  );
  return parts.map(constituents =>
    constituents.some(part => hasThen.get(part.id)),
  );
}
