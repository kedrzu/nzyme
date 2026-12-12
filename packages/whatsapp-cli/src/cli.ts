import { readFileSync } from 'node:fs';

import { execute } from '@nzyme/cli-core/execute.js';
import { initialize } from '@nzyme/cli-core/initialize.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { defineWhatsAppCommands } from './defineWhatsAppCommands.js';

initialize();

await execute({ name: 'whatsapp', version: readVersion(), commands: defineWhatsAppCommands({ prefix: '' }) });

/** The version of this package, read from its `package.json` (one level above `src/` and `dist/`). */
function readVersion(): string {
    const manifest: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    if (!isPlainObject(manifest) || typeof manifest.version !== 'string') {
        throw new Error('@nzyme/whatsapp-cli package.json has no version');
    }

    return manifest.version;
}
