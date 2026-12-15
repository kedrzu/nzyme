import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The `drive` scope allows deleting files, emptying the trash and sharing; only the code keeps the
// commands from it. Comments count too: a mention is either a call or an invitation to write one.
// `.permissions.` is any call of the sharing resource (`drive.permissions.create`); the module
// `./permissions.js` holds the CLI's own switches and does not match.
const FORBIDDEN = [
    'files.delete',
    'drives.delete',
    'emptyTrash',
    '.permissions.',
    'permissions.create',
    'permissions.update',
    'permissions.delete',
];

test('no Drive source deletes a file permanently, empties the trash or touches sharing', async () => {
    const texts = await readPackageSources(import.meta.dir);
    const sources = texts.map(({ file }) => file);

    const found = texts.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources).toContain('defineDriveTrashCommand.ts');
    expect(found).toEqual([]);
});
