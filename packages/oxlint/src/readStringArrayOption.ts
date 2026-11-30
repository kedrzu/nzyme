/**
 * Reads the string array a rule's options object holds under `key`, or `fallback` when the option is
 * absent. Non-string entries are dropped: the rule's schema already rejects them, this only narrows
 * the type.
 *
 * @__NO_SIDE_EFFECTS__
 */
export function readStringArrayOption(options: unknown, key: string, fallback: readonly string[]): readonly string[] {
    if (typeof options !== 'object' || options === null) {
        return fallback;
    }

    const value: unknown = Reflect.get(options, key);
    return Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : fallback;
}
