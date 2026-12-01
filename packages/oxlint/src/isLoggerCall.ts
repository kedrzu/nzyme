import { isNode } from './isNode.js';
import type { OxlintCallExpression } from './oxlintTypes.js';

/** The logger names `isLoggerCall` matches when a rule's `loggers` option is not set. */
export const DEFAULT_LOGGERS = ['logger', 'log'] as const;

const LOG_LEVELS: ReadonlySet<string> = new Set(['trace', 'debug', 'info', 'warn', 'error']);

/**
 * Whether `node` is `<logger>.trace|debug|info|warn|error(…)` with `<logger>` a bare identifier named
 * in `loggers`. Purely by name: rules have no type information, so a `logger` that is not a `Logger`
 * matches too, and `this.logger.info(…)` does not.
 *
 * @__NO_SIDE_EFFECTS__
 */
export function isLoggerCall(node: OxlintCallExpression, loggers: readonly string[]): boolean {
    const { callee } = node;
    return (
        isNode(callee, 'MemberExpression') &&
        !callee.computed &&
        isNode(callee.object, 'Identifier') &&
        loggers.includes(callee.object.name) &&
        isNode(callee.property, 'Identifier') &&
        LOG_LEVELS.has(callee.property.name)
    );
}
