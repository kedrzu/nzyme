import type { Immutable } from '@nzyme/types/Immutable.js';

import { isNode } from './isNode.js';
import type { OxlintCallExpression, OxlintNode, OxlintRule, OxlintRuleContext } from './oxlintTypes.js';
import { readStringArrayOption } from './readStringArrayOption.js';

const DEFAULT_DATABASES = ['database', 'db', 'tx', 'DatabaseClient'] as const;

const MESSAGE_ID = 'unbounded';

/**
 * Reports a Drizzle `update` or `delete` with no `.where(…)` in the same chain: it changes every row of
 * the table, and nothing in Drizzle's types objects.
 *
 * Purely syntactic. `<anything>.update(table).set(…)` is only ever Drizzle, so an update is recognised by
 * its `set`. A lone `.delete(x)` looks the same on a `Map`, so a delete counts only on a receiver named in
 * `databases` (default `database`, `db`, `tx`, `DatabaseClient`): `tx`, `this.db`, `(tx ?? database)` or
 * `container.resolve(DatabaseClient)`. A repo with a client under another name must list it, or its
 * deletes go unchecked.
 *
 * Out of reach: a condition that is `undefined` at runtime, which Drizzle drops, and raw SQL.
 */
export const noUnboundedDrizzleWrite: Immutable<OxlintRule> = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow a Drizzle `update` or `delete` without a `where`.',
        },
        messages: {
            [MESSAGE_ID]:
                'This `{{method}}` has no `.where(…)` in its chain, so it affects every row of the table. Add the condition; if the whole table is the intent, say so with `.where(sql`true`)`.',
        },
        schema: [
            {
                type: 'object',
                properties: {
                    databases: { type: 'array', items: { type: 'string' } },
                },
                additionalProperties: false,
            },
        ],
    },
    create(context) {
        const databases = readStringArrayOption(context.options[0], 'databases', DEFAULT_DATABASES);

        return {
            CallExpression(node) {
                const { callee } = node;
                if (!isNode(callee, 'MemberExpression') || callee.computed || !isNode(callee.property, 'Identifier')) {
                    return;
                }

                const method = callee.property.name;
                if (method !== 'update' && method !== 'delete') {
                    return;
                }

                const chained = getChainedMethods(context, node);
                const isDrizzle = method === 'update' ? chained.includes('set') : isDatabase(callee.object, databases);
                if (isDrizzle && !chained.includes('where')) {
                    context.report({ node: callee.property, messageId: MESSAGE_ID, data: { method } });
                }
            },
        };
    },
};

/** Names of the methods called on `call`'s result, in order: `set`, `where` for `x.update(t).set(v).where(c)`. */
function getChainedMethods(context: OxlintRuleContext, call: OxlintCallExpression): string[] {
    const methods: string[] = [];
    let current: OxlintNode = call;

    for (const ancestor of context.sourceCode.getAncestors(call).toReversed()) {
        if (isNode(ancestor, 'MemberExpression') && ancestor.object === current) {
            if (!ancestor.computed && isNode(ancestor.property, 'Identifier')) {
                methods.push(ancestor.property.name);
            }
        } else if (!isNode(ancestor, 'CallExpression') || ancestor.callee !== current) {
            break;
        }

        current = ancestor;
    }

    return methods;
}

function isDatabase(node: OxlintNode, databases: readonly string[]): boolean {
    if (isNode(node, 'Identifier')) {
        return databases.includes(node.name);
    }

    if (isNode(node, 'MemberExpression')) {
        return !node.computed && isDatabase(node.property, databases);
    }

    if (isNode(node, 'LogicalExpression')) {
        return isDatabase(node.left, databases) || isDatabase(node.right, databases);
    }

    // `container.resolve(DatabaseClient)`
    return (
        isNode(node, 'CallExpression') &&
        node.arguments.some(arg => isNode(arg, 'Identifier') && databases.includes(arg.name))
    );
}
