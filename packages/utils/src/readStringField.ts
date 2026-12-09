import { isPlainObject } from './isPlainObject.js';

/**
 * The non-empty string field of an unknown value (parsed JSON); `undefined` when the value is not a
 * plain object or the field is missing, empty or not a string.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function readStringField(value: unknown, key: string): string | undefined {
    const field = isPlainObject(value) ? value[key] : undefined;
    return typeof field === 'string' && field !== '' ? field : undefined;
}
