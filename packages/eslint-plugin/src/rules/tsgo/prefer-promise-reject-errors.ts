import type { TSESTree, ESLintUtils } from '@typescript-eslint/utils';

import { AST_NODE_TYPES } from '@typescript-eslint/utils';

import type { MessageIds, Options } from '../prefer-promise-reject-errors';

import {
  isFunction,
  isStaticMemberAccessOfValue,
  skipChainExpression,
} from '../../util';
import { filterListeners } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageIds>;

/**
 * The tsgo implementation of `prefer-promise-reject-errors`.
 *
 * The rule asks after the callee's type of every `new` expression, a few
 * round trips each through the adapters, before checking what it can see
 * without types: that it passes an executor with a `reject` parameter, or
 * that a call is to `.reject()`. Here those syntactic checks come first, so
 * only the calls that pass reach the rule's own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) =>
    filterListeners(
      createDefault(context, options),
      [AST_NODE_TYPES.CallExpression, AST_NODE_TYPES.NewExpression],
      (nodes: readonly (TSESTree.CallExpression | TSESTree.NewExpression)[]) =>
        nodes.map(node => {
          if (node.type === AST_NODE_TYPES.CallExpression) {
            const callee = skipChainExpression(node.callee);
            return (
              callee.type === AST_NODE_TYPES.MemberExpression &&
              isStaticMemberAccessOfValue(callee, context, 'reject')
            );
          }
          const executor = node.arguments.at(0);
          return (
            executor != null &&
            isFunction(executor) &&
            executor.params.at(1)?.type === AST_NODE_TYPES.Identifier
          );
        }),
    );
}
