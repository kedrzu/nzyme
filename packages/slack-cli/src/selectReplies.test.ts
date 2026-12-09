import { describe, expect, test } from 'bun:test';

import { selectOwnMessageBaseline, selectReplies } from './selectReplies.js';
import type { SlackTimestampedMessage } from './selectReplies.js';

const OWNER_ID = 'U0APV67CQKT';
const APP_ID = 'A0APPID';

/** Posted by the agent: the owner's account, through the API. */
function agent(ts: string): SlackTimestampedMessage {
    return { ts, user: OWNER_ID, app_id: APP_ID };
}

/** Typed by the owner himself in a Slack client: the same account, no `app_id`. */
function ownerByHand(ts: string): SlackTimestampedMessage {
    return { ts, user: OWNER_ID };
}

/** Posted by somebody else — through a Slack client, or through an app of theirs. */
function colleague(ts: string, appId?: string): SlackTimestampedMessage {
    return { ts, user: 'U0COLLEAGUE', app_id: appId };
}

describe('selectReplies', () => {
    test('excludes messages at or before the baseline, includes only ones strictly after it', () => {
        const messages = [colleague('1700000000.000000'), colleague('1700000001.000000')];

        expect(selectReplies({ messages, baselineTs: '1700000000.000000', ownerId: OWNER_ID })).toEqual([
            colleague('1700000001.000000'),
        ]);
    });

    // The owner and the agent share one Slack account: what the owner types by hand is a reply — that
    // is how he steers a conversation his agent is having.
    test('a message the owner types by hand is a reply', () => {
        const messages = [ownerByHand('1700000005.000000')];

        expect(selectReplies({ messages, baselineTs: '1700000000.000000', ownerId: OWNER_ID })).toEqual(messages);
    });

    test("the agent's own follow-up posted during the wait is never the reply", () => {
        const reply = colleague('1700000010.000000');
        const messages = [agent('1700000005.000000'), reply];

        expect(selectReplies({ messages, baselineTs: '1700000000.000000', ownerId: OWNER_ID })).toEqual([reply]);
    });

    test("another person's app message is a reply: only the owner's own app messages are the agent's", () => {
        const messages = [colleague('1700000005.000000', APP_ID)];

        expect(selectReplies({ messages, baselineTs: '1700000000.000000', ownerId: OWNER_ID })).toEqual(messages);
    });

    test('compares numerically, not as strings, at the microsecond boundary', () => {
        const messages = [colleague('1789987660.20406')];

        expect(selectReplies({ messages, baselineTs: '1789987660.204059', ownerId: OWNER_ID })).toEqual(messages);
        expect(selectReplies({ messages, baselineTs: '1789987660.20406', ownerId: OWNER_ID })).toEqual([]);
    });
});

describe('selectOwnMessageBaseline', () => {
    test('falls back to the thread root ts when the agent never posted into the thread', () => {
        const messages = [colleague('1700000000.000000'), ownerByHand('1700000001.000000')];

        expect(selectOwnMessageBaseline({ messages, threadRootTs: '1699999999.000000', ownerId: OWNER_ID })).toBe(
            '1699999999.000000',
        );
    });

    // The re-arm case: the agent posted its own follow-up before the process restarted. Baselining on
    // the opening message would make that follow-up look like the reply.
    test('picks the latest agent message, not the opening one, when the agent posted a follow-up', () => {
        const opening = agent('1700000000.000000');
        const followUp = agent('1700000010.000000');
        const messages = [opening, followUp];

        const baseline = selectOwnMessageBaseline({ messages, threadRootTs: opening.ts, ownerId: OWNER_ID });

        expect(baseline).toBe(followUp.ts);
        expect(selectReplies({ messages, baselineTs: baseline, ownerId: OWNER_ID })).toEqual([]);
    });

    // A hand-typed message carries the owner's author id too; it is a reply, never a baseline that
    // would hide itself.
    test('a reply the owner typed by hand is detected, not swallowed as the baseline', () => {
        const opening = agent('1700000000.000000');
        const reply = ownerByHand('1700000010.000000');
        const messages = [opening, reply];

        const baseline = selectOwnMessageBaseline({ messages, threadRootTs: opening.ts, ownerId: OWNER_ID });

        expect(baseline).toBe(opening.ts);
        expect(selectReplies({ messages, baselineTs: baseline, ownerId: OWNER_ID })).toEqual([reply]);
    });

    test('a reply posted after the own follow-up is still detected', () => {
        const reply = colleague('1700000020.000000');
        const messages = [agent('1700000000.000000'), agent('1700000010.000000'), reply];

        const baseline = selectOwnMessageBaseline({ messages, threadRootTs: '1700000000.000000', ownerId: OWNER_ID });

        expect(selectReplies({ messages, baselineTs: baseline, ownerId: OWNER_ID })).toEqual([reply]);
    });
});
