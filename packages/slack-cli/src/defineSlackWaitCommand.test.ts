import type { AuthTestResponse } from '@slack/web-api';
import { WebAPIPlatformError, WebAPIRequestError } from '@slack/web-api';
import { beforeEach, expect, test } from 'bun:test';

import { fakeSlack, IDENTITY, resetFakeSlack, runSlackCommand } from './__fixtures__/slackTestCli.js';
import { SLACK_EXIT_CODE } from './slackExitCodes.js';

const CHANNEL_ID = 'C0ANMLVNB4P';
const ROOT_TS = '1700000000.000000';
const PERMALINK = `https://acme.slack.com/archives/${CHANNEL_ID}/p1700000000000000`;
const APP_ID = 'A0APPID';

/** The agent asked, then posted a follow-up; the owner typed the answer by hand, from the same account. */
const THREAD = [
    { ts: ROOT_TS, user: IDENTITY.user_id, app_id: APP_ID, text: 'The question' },
    { ts: '1700000010.000000', user: IDENTITY.user_id, app_id: APP_ID, text: 'A follow-up by the agent' },
    { ts: '1700000020.000000', user: IDENTITY.user_id, text: 'The answer, typed by hand' },
];

beforeEach(() => {
    resetFakeSlack();
    fakeSlack.replies = () => Promise.resolve({ ok: true, messages: THREAD });
});

test('a transient auth.test failure while arming does not end the wait', async () => {
    let calls = 0;
    fakeSlack.authTest = () => {
        calls++;
        return calls === 1
            ? Promise.reject(new WebAPIRequestError(new Error('getaddrinfo ENOTFOUND slack.com')))
            : Promise.resolve<AuthTestResponse>(IDENTITY);
    };

    const result = await runSlackCommand({ args: ['slack', 'wait', PERMALINK, '--poll', '0.01', '--timeout', '5'] });

    expect(result.exitCode).toBe(SLACK_EXIT_CODE.SUCCESS);
    expect(calls).toBe(2);
    expect(result.stdout).toContain('The answer, typed by hand');
    expect(result.stdout).not.toContain('A follow-up by the agent');
});

test('a fatal auth.test failure while arming ends the wait at once', async () => {
    let calls = 0;
    fakeSlack.authTest = () => {
        calls++;
        return Promise.reject(new WebAPIPlatformError({ ok: false, error: 'invalid_auth' }));
    };

    const result = await runSlackCommand({ args: ['slack', 'wait', PERMALINK, '--poll', '0.01', '--timeout', '5'] });

    expect(result.exitCode).toBe(SLACK_EXIT_CODE.UNAVAILABLE);
    expect(result.stderr).toContain('invalid_auth');
    expect(calls).toBe(1);
});

test('a wait that cannot arm before its deadline times out', async () => {
    fakeSlack.authTest = () => Promise.reject(new WebAPIRequestError(new Error('getaddrinfo ENOTFOUND slack.com')));

    const result = await runSlackCommand({ args: ['slack', 'wait', PERMALINK, '--poll', '0.01', '--timeout', '0.05'] });

    expect(result.exitCode).toBe(SLACK_EXIT_CODE.WAIT_TIMED_OUT);
});

test.each([
    ['transiently', new WebAPIRequestError(new Error('getaddrinfo ENOTFOUND slack.com'))],
    ['fatally', new WebAPIPlatformError({ ok: false, error: 'invalid_auth' })],
])('send --wait posts nothing when auth.test fails %s', async (_case, error) => {
    fakeSlack.authTest = () => Promise.reject(error);

    const result = await runSlackCommand({
        args: ['slack', 'send', CHANNEL_ID, '--wait', '--poll', '0.01', '--timeout', '5'],
        stdin: 'Is the release ready?',
    });

    expect(result.exitCode).toBe(SLACK_EXIT_CODE.UNAVAILABLE);
    expect(fakeSlack.posted).toEqual([]);
});

test("send --wait returns the reply, not the agent's own message posted after its question", async () => {
    const postedTs = '1700000000.000100';
    fakeSlack.replies = () =>
        Promise.resolve({
            ok: true,
            messages: [
                { ts: postedTs, user: IDENTITY.user_id, app_id: APP_ID, text: 'Is the release ready?' },
                { ts: '1700000010.000000', user: IDENTITY.user_id, app_id: APP_ID, text: 'A follow-up by the agent' },
                { ts: '1700000020.000000', user: 'U0COLLEAGUE', text: 'Yes, ship it' },
            ],
        });

    const result = await runSlackCommand({
        args: ['slack', 'send', CHANNEL_ID, '--wait', '--poll', '0.01', '--timeout', '5'],
        stdin: 'Is the release ready?',
    });

    expect(result.exitCode).toBe(SLACK_EXIT_CODE.SUCCESS);
    expect(fakeSlack.posted).toHaveLength(1);
    expect(result.stdout).toContain('Yes, ship it');
    expect(result.stdout).not.toContain('A follow-up by the agent');
});
