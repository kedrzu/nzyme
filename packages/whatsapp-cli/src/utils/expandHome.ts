import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Expands a leading `~` (alone or as `~/…`) to the home directory, as a shell would for a path given in quotes.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function expandHome(path: string): string {
    if (path === '~') {
        return homedir();
    }

    return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
}
