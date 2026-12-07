import { isNode } from './isNode.js';
import type { OxlintNewExpression } from './oxlintTypes.js';

/**
 * Whether `node` is `new <Class>(…)` with `<Class>` a bare identifier named in `classes`. By name only:
 * a subclass is not matched unless listed.
 *
 * @__NO_SIDE_EFFECTS__
 */
export function isNewOfClass(node: OxlintNewExpression, classes: readonly string[]): boolean {
    return isNode(node.callee, 'Identifier') && classes.includes(node.callee.name);
}
