import type { TSESTree } from '@typescript-eslint/utils';
import type { API, Checker, Type } from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import type { MessageId, Options } from '../no-misused-promises';

import {
  batchEach,
  distinct,
  filterListenersByType,
  getApparentTypes,
  getUnionConstituents,
  mayBeThenableEach,
  zip,
} from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/**
 * The tsgo implementation of `no-misused-promises`.
 *
 * The rule's checks walk signatures, parameters and contextual types one
 * round trip per step through the adapters. Yet each check only reports a
 * value that is thenable (conditionals, spreads) or that returns a thenable
 * (arguments, predicates, properties, returns, assignments). Here those
 * values of the whole file are checked for that in a few batched requests,
 * and only the nodes that pass reach the rule's own listeners. JSX attributes,
 * inherited methods and annotated declarations run unchanged.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker } =
      ESLintUtils.getNativeParserServices(context).native;

    // Conditionals keep a set of checked nodes, so they are filtered together,
    // in the order they were visited.
    const thenableListeners = filterListenersByType(
      context,
      createDefault(context, options),
      [
        AST_NODE_TYPES.ConditionalExpression,
        AST_NODE_TYPES.DoWhileStatement,
        AST_NODE_TYPES.ForStatement,
        AST_NODE_TYPES.IfStatement,
        AST_NODE_TYPES.LogicalExpression,
        'UnaryExpression[operator="!"]',
        AST_NODE_TYPES.WhileStatement,
        AST_NODE_TYPES.SpreadElement,
      ],
      (
        node:
          | TSESTree.ConditionalExpression
          | TSESTree.DoWhileStatement
          | TSESTree.ForStatement
          | TSESTree.IfStatement
          | TSESTree.LogicalExpression
          | TSESTree.SpreadElement
          | TSESTree.UnaryExpression
          | TSESTree.WhileStatement,
      ) => {
        switch (node.type) {
          case AST_NODE_TYPES.LogicalExpression:
            return getConditionalOperands(node);
          case AST_NODE_TYPES.SpreadElement:
            return [node.argument];
          case AST_NODE_TYPES.UnaryExpression:
            return getConditionalOperands(node.argument);
          default:
            return node.test ? getConditionalOperands(node.test) : false;
        }
      },
      types => mayBeThenableEach(api, checker, types),
    );

    return filterListenersByType(
      context,
      thenableListeners,
      [
        AST_NODE_TYPES.AssignmentExpression,
        AST_NODE_TYPES.CallExpression,
        'CallExpression > MemberExpression',
        AST_NODE_TYPES.NewExpression,
        AST_NODE_TYPES.Property,
        AST_NODE_TYPES.ReturnStatement,
        AST_NODE_TYPES.VariableDeclarator,
      ],
      (
        node:
          | TSESTree.AssignmentExpression
          | TSESTree.CallExpression
          | TSESTree.MemberExpression
          | TSESTree.NewExpression
          | TSESTree.Property
          | TSESTree.ReturnStatement
          | TSESTree.VariableDeclarator,
      ) => {
        switch (node.type) {
          case AST_NODE_TYPES.AssignmentExpression:
            return [node.right];
          case AST_NODE_TYPES.CallExpression:
          case AST_NODE_TYPES.NewExpression:
            return (
              node.arguments.some(
                argument => argument.type === AST_NODE_TYPES.SpreadElement,
              ) || node.arguments
            );
          // Array predicates: the callback.
          case AST_NODE_TYPES.MemberExpression: {
            const callback =
              node.parent.type === AST_NODE_TYPES.CallExpression
                ? node.parent.arguments.at(0)
                : undefined;
            return (
              callback?.type === AST_NODE_TYPES.SpreadElement ||
              (callback ? [callback] : false)
            );
          }
          case AST_NODE_TYPES.Property:
            return [node.value];
          case AST_NODE_TYPES.ReturnStatement:
            return node.argument ? [node.argument] : false;
          // `using` and annotated declarations also check `Symbol.dispose`.
          case AST_NODE_TYPES.VariableDeclarator:
            return (
              node.init != null &&
              (node.parent.kind === 'using' || node.id.typeAnnotation != null)
            );
        }
      },
      types => mayReturnThenableEach(api, checker, types),
    );
  };
}

/** The operands `checkConditional` may check under a logical expression. */
function getConditionalOperands(node: TSESTree.Node): TSESTree.Node[] {
  return node.type === AST_NODE_TYPES.LogicalExpression
    ? [
        ...getConditionalOperands(node.left),
        ...getConditionalOperands(node.right),
      ]
    : [node];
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
    getApparentTypes(api, checker, types),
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
