import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import { TypeFlags } from '@typescript/native/sync';

import type { MessageId, Options } from '../restrict-template-expressions';

import { filterListenersByType, someConstituentEach } from './utils';

type Create = ESLintUtils.RuleCreateWithOptions<Options, MessageId>;

/**
 * The tsgo implementation of `restrict-template-expressions`.
 *
 * For every template expression, the rule checks each union constituent of
 * its type against the allowed types, a few round trips each through the
 * adapters. It never reports a type whose constituents are all strings or
 * allowed by the `allow*` options' type flags. Here the types of the whole
 * file are checked for that in a batched request or two, and only the
 * templates that pass reach the rule's own listener.
 */
export function createTsgo(createDefault: Create): Create {
  return (context, options) => {
    const { api } = ESLintUtils.getNativeParserServices(context).native;
    const [{ allowAny, allowBoolean, allowNever, allowNullish, allowNumber }] =
      options;
    const allowed =
      TypeFlags.StringLike |
      (allowAny ? TypeFlags.Any : 0) |
      (allowBoolean ? TypeFlags.BooleanLike : 0) |
      (allowNever ? TypeFlags.Never : 0) |
      (allowNullish ? TypeFlags.Null | TypeFlags.Undefined : 0) |
      (allowNumber ? TypeFlags.BigIntLike | TypeFlags.NumberLike : 0);
    return filterListenersByType(
      context,
      createDefault(context, options),
      [AST_NODE_TYPES.TemplateLiteral],
      (node: TSESTree.TemplateLiteral) =>
        node.parent.type !== AST_NODE_TYPES.TaggedTemplateExpression &&
        node.expressions,
      types => someConstituentEach(api, types, part => !(part.flags & allowed)),
    );
  };
}
