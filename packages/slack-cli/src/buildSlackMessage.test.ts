import { describe, expect, test } from 'bun:test';

import { BroadcastMentionError } from '@nzyme/slack/utils/assertNoBroadcastMention.js';

import { buildSlackMessage, EmptySlackMessageError } from './buildSlackMessage.js';

const SIGNATURE = '🤖 Written by Claude Opus 5.5';

describe('buildSlackMessage', () => {
    test('renders body, divider, footer — and the signature leads the fallback text', () => {
        const message = buildSlackMessage({
            body: 'Does the audit retention control cover the management account too?',
            signature: SIGNATURE,
            isReply: false,
            taskLink: { id: 'SIG-519', url: 'https://linear.app/healed/issue/SIG-519' },
        });

        expect(message.blocks).toEqual([
            {
                type: 'markdown',
                text: 'Does the audit retention control cover the management account too?',
            },
            { type: 'divider' },
            {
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
            },
        ]);
        expect(message.text).toBe(`${SIGNATURE}\nDoes the audit retention control cover the management account too?`);
    });

    // Must protect: the body reaches Slack as standard Markdown, not as its mrkdwn dialect — a
    // section block would render `**bold**` as literal asterisks.
    test('carries the body as standard Markdown, verbatim', () => {
        const message = buildSlackMessage({
            body: "You're invited as the second **Owner**, per [the runbook](https://example.com/runbook).",
            signature: SIGNATURE,
            isReply: false,
            taskLink: undefined,
        });

        expect(message.blocks[0]).toEqual({
            type: 'markdown',
            text: "You're invited as the second **Owner**, per [the runbook](https://example.com/runbook).",
        });
    });

    test('normalizes a line-final bare URL in the block, but not in the fallback text', () => {
        const message = buildSlackMessage({
            body: 'Sign up at https://vault.bitwarden.com\nThe data region is picked at creation.',
            signature: SIGNATURE,
            isReply: false,
            taskLink: undefined,
        });

        expect(message.blocks[0]).toEqual({
            type: 'markdown',
            text: 'Sign up at <https://vault.bitwarden.com>\nThe data region is picked at creation.',
        });
        expect(message.text).toBe(
            `${SIGNATURE}\nSign up at https://vault.bitwarden.com\nThe data region is picked at creation.`,
        );
    });

    test('a thread reply gets the short footer, matching buildSlackFooter', () => {
        const message = buildSlackMessage({
            body: 'Both, if the control is account-scoped.',
            signature: SIGNATURE,
            isReply: true,
            taskLink: { id: 'SIG-519', url: 'https://linear.app/healed/issue/SIG-519' },
        });

        expect(message.blocks[2]).toEqual({
            type: 'context',
            elements: [{ type: 'mrkdwn', text: SIGNATURE }],
        });
    });

    // Must protect: an empty body never reaches Slack as a bare footer.
    test('refuses an empty body', () => {
        expect(() =>
            buildSlackMessage({ body: '', signature: SIGNATURE, isReply: false, taskLink: undefined }),
        ).toThrow(EmptySlackMessageError);
    });

    test('refuses a whitespace-only body', () => {
        expect(() =>
            buildSlackMessage({ body: '   \n\t  ', signature: SIGNATURE, isReply: false, taskLink: undefined }),
        ).toThrow(EmptySlackMessageError);
    });

    // Must protect: a broadcast mention in the body is refused, not merely stripped or escaped.
    test('refuses a body containing a broadcast mention', () => {
        expect(() =>
            buildSlackMessage({ body: 'hello @channel', signature: SIGNATURE, isReply: false, taskLink: undefined }),
        ).toThrow(BroadcastMentionError);
    });

    test('does not set link_names — a mention only ever comes from slackMention', () => {
        const message = buildSlackMessage({ body: 'hi', signature: SIGNATURE, isReply: false, taskLink: undefined });

        expect(message).not.toHaveProperty('link_names');
    });

    test('an unsigned message is the body alone in its text, and an unsigned reply has no footer', () => {
        const opening = buildSlackMessage({ body: 'hi', signature: undefined, isReply: false, taskLink: undefined });
        const reply = buildSlackMessage({ body: 'hi', signature: undefined, isReply: true, taskLink: undefined });

        expect(opening.text).toBe('hi');
        expect(opening.blocks).toHaveLength(3);
        expect(reply.text).toBe('hi');
        expect(reply.blocks).toHaveLength(1);
    });
});
