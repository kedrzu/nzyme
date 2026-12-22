import type { Immutable } from '@nzyme/types/Immutable.js';

import { isNode } from './isNode.js';
import type { OxlintNode, OxlintRule } from './oxlintTypes.js';

const MESSAGE_ID = 'mismatchedName';
const SUFFIX = 'Endpoint';

/**
 * Reports an endpoint whose `name` does not match its constant, as in
 * `const ProductCreateEndpoint = defineEndpoint({ name: 'ProductCreateCommand' })`.
 *
 * The name is the endpoint's URL, so a mismatch sends whoever reads a request or a log to code that
 * is not the endpoint. Two forms are accepted: a name ending with the constant's name without
 * `Endpoint` (a prefix may tell two APIs apart: `DoctorChatList` for `ChatListEndpoint`), and a path,
 * recognized by its lowercase first letter (`consent/decide`). A name that is not a string literal is
 * skipped.
 */
export const endpointName: Immutable<OxlintRule> = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require the `name` of a `defineEndpoint` call to match the constant it is assigned to.',
        },
        messages: {
            [MESSAGE_ID]:
                "`{{constant}}` is named '{{name}}'. Name it '{{expected}}', optionally with a prefix, or give it a lowercase path such as 'consent/decide'.",
        },
    },
    create(context) {
        return {
            VariableDeclarator({ id, init }) {
                if (!isNode(id, 'Identifier') || init == null) {
                    return;
                }

                const name = getEndpointName(init);
                if (name == null || /^\p{Ll}/u.test(name.value)) {
                    return;
                }

                const expected = id.name.endsWith(SUFFIX) ? id.name.slice(0, -SUFFIX.length) : id.name;
                if (!name.value.endsWith(expected)) {
                    context.report({
                        messageId: MESSAGE_ID,
                        node: name.node,
                        data: { constant: id.name, name: name.value, expected },
                    });
                }
            },
        };
    },
};

/** The literal `name` passed to `defineEndpoint`, or `undefined` when `node` is another expression. */
function getEndpointName(node: OxlintNode): { node: OxlintNode; value: string } | undefined {
    if (!isNode(node, 'CallExpression') || !isNode(node.callee, 'Identifier')) {
        return undefined;
    }

    const [options] = node.arguments;
    if (node.callee.name !== 'defineEndpoint' || options == null || !isNode(options, 'ObjectExpression')) {
        return undefined;
    }

    for (const property of options.properties) {
        if (!isNode(property, 'Property') || property.computed || !isNode(property.key, 'Identifier')) {
            continue;
        }

        if (property.key.name === 'name' && isNode(property.value, 'Literal')) {
            const { value } = property.value;
            return typeof value === 'string' ? { node: property.value, value } : undefined;
        }
    }

    return undefined;
}
