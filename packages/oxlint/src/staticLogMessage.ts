import type { Immutable } from '@nzyme/types/Immutable.js';

import { isLoggerCall } from './isLoggerCall.js';
import { isNewOfClass } from './isNewOfClass.js';
import { isNode } from './isNode.js';
import type { OxlintNode, OxlintRule, OxlintRuleContext } from './oxlintTypes.js';
import { readStringArrayOption } from './readStringArrayOption.js';

const DEFAULT_LOGGERS = ['logger', 'log'] as const;
const DEFAULT_ERROR_CLASSES = ['Error', 'ApplicationError'] as const;

const MESSAGE_ID = 'dynamicMessage';

/**
 * Requires the message of a log call and of a constructed error to be a string literal (or a template
 * literal with no substitutions): `logger.info('Order shipped', { orderId })`, not
 * ``logger.info(`Order ${orderId} shipped`)``.
 *
 * A constant message is a stable grouping key, and the values moved into the payload become
 * queryable fields. An id interpolated into the text is also out of reach of a transport that redacts
 * or substitutes payload values. Purely syntactic: calls are matched by name.
 *
 * Checked: `<logger>.trace|debug|info|warn|error(msg, …)` for a bare identifier listed in `loggers`
 * (default `logger`, `log`), and `new <Class>(msg, …)` for a class listed in `errorClasses` (default
 * `Error`, `ApplicationError`). A call with no arguments is fine.
 */
export const staticLogMessage: Immutable<OxlintRule> = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require log and error messages to be static strings, with the variables in the payload.',
        },
        messages: {
            [MESSAGE_ID]:
                'Keep the message a static string and move the variable parts into the payload object as named fields: a constant message groups every occurrence, and a value inside the text is neither queryable nor visible to the transport.',
        },
        schema: [
            {
                type: 'object',
                properties: {
                    loggers: { type: 'array', items: { type: 'string' } },
                    errorClasses: { type: 'array', items: { type: 'string' } },
                },
                additionalProperties: false,
            },
        ],
    },
    create(context) {
        const loggers = readStringArrayOption(context.options[0], 'loggers', DEFAULT_LOGGERS);
        const errorClasses = readStringArrayOption(context.options[0], 'errorClasses', DEFAULT_ERROR_CLASSES);

        return {
            CallExpression(node) {
                if (isLoggerCall(node, loggers)) {
                    checkMessage(context, node.arguments[0]);
                }
            },
            NewExpression(node) {
                if (isNewOfClass(node, errorClasses)) {
                    checkMessage(context, node.arguments[0]);
                }
            },
        };
    },
};

function checkMessage(context: OxlintRuleContext, message: OxlintNode | undefined): void {
    if (message == null || isStaticString(message)) {
        return;
    }

    context.report({ node: message, messageId: MESSAGE_ID });
}

function isStaticString(node: OxlintNode): boolean {
    return (
        (isNode(node, 'Literal') && typeof node.value === 'string') ||
        (isNode(node, 'TemplateLiteral') && node.expressions.length === 0)
    );
}
