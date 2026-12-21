import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

import { FORBIDDEN_GMAIL_CALLS } from './__fixtures__/forbiddenGmailCalls.js';

test('no Gmail source calls a method that sends mail, permanently deletes a message, thread or draft, or writes a setting', async () => {
    const sources = await readPackageSources(import.meta.dir);

    const found = sources.flatMap(({ file, text }) =>
        FORBIDDEN_GMAIL_CALLS.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources.map(source => source.file)).toContain('defineGmailDraftDiscardCommand.ts');
    expect(found).toEqual([]);
});

// Only for a user label with no messages that no label rule protects.
test('labels.delete is called only from the command that guards it', async () => {
    const sources = await readPackageSources(import.meta.dir);

    const callers = sources.filter(({ text }) => text.includes('labels.delete')).map(({ file }) => file);
    expect(callers).toEqual(['defineGmailLabelsCleanupCommand.ts']);
});

// The command that refuses a forward, SPAM and removing TRASH in the action.
test('filters.create is called only from the command that guards it', async () => {
    const sources = await readPackageSources(import.meta.dir);

    const callers = sources.filter(({ text }) => text.includes('filters.create')).map(({ file }) => file);
    expect(callers).toEqual(['defineGmailFiltersCreateCommand.ts']);
});
