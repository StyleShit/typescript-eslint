import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import {
  filterListenersByType,
  getTypeArguments,
  isGlobalPromiseEach,
  mayBeThenableEach,
  mayContainAnyEach,
  zip,
} from './utils';

/**
 * The tsgo implementation of `no-unsafe-return`.
 *
 * The rule resolves the function's contextual type, signatures and awaited
 * return types for every return, one round trip per step through the
 * adapters. Yet it only reports a returned value whose type is `any`, has
 * `any` among its type arguments, or is thenable (`Promise<any>`), but not a
 * global `Promise` of a value that is not thenable either. Here the
 * returned values of the whole file are checked for that in a few batched
 * requests, and only the returns that pass reach the rule's own listeners.
 */
export function createTsgo<
  Options extends readonly unknown[],
  MessageIds extends string,
>(
  createDefault: ESLintUtils.RuleCreateWithOptions<Options, MessageIds>,
): ESLintUtils.RuleCreateWithOptions<Options, MessageIds> {
  return (context, options) => {
    const { api, checker } =
      ESLintUtils.getNativeParserServices(context).native;
    return filterListenersByType(
      context,
      createDefault(context, options),
      [
        'ArrowFunctionExpression > :not(BlockStatement).body',
        AST_NODE_TYPES.ReturnStatement,
      ],
      (node: TSESTree.Node) =>
        node.type === AST_NODE_TYPES.ReturnStatement
          ? node.argument
            ? [node.argument]
            : false
          : [node],
      types => {
        const containsAny = mayContainAnyEach(api, checker, types);
        const thenable = mayBeThenableEach(api, checker, types);
        // `Promise<T>` awaits to `any` only if `T` contains `any` or is
        // itself thenable.
        const promises = isGlobalPromiseEach(api, checker, types);
        const promised = types.filter((_, index) => promises[index]);
        const values = getTypeArguments(api, checker, promised).map(
          typeArguments => typeArguments.at(0),
        );
        const valueTypes = values.filter(value => value != null);
        const valueThenable = new Map(
          zip(valueTypes, mayBeThenableEach(api, checker, valueTypes)),
        );
        const safePromise = new Map(
          zip(
            promised,
            values.map(
              value => value != null && valueThenable.get(value) === false,
            ),
          ),
        );
        return types.map(
          (type, index) =>
            containsAny[index] || (thenable[index] && !safePromise.get(type)),
        );
      },
    );
  };
}
