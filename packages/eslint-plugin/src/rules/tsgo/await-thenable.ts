import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageId, Options } from '../await-thenable';

import { filterListenersByType, isGlobalPromiseEach } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/**
 * The tsgo implementation of `await-thenable`.
 *
 * For every `await`, the rule walks the awaited type's `then` method and its
 * callback parameter, about ten round trips through the adapters. It only
 * reports a value that is not thenable, and neither `any`, `unknown` nor
 * generic. Here the awaited types of the whole file are fetched in one
 * request, and awaits of `any`, `unknown` or a global `Promise` are dropped
 * before the rule's own listener runs. The other listeners run unchanged.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker } =
      ESLintUtils.getNativeParserServices(context).native;
    return filterListenersByType(
      context,
      createDefault(context, options),
      [AST_NODE_TYPES.AwaitExpression, AST_NODE_TYPES.CallExpression],
      (node: TSESTree.AwaitExpression | TSESTree.CallExpression) => {
        if (node.type === AST_NODE_TYPES.AwaitExpression) {
          return [node.argument];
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
      types =>
        isGlobalPromiseEach(api, checker, types).map(
          (isPromise, index) =>
            !isPromise && !(types[index].flags & TypeFlags.AnyOrUnknown),
        ),
    );
  };
}
