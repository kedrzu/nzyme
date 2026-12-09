/**
 * The name a person knows a model by, from its id: `claude-opus-5-5` → `Claude Opus 5.5`. Any other id
 * (`gpt-5.4`) is returned as given.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatModelName(model: string): string {
    const claude = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model);
    if (!claude) {
        return model;
    }
    const [, family = '', major, minor] = claude;
    return `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}.${minor}`;
}
