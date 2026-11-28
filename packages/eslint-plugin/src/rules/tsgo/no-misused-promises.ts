import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import type { MessageId, Options } from '../no-misused-promises';
import type { DeferredCall } from './utils';

import {
  filterListener,
  filterListenersInOrder,
  mayBeThenableEach,
  returnsThenableEach,
} from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/** The listeners of `checksConditionals` that share `checkedNodes`. */
const CONDITIONAL_SELECTORS = [
  AST_NODE_TYPES.ConditionalExpression,
  AST_NODE_TYPES.DoWhileStatement,
  AST_NODE_TYPES.ForStatement,
  AST_NODE_TYPES.IfStatement,
  AST_NODE_TYPES.LogicalExpression,
  'UnaryExpression[operator="!"]',
  AST_NODE_TYPES.WhileStatement,
];

/**
 * The tsgo implementation of `no-misused-promises`.
 *
 * Through the adapters, the rule's checks ask after each candidate node's
 * type, then its signatures or `then`, one round trip per step. Here the
 * condition a report needs is checked for all candidates of the file in a
 * few batched requests, and only those that pass reach the rule's own
 * listeners:
 *
 * - `checksVoidReturn.arguments`: an argument must return a thenable.
 * - `checksConditionals`: a condition must be (or contain) something
 *   thenable. These listeners share `checkedNodes`, so their calls are
 *   replayed in traversal order.
 * - array predicates (`[].filter(async x => ...)`): the callback must
 *   return a thenable.
 *
 * The other checks run unchanged.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker, getNativeNode } =
      ESLintUtils.getNativeParserServices(context).native;

    function returnsThenable(nodes: readonly TSESTree.Node[]) {
      const results = new Map<TSESTree.Node, boolean>();
      if (nodes.length) {
        const types = checker.getTypeAtLocation(nodes.map(getNativeNode));
        returnsThenableEach(api, checker, types).forEach((result, index) =>
          results.set(nodes[index], result),
        );
      }
      return results;
    }

    function argumentsMayReport(
      nodes: readonly (TSESTree.CallExpression | TSESTree.NewExpression)[],
    ): boolean[] {
      const spreads = nodes.map(node =>
        node.arguments.some(
          argument => argument.type === AST_NODE_TYPES.SpreadElement,
        ),
      );
      const thenable = returnsThenable(
        nodes.flatMap((node, index) => (spreads[index] ? [] : node.arguments)),
      );
      return nodes.map(
        (node, index) =>
          spreads[index] ||
          node.arguments.some(argument => thenable.get(argument)),
      );
    }

    function predicateMayReport(
      nodes: readonly TSESTree.MemberExpression[],
    ): boolean[] {
      const callbacks = nodes.map(node =>
        node.parent.type === AST_NODE_TYPES.CallExpression
          ? node.parent.arguments.at(0)
          : undefined,
      );
      const thenable = returnsThenable(
        callbacks.filter(
          (callback): callback is TSESTree.Expression =>
            callback != null && callback.type !== AST_NODE_TYPES.SpreadElement,
        ),
      );
      return callbacks.map(
        callback =>
          callback != null &&
          (callback.type === AST_NODE_TYPES.SpreadElement ||
            thenable.get(callback) === true),
      );
    }

    function conditionalsMayReport(calls: readonly DeferredCall[]): boolean[] {
      // The expressions each call's checkConditional would type-check.
      const leavesOfCalls = calls.map(({ node }) => {
        const leaves: TSESTree.Node[] = [];
        const visit = (expression: TSESTree.Node, isTestExpr: boolean) => {
          if (expression.type === AST_NODE_TYPES.LogicalExpression) {
            if (expression.operator !== '??' || isTestExpr) {
              visit(expression.left, isTestExpr);
            }
            if (isTestExpr) {
              visit(expression.right, isTestExpr);
            }
          } else {
            leaves.push(expression);
          }
        };
        switch (node.type) {
          case AST_NODE_TYPES.LogicalExpression:
            visit(node, false);
            break;
          case AST_NODE_TYPES.UnaryExpression:
            visit(node.argument, true);
            break;
          case AST_NODE_TYPES.ConditionalExpression:
          case AST_NODE_TYPES.DoWhileStatement:
          case AST_NODE_TYPES.ForStatement:
          case AST_NODE_TYPES.IfStatement:
          case AST_NODE_TYPES.WhileStatement:
            if (node.test) {
              visit(node.test, true);
            }
            break;
        }
        return leaves;
      });
      const leaves = [...new Set(leavesOfCalls.flat())];
      const thenable = new Map<TSESTree.Node, boolean>();
      if (leaves.length) {
        const types = checker.getTypeAtLocation(leaves.map(getNativeNode));
        mayBeThenableEach(api, checker, types).forEach((result, index) =>
          thenable.set(leaves[index], result),
        );
      }
      return leavesOfCalls.map(callLeaves =>
        callLeaves.some(leaf => thenable.get(leaf)),
      );
    }

    let listeners = createDefault(context, options);
    for (const selector of [
      AST_NODE_TYPES.CallExpression,
      AST_NODE_TYPES.NewExpression,
    ]) {
      listeners = filterListener(listeners, selector, argumentsMayReport);
    }
    listeners = filterListener(
      listeners,
      'CallExpression > MemberExpression',
      predicateMayReport,
    );
    return filterListenersInOrder(
      listeners,
      CONDITIONAL_SELECTORS,
      conditionalsMayReport,
    );
  };
}
