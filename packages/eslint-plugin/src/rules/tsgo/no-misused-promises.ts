import type { TSESTree } from '@typescript-eslint/utils';
import type { API, Checker, Type } from '@typescript/native/sync';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import type { MessageId, Options } from '../no-misused-promises';

import {
  batchEach,
  batchEachTogether,
  distinct,
  filterListeners,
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
 * shared by both kinds of check, and only the nodes that pass reach the
 * rule's own listeners, in the order they were visited. JSX attributes and
 * inherited methods run unchanged.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api, checker, getTypesAtLocations } =
      ESLintUtils.getNativeParserServices(context).native;
    return filterListeners(
      createDefault(context, options),
      [...THENABLE_SELECTORS, ...RETURNS_THENABLE_SELECTORS],
      (nodes: readonly CheckedNode[]) => {
        const picked = nodes.map(getCandidates);
        const collect = (kind: Candidates['kind']) => [
          ...new Set(
            picked.flatMap(candidates =>
              typeof candidates !== 'boolean' && candidates.kind === kind
                ? candidates.nodes
                : [],
            ),
          ),
        ];
        const thenable = collect('thenable');
        const returnsThenable = collect('returnsThenable');
        const declaration = collect('declaration');
        const types = getTypesAtLocations([
          ...thenable,
          ...returnsThenable,
          ...declaration,
        ]);
        const results = mayBeOrReturnThenableEach(
          api,
          checker,
          types.slice(0, thenable.length),
          types.slice(thenable.length),
          returnsThenable.length,
        );
        const passes = {
          declaration: new Map(
            zip(
              declaration,
              results.returnsThenable
                .slice(returnsThenable.length)
                .map((passes, index) => passes || results.disposable[index]),
            ),
          ),
          returnsThenable: new Map(
            zip(returnsThenable, results.returnsThenable),
          ),
          thenable: new Map(zip(thenable, results.thenable)),
        };
        return picked.map(candidates =>
          typeof candidates === 'boolean'
            ? candidates
            : candidates.nodes.some(node => passes[candidates.kind].get(node)),
        );
      },
    );
  };
}

/** Checks that only report a thenable value. */
const THENABLE_SELECTORS = [
  AST_NODE_TYPES.ConditionalExpression,
  AST_NODE_TYPES.DoWhileStatement,
  AST_NODE_TYPES.ForStatement,
  AST_NODE_TYPES.IfStatement,
  AST_NODE_TYPES.LogicalExpression,
  'UnaryExpression[operator="!"]',
  AST_NODE_TYPES.WhileStatement,
  AST_NODE_TYPES.SpreadElement,
];

/** Checks that only report a value that returns a thenable. */
const RETURNS_THENABLE_SELECTORS = [
  AST_NODE_TYPES.AssignmentExpression,
  AST_NODE_TYPES.CallExpression,
  'CallExpression > MemberExpression',
  AST_NODE_TYPES.NewExpression,
  AST_NODE_TYPES.Property,
  AST_NODE_TYPES.ReturnStatement,
  AST_NODE_TYPES.VariableDeclarator,
];

type CheckedNode =
  | TSESTree.AssignmentExpression
  | TSESTree.CallExpression
  | TSESTree.ConditionalExpression
  | TSESTree.DoWhileStatement
  | TSESTree.ForStatement
  | TSESTree.IfStatement
  | TSESTree.LogicalExpression
  | TSESTree.MemberExpression
  | TSESTree.NewExpression
  | TSESTree.Property
  | TSESTree.ReturnStatement
  | TSESTree.SpreadElement
  | TSESTree.UnaryExpression
  | TSESTree.VariableDeclarator
  | TSESTree.WhileStatement;

interface Candidates {
  kind: 'declaration' | 'returnsThenable' | 'thenable';
  nodes: readonly TSESTree.Node[];
}

/**
 * The values whose types decide whether a node's listener may report, or
 * true or false when its syntax decides that alone.
 */
function getCandidates(node: CheckedNode): boolean | Candidates {
  const thenable = (nodes: readonly TSESTree.Node[]): Candidates => ({
    kind: 'thenable',
    nodes,
  });
  const returnsThenable = (nodes: readonly TSESTree.Node[]): Candidates => ({
    kind: 'returnsThenable',
    nodes,
  });
  switch (node.type) {
    case AST_NODE_TYPES.LogicalExpression:
      return thenable(getConditionalOperands(node));
    case AST_NODE_TYPES.SpreadElement:
      return thenable([node.argument]);
    case AST_NODE_TYPES.UnaryExpression:
      return thenable(getConditionalOperands(node.argument));
    case AST_NODE_TYPES.ConditionalExpression:
    case AST_NODE_TYPES.DoWhileStatement:
    case AST_NODE_TYPES.ForStatement:
    case AST_NODE_TYPES.IfStatement:
    case AST_NODE_TYPES.WhileStatement:
      return node.test ? thenable(getConditionalOperands(node.test)) : false;
    case AST_NODE_TYPES.AssignmentExpression:
      return returnsThenable([node.right]);
    case AST_NODE_TYPES.CallExpression:
    case AST_NODE_TYPES.NewExpression:
      return (
        node.arguments.some(
          argument => argument.type === AST_NODE_TYPES.SpreadElement,
        ) || returnsThenable(node.arguments)
      );
    // Array predicates: the callback.
    case AST_NODE_TYPES.MemberExpression: {
      const callback =
        node.parent.type === AST_NODE_TYPES.CallExpression
          ? node.parent.arguments.at(0)
          : undefined;
      return (
        callback?.type === AST_NODE_TYPES.SpreadElement ||
        (callback ? returnsThenable([callback]) : false)
      );
    }
    case AST_NODE_TYPES.Property:
      return returnsThenable([node.value]);
    case AST_NODE_TYPES.ReturnStatement:
      return node.argument ? returnsThenable([node.argument]) : false;
    // `using` and annotated declarations: the initializer, which may also
    // report through its `[Symbol.dispose]`.
    case AST_NODE_TYPES.VariableDeclarator:
      return (
        node.init != null &&
        (node.parent.kind === 'using' || node.id.typeAnnotation != null) && {
          kind: 'declaration',
          nodes: [node.init],
        }
      );
  }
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
 * Whether each of `thenable` may be thenable (see {@link mayBeThenableEach}),
 * and whether each of `returnsThenable` may be no-misused-promises' "returns
 * a thenable": a constituent of its apparent type has a call signature whose
 * return type may be thenable. Those from `disposableFrom` on may also be
 * `disposable`: a constituent has a `[Symbol.dispose]`, as
 * `tsutils.getWellKnownSymbolPropertyOfType` looks for. All share their
 * round trips.
 */
function mayBeOrReturnThenableEach(
  api: API,
  checker: Checker,
  thenable: readonly Type[],
  returnsThenable: readonly Type[],
  disposableFrom: number,
): { disposable: boolean[]; returnsThenable: boolean[]; thenable: boolean[] } {
  // Also the first step of `mayBeThenableEach` for `thenable`, which then
  // finds it cached.
  const parts = getUnionConstituents(
    api,
    getApparentTypes(api, checker, [...returnsThenable, ...thenable]),
  ).slice(0, returnsThenable.length);
  const owners = distinct(parts.flat());
  const disposableOwners = distinct(parts.slice(disposableFrom).flat());
  const [signaturesOfOwners, propertiesOfOwners] = batchEachTogether(
    api,
    owners,
    owner => owner.getCallSignatures.gen(),
    disposableOwners,
    owner => owner.getProperties.gen(),
  );
  const hasDispose = new Map(
    zip(
      disposableOwners.map(owner => owner.id),
      propertiesOfOwners.map(properties =>
        properties.some(property => property.name.startsWith('__@dispose')),
      ),
    ),
  );
  const signatures = signaturesOfOwners.flat();
  const returnTypes = batchEach(api, signatures, signature =>
    signature.getReturnType.gen(),
  );
  const thenables = mayBeThenableEach(api, checker, [
    ...thenable,
    ...returnTypes,
  ]);
  const thenableReturn = new Map(
    zip(signatures, thenables.slice(thenable.length)),
  );
  const ownerReturnsThenable = new Map(
    zip(
      owners.map(owner => owner.id),
      signaturesOfOwners.map(ownerSignatures =>
        ownerSignatures.some(signature => thenableReturn.get(signature)),
      ),
    ),
  );
  return {
    disposable: parts
      .slice(disposableFrom)
      .map(constituents => constituents.some(part => hasDispose.get(part.id))),
    returnsThenable: parts.map(constituents =>
      constituents.some(part => ownerReturnsThenable.get(part.id)),
    ),
    thenable: thenables.slice(0, thenable.length),
  };
}
