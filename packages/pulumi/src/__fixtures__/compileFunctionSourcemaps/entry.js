// The module as a package ships it: compiled JavaScript whose map leads back to the TypeScript.
import { orderTotal } from './compiled/thrower.js';

export function run() {
    return orderTotal({ id: 'o1', total: null });
}
