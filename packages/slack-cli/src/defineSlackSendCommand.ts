import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { assertNever } from '@nzyme/utils/assertNever.js';

import { formatSlackDirectory } from './formatSlackDirectory.js';
import type { PostSlackMessageResult } from './postSlackMessage.js';
import { postSlackMessage } from './postSlackMessage.js';
import { readStdinBody } from './readStdinBody.js';
import { SlackCommand } from './SlackCommand.js';
import type { SlackCommandParams } from './SlackCommandsOptions.js';
import { SLACK_EXIT_CODE } from './slackExitCodes.js';
import type { SlackExitCode } from './slackExitCodes.js';

/**
 * Defines `<prefix> send [target]`: posts one agent message — to a person (a DM is opened for you), to a channel, or as a reply into
 * an existing thread named by `--thread`. The body is standard Markdown, read from stdin so a
 * multi-line message full of backticks never has to survive shell quoting. A message the product signs
 * carries its signature line in its footer and at the start of the fallback text mobile push
 * notifications read, so nobody takes the agent's words for the developer's; `@channel`, `@here` and `@everyone` are refused, since the
 * token is the developer's and a broadcast would page a whole channel in their name; and an empty body
 * is refused rather than sending a bare footer.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSlackSendCommand(params: SlackCommandParams): CommandClass {
    const { prefix } = params;

    return class SlackSendCommand extends SlackCommand {
        static override paths = [[...prefix.split(' '), 'send']];
        static override usage = Command.Usage({
            category: 'Slack',
            description: 'Post an agent message, or reply into an existing thread',
            details:
                'The message body is read from stdin, as standard Markdown — not Slack mrkdwn. <target> accepts ' +
                'anything resolveSlackTarget accepts: an ' +
                'id, a permalink, #channel, @handle, an email, or free text. Pass --thread INSTEAD of a target to ' +
                'reply into an existing thread: its permalink already names the channel, so giving both would be ' +
                'two destinations for one message. Prints the permalink of what it posted.',
            examples: [
                ['Message a person', `printf "Question?" | ${prefix} send @kedrzu`],
                [
                    'Reply into an existing thread',
                    `printf "Answer." | ${prefix} send --thread https://…/archives/C0.../p123...`,
                ],
            ],
        });

        target = Option.String({ required: false });
        thread = Option.String('--thread', {
            description: 'Permalink of an existing thread to reply into, instead of starting a new message',
        });

        protected readonly slackAuth = params.auth;

        protected async runSlack(): Promise<SlackExitCode> {
            // Exactly one destination. Accepting both would silently discard one of them, and the
            // thread permalink would win over a target the caller believed it was sending to.
            if ((this.target == null) === (this.thread == null)) {
                this.context.stderr.write('Pass either a target or --thread, not both and not neither.\n');
                return SLACK_EXIT_CODE.INVALID_ARGUMENTS;
            }

            const body = await readStdinBody(this.context.stdin);

            const client = await this.createClient();
            const [taskLink, signature] = await Promise.all([params.taskLink?.(), params.signature?.()]);
            const result = await postSlackMessage({
                client,
                target: this.target,
                body,
                signature,
                thread: this.thread,
                taskLink,
            });

            return this.report(result);
        }

        private report(result: PostSlackMessageResult): SlackExitCode {
            switch (result.outcome) {
                case 'posted':
                    if (result.permalink) {
                        this.context.stdout.write(`${result.permalink}\n`);
                    } else {
                        // The message is in Slack already — only the follow-up permalink lookup failed.
                        // Reporting that as a failure would invite a retry, and a human would get the
                        // same question twice; the channel and ts are enough to find or reply to it.
                        this.context.stderr.write(
                            `Message posted to ${result.channelId} (ts ${result.ts}), but looking up its permalink ` +
                                'failed. It was delivered — do not send it again.\n',
                        );
                    }
                    return SLACK_EXIT_CODE.SUCCESS;

                case 'not_found':
                    this.context.stderr.write(`No channel or person matches "${this.target}".\n`);
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                case 'ambiguous':
                    this.context.stderr.write(`"${this.target}" matches more than one channel or person:\n`);
                    for (const line of formatSlackDirectory(result.candidates)) {
                        this.context.stderr.write(`  ${line}\n`);
                    }
                    this.context.stderr.write('Retry with one of the ids above.\n');
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                case 'invalid_thread':
                    this.context.stderr.write(`"${this.thread}" is not a Slack message permalink.\n`);
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                case 'empty_body':
                    this.context.stderr.write('Refusing to send an empty message body.\n');
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                case 'broadcast_mention':
                    this.context.stderr.write('Refusing to send a message containing @channel, @here or @everyone.\n');
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                default:
                    return assertNever(result, 'Unhandled post Slack message outcome');
            }
        }
    };
}
