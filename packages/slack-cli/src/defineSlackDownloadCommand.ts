import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { assert } from '@nzyme/utils/assert.js';
import { assertNever } from '@nzyme/utils/assertNever.js';

import { downloadSlackFiles } from './downloadSlackFiles.js';
import type { DownloadSlackFilesResult, FailedSlackFile } from './downloadSlackFiles.js';
import { formatSlackFile } from './slackFiles.js';
import { SlackCommand } from './SlackCommand.js';
import type { SlackCommandParams } from './SlackCommandsOptions.js';
import { SLACK_EXIT_CODE } from './slackExitCodes.js';
import type { SlackExitCode } from './slackExitCodes.js';

/**
 * Defines `<prefix> download <file id | permalink> --to <dir>`: saves a file attached to a message, or
 * every file of a message, so an agent can read the documents a conversation points at. Only
 * Slack-hosted files: an external link (a Google Doc) is named and skipped, since other tools read those.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSlackDownloadCommand(params: SlackCommandParams): CommandClass {
    const { prefix } = params;

    return class SlackDownloadCommand extends SlackCommand {
        static override paths = [[...prefix.split(' '), 'download']];
        static override usage = Command.Usage({
            category: 'Slack',
            description: 'Save a file attached to a message, or every file of a message',
            details:
                'Takes a file id — the `file F…` part of a 📎 line that `read` and `search` print — or a message ' +
                'permalink, which saves every Slack-hosted file of that message. Prints one saved path per line; ' +
                'external links and deleted files are named on stderr and skipped. A file Slack will not hand over ' +
                'is named on stderr with the reason, the others are still saved, and the exit code is 1. A file ' +
                'already in --to under the same name is kept: the same content is saved over it, different ' +
                'content is saved beside it as <name>-<file id><ext>.',
            examples: [
                ['Save one file', `${prefix} download F0123ABCDEF --to ./slack-files`],
                [
                    'Save every file of a message',
                    `${prefix} download https://acme.slack.com/archives/C0.../p123... --to ./slack-files`,
                ],
            ],
        });

        target = Option.String();
        to = Option.String('--to', { required: true, description: 'The directory to save into; created when missing' });

        protected readonly slackAuth = params.auth;

        protected async runSlack(): Promise<SlackExitCode> {
            const client = await this.createClient();
            assert(client.token, 'the Slack client was built without a token');

            const result = await downloadSlackFiles({
                client,
                token: client.token,
                target: this.target,
                dir: this.to,
                fetch,
            });
            return this.report(result);
        }

        private report(result: DownloadSlackFilesResult): SlackExitCode {
            switch (result.outcome) {
                case 'invalid_target':
                    this.context.stderr.write(`"${this.target}" is neither a file id (F…) nor a message permalink.\n`);
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                case 'message_not_found':
                    this.context.stderr.write(
                        `No message is at "${this.target}" any more — re-read the conversation for a current permalink.\n`,
                    );
                    return SLACK_EXIT_CODE.INVALID_ARGUMENTS;

                case 'downloaded':
                    for (const file of result.skipped) {
                        this.context.stderr.write(`Skipped: ${formatSlackFile(file)}\n`);
                    }
                    for (const file of result.saved) {
                        this.context.stdout.write(`${file.path}\n`);
                    }
                    if (result.failed.length > 0) {
                        this.reportFailed(result.failed);
                        return SLACK_EXIT_CODE.UNAVAILABLE;
                    }
                    if (result.saved.length === 0) {
                        this.context.stderr.write(`No Slack-hosted file to download at "${this.target}".\n`);
                        return SLACK_EXIT_CODE.INVALID_ARGUMENTS;
                    }
                    return SLACK_EXIT_CODE.SUCCESS;

                default:
                    return assertNever(result, 'Unhandled Slack download outcome');
            }
        }

        /** Each failed file with its reason, and the sign-in remedy once when signing in again fixes any. */
        private reportFailed(failed: readonly FailedSlackFile[]): void {
            for (const file of failed) {
                this.context.stderr.write(`Failed: ${file.reason}\n`);
            }
            if (failed.some(file => file.signInRequired)) {
                const { signInCommand } = this.container.resolve(this.slackAuth).options;
                this.context.stderr.write(
                    `Run \`${signInCommand}\` to sign in with the files:read scope, then retry.\n`,
                );
            }
        }
    };
}
