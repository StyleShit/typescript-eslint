import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import type { MessageId, Options } from '../no-floating-promises';

import { skipChainExpression } from '../../util';
import {
  distinct,
  filterListenersByType,
  getApparentTypes,
  getUnionConstituents,
  mayBeThenableEach,
  zip,
} from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/**
 * The tsgo implementation of `no-floating-promises`.
 *
 * The rule asks after the type of every expression statement, one round trip
 * each through the adapters, and then after its promise-ness. It only
 * reports a value that may be thenable, or an array or tuple (a type
 * reference) of them. Here the statements' types are checked for that in a
 * few batched requests, and only the statements that pass reach the rule's
 * own listeners.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker } =
      ESLintUtils.getNativeParserServices(context).native;
    const [{ ignoreVoid }] = options;

    /** The expressions `isUnhandledPromise` checks the types of. */
    function getCheckedExpressions(
      node: TSESTree.Expression,
    ): TSESTree.Expression[] {
      switch (node.type) {
        case AST_NODE_TYPES.AssignmentExpression:
          return [];
        case AST_NODE_TYPES.SequenceExpression:
          return node.expressions.flatMap(getCheckedExpressions);
        case AST_NODE_TYPES.UnaryExpression:
          if (!ignoreVoid && node.operator === 'void') {
            return getCheckedExpressions(node.argument);
          }
      }
      return [node];
    }

    return filterListenersByType(
      context,
      createDefault(context, options),
      [
        AST_NODE_TYPES.ArrowFunctionExpression,
        AST_NODE_TYPES.ExpressionStatement,
      ],
      (
        node: TSESTree.ArrowFunctionExpression | TSESTree.ExpressionStatement,
      ) =>
        node.type === AST_NODE_TYPES.ExpressionStatement
          ? getCheckedExpressions(skipChainExpression(node.expression))
          : node.body.type === AST_NODE_TYPES.UnaryExpression &&
            getCheckedExpressions(node.body),
      types => {
        // `isPromiseArray` checks each union constituent's apparent type.
        const parts = getUnionConstituents(api, types);
        const flatParts = distinct(parts.flat());
        const apparent = new Map(
          zip(flatParts, getApparentTypes(api, checker, flatParts)),
        );
        return mayBeThenableEach(api, checker, types).map(
          (mayBeThenable, index) =>
            mayBeThenable ||
            parts[index].some(part => apparent.get(part)?.isTypeReference()),
        );
      },
    );
  };
}
