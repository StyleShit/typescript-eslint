import type { TSESTree } from '@typescript-eslint/utils';
import type { Type } from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageId, Options } from '../await-thenable';

import { PROMISE_CONSTRUCTOR_ARRAY_METHODS } from '../../util/isPromiseAggregatorMethod';
import { getStaticMemberAccessValue } from '../../util/misc';
import {
  filterListenersByType,
  getTypeArguments,
  isGlobalPromiseEach,
  isGlobalReferenceEach,
  zip,
} from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/**
 * The tsgo implementation of `await-thenable`.
 *
 * For every `await`, the rule walks the awaited type's `then` method and its
 * callback parameter, about ten round trips through the adapters. It only
 * reports a value that is not thenable, and neither `any`, `unknown` nor
 * generic. Here the awaited types of the whole file are fetched in one
 * request, and awaits of `any`, `unknown` or a global `Promise` are dropped
 * before the rule's own listener runs. So are calls that are not
 * `Promise.all`-like by name, and those whose elements are all such values.
 * The other listeners run unchanged.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker } =
      ESLintUtils.getNativeParserServices(context).native;
    const isAggregatorCall = (node: TSESTree.CallExpression) =>
      node.callee.type === AST_NODE_TYPES.MemberExpression &&
      PROMISE_CONSTRUCTOR_ARRAY_METHODS.has(
        getStaticMemberAccessValue(node.callee, context),
      );
    const mayNeedAwait = (types: readonly Type[]) =>
      isGlobalPromiseEach(api, checker, types).map(
        (isPromise, index) =>
          !isPromise && !(types[index].flags & TypeFlags.AnyOrUnknown),
      );

    const listeners = filterListenersByType(
      context,
      createDefault(context, options),
      [AST_NODE_TYPES.AwaitExpression, AST_NODE_TYPES.CallExpression],
      (node: TSESTree.AwaitExpression | TSESTree.CallExpression) => {
        if (node.type === AST_NODE_TYPES.AwaitExpression) {
          return [node.argument];
        }
        if (!isAggregatorCall(node)) {
          return false;
        }
        // A `Promise.all([...])`-like call reports its array's elements.
        const argument = node.arguments.at(0);
        if (argument?.type !== AST_NODE_TYPES.ArrayExpression) {
          return argument != null;
        }
        const elements = argument.elements.filter(element => element != null);
        return (
          elements.some(
            element => element.type === AST_NODE_TYPES.SpreadElement,
          ) || elements
        );
      },
      mayNeedAwait,
    );

    // `Promise.all(values)` reports `values`' element types: drop
    // `any`, `unknown`, and arrays of those or of global `Promise`s.
    return filterListenersByType(
      context,
      listeners,
      [AST_NODE_TYPES.CallExpression],
      (node: TSESTree.CallExpression) => {
        const argument = node.arguments.at(0);
        return (
          argument == null ||
          argument.type === AST_NODE_TYPES.ArrayExpression ||
          argument.type === AST_NODE_TYPES.SpreadElement ||
          !isAggregatorCall(node) || [argument]
        );
      },
      types => {
        const arrays = isGlobalReferenceEach(
          api,
          checker,
          ['Array', 'ReadonlyArray'],
          types,
        );
        const elementOf = new Map(
          zip(
            types.filter((_, index) => arrays[index]),
            getTypeArguments(
              api,
              checker,
              types.filter((_, index) => arrays[index]),
            ).map(typeArguments => typeArguments.at(0)),
          ),
        );
        const elements = [...elementOf.values()].filter(
          element => element != null,
        );
        const elementMayNeedAwait = new Map(
          zip(elements, mayNeedAwait(elements)),
        );
        return types.map(type => {
          if (type.flags & TypeFlags.AnyOrUnknown) {
            return false;
          }
          const element = elementOf.get(type);
          return element == null || elementMayNeedAwait.get(element) !== false;
        });
      },
    );
  };
}
