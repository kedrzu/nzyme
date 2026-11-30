import type { Immutable } from '@nzyme/types/Immutable.js';

import { isLoggerCall } from './isLoggerCall.js';
import { isNewOfClass } from './isNewOfClass.js';
import { isNode } from './isNode.js';
import type { OxlintNode, OxlintRule, OxlintRuleContext } from './oxlintTypes.js';
import { readStringArrayOption } from './readStringArrayOption.js';

const DEFAULT_LOGGERS = ['logger', 'log'] as const;
const DEFAULT_ERROR_CLASSES = ['ApplicationError'] as const;

const MESSAGES = {
    notObjectLiteral:
        'Pass the log payload as an object literal of named fields, not a variable or an expression, so each value is a field you picked.',
    spread: 'Name each log payload field instead of spreading an object: a spread forwards whatever fields that object carries.',
    computedKey: 'Give each log payload field a static name, not a computed key, so it stays queryable.',
} as const;

type MessageId = keyof typeof MESSAGES;

/**
 * Requires the payload of a log call and the data of a structured error to be an object literal of
 * named fields: `logger.info('Order shipped', { orderId, itemCount })`, not `logger.info(msg, order)`,
 * `{ ...order }` or `{ [key]: value }`.
 *
 * A transport can only redact or substitute values it sees as fields it knows, and a field passed
 * through a variable or a spread carries whatever its source holds, including fields added later. The
 * value types are enforced by TypeScript (`LoggerPayload` in `@nzyme/logging`); this rule covers the
 * shape TypeScript cannot see. Purely syntactic: calls are matched by name.
 *
 * Checked: `<logger>.trace|debug|info|warn|error(msg, payload)` for a bare identifier listed in
 * `loggers` (default `logger`, `log`), and `new <Class>(msg, data)` for a class listed in
 * `errorClasses` (default `ApplicationError`). An absent payload is fine.
 */
export const logPayload: Immutable<OxlintRule> = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'Require log payloads and structured error data to be object literals with named, static fields.',
        },
        messages: MESSAGES,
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
                    checkPayload(context, node.arguments[1]);
                }
            },
            NewExpression(node) {
                if (isNewOfClass(node, errorClasses)) {
                    checkPayload(context, node.arguments[1]);
                }
            },
        };
    },
};

function checkPayload(context: OxlintRuleContext, payload: OxlintNode | undefined): void {
    if (payload == null) {
        return;
    }

    if (!isNode(payload, 'ObjectExpression')) {
        report(context, payload, 'notObjectLiteral');
        return;
    }

    for (const property of payload.properties) {
        if (!isNode(property, 'Property')) {
            report(context, property, 'spread');
        } else if (property.computed) {
            report(context, property, 'computedKey');
        }
    }
}

function report(context: OxlintRuleContext, node: OxlintNode, messageId: MessageId): void {
    context.report({ node, messageId });
}
