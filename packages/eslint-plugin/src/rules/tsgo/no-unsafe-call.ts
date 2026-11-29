import type { TSESTree } from '@typescript-eslint/utils';
import type {
  API,
  APIRequestGenerator,
  Signature,
  Type,
} from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageIds } from '../no-unsafe-call';

import { batchEach, filterListenersByType } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<[], MessageIds>;

/**
 * The tsgo implementation of `no-unsafe-call`.
 *
 * For every callee, the rule asks whether its type is the global `Function`,
 * several round trips through the adapters. Yet it only reports a callee
 * typed `any`, or one without call signatures (construct signatures, for
 * `new`), which an object type with them never is. Here the callees of the
 * whole file are checked for that in a few batched requests, and only the
 * calls that pass reach the rule's own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api } = ESLintUtils.getNativeParserServices(context).native;
    const calls = filterListenersByType(
      context,
      createDefault(context, options),
      ['CallExpression > *.callee', 'TaggedTemplateExpression > *.tag'],
      (node: TSESTree.Node) => [node],
      types =>
        maySignatureBeMissingEach(api, types, type =>
          type.getCallSignatures.gen(),
        ),
    );
    return filterListenersByType(
      context,
      calls,
      [AST_NODE_TYPES.NewExpression],
      (node: TSESTree.NewExpression) => [node.callee],
      types =>
        maySignatureBeMissingEach(api, types, type =>
          type.getConstructSignatures.gen(),
        ),
    );
  };
}

/**
 * Whether each type is `any`, not an object type (its constraint, a union or
 * the like may be `Function`), or an object type without such signatures.
 */
function maySignatureBeMissingEach(
  api: API,
  types: readonly Type[],
  getSignatures: (type: Type) => APIRequestGenerator<readonly Signature[]>,
): boolean[] {
  const objects = types.filter(
    type => !(type.flags & TypeFlags.Any) && type.flags & TypeFlags.Object,
  );
  const signatureCounts = new Map(
    batchEach(api, objects, getSignatures).map((signatures, index) => [
      objects[index],
      signatures.length,
    ]),
  );
  return types.map(type => (signatureCounts.get(type) ?? 0) === 0);
}
