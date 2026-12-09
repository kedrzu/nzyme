import { describe, expect, test } from 'bun:test';

import { buildSlackFooter } from './buildSlackFooter.js';

const SIGNATURE = '🤖 Written by Claude Opus 5.5';

describe('buildSlackFooter', () => {
    test('an opening message carries the signature, the reply instruction and the task link', () => {
        const block = buildSlackFooter({
            signature: SIGNATURE,
            isReply: false,
            taskLink: { id: 'SIG-519', url: 'https://linear.app/healed/issue/SIG-519' },
        });

        expect(block).toEqual({
            type: 'context',
            elements: [
                {
                    type: 'mrkdwn',
                    text:
                        `${SIGNATURE} · ` +
                        'Reply in this thread, that is the only place the agent reads. · ' +
                        '<https://linear.app/healed/issue/SIG-519|SIG-519>',
                },
            ],
        });
    });

    test('an opening message with no task omits the task segment, not a blank one', () => {
        const block = buildSlackFooter({ signature: SIGNATURE, isReply: false, taskLink: undefined });

        expect(block?.elements).toEqual([
            {
                type: 'mrkdwn',
                text: `${SIGNATURE} · Reply in this thread, that is the only place the agent reads.`,
            },
        ]);
    });

    // The shape the task spec calls out by name: a thread reply repeats only the signature, because the
    // opening message already said where to reply and named the task.
    test('a thread reply carries the signature only, even when a task exists', () => {
        const block = buildSlackFooter({
            signature: SIGNATURE,
            isReply: true,
            taskLink: { id: 'SIG-519', url: 'https://linear.app/healed/issue/SIG-519' },
        });

        expect(block?.elements).toEqual([{ type: 'mrkdwn', text: SIGNATURE }]);
    });

    test('an unsigned opening message keeps the reply instruction, and an unsigned reply has no footer', () => {
        const opening = buildSlackFooter({ signature: undefined, isReply: false, taskLink: undefined });
        const reply = buildSlackFooter({ signature: undefined, isReply: true, taskLink: undefined });

        expect(opening?.elements).toEqual([
            { type: 'mrkdwn', text: 'Reply in this thread, that is the only place the agent reads.' },
        ]);
        expect(reply).toBeUndefined();
    });
});
