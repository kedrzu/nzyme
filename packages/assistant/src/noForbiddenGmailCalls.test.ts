import { expect, test } from 'bun:test';

import { FORBIDDEN_GMAIL_CALLS } from '@nzyme/gmail-cli/__fixtures__/forbiddenGmailCalls.js';
import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The deferral handler changes mail unattended, so what `@nzyme/gmail-cli` guarantees holds here too:
// nothing sends mail or permanently deletes it. `gmail-cli` allows
// `labels.delete` and `filters.create` in one guarded command each; the assistant has no such command.
const FORBIDDEN = [...FORBIDDEN_GMAIL_CALLS, 'labels.delete', 'filters.create'];

test('no assistant source calls a Gmail method that sends mail, permanently deletes, or writes a setting', async () => {
    const sources = await readPackageSources(import.meta.dir);

    const found = sources.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources.map(source => source.file)).toContain('ledger/sources/gmail/defineGmailDeferralHandler.ts');
    expect(found).toEqual([]);
});
