import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { isFile } from '@nzyme/node-utils/isFile.js';

import { createFirefliesClient } from './createFirefliesClient.js';
import type { FirefliesCommandParams } from './FirefliesCommandsOptions.js';
import type { FirefliesTranscript } from './FirefliesTypes.js';
import { renderFirefliesTranscript } from './renderFirefliesTranscript.js';

const TRANSCRIPT_QUERY = `
    query Transcript($id: String!) {
        transcript(id: $id) {
            id
            title
            date
            duration
            participants
            meeting_attendees { displayName name email }
            transcript_url
            sentences { speaker_name text start_time }
            summary { overview action_items }
        }
    }
`;

/**
 * Defines `<prefix> transcript <id> --to <file>`: writes one meeting as a Markdown document and
 * prints only the file's path, so an hour of transcript never passes through an agent's context.
 * @__NO_SIDE_EFFECTS__
 */
export function defineFirefliesTranscriptCommand(params: FirefliesCommandParams): CommandClass {
    const { prefix } = params;

    return class FirefliesTranscriptCommand extends Command {
        static override paths = [[...prefix.split(' '), 'transcript']];
        static override usage = Command.Usage({
            category: 'Fireflies',
            description: 'Write one meeting to a Markdown file',
            details: `
                Writes the meeting as Markdown to the file \`--to\` names (missing folders are created)
                and prints only its absolute path. The document starts with
                \`# <YYYY-MM-DD HH:MM> <title>\` in your time zone, then the date, duration,
                participants and \`Fireflies meeting: <id>\` with its url; Fireflies' summary and
                action items when it has them; and the transcript, one paragraph per speaker's turn
                as \`**Name** [mm:ss]: …\`. Never overwrites: an existing file fails the command.
                Find ids with \`${prefix} meetings\`.
            `,
            examples: [['One meeting', `${prefix} transcript 01JXYZ --to "meetings/2026-12-09 14-00 Weekly sync.md"`]],
        });

        id = Option.String({ name: 'id' });
        to = Option.String('--to', { required: true, description: 'The Markdown file to write' });

        override async run() {
            const path = resolve(this.to);
            if (await isFile(path)) {
                throw new UsageError(`${path} already exists; it is not overwritten.`);
            }

            const client = createFirefliesClient({
                apiKey: () => this.container.resolve(params.apiKey),
                endpoint: params.endpoint,
            });
            const transcript = await client<FirefliesTranscript>({
                operation: 'transcript',
                query: TRANSCRIPT_QUERY,
                variables: { id: this.id },
                nullOn: ['object_not_found'],
            });
            if (!transcript) {
                throw new UsageError(`Meeting ${this.id} not found.`);
            }

            if (!transcript.sentences?.some(sentence => sentence?.text?.trim())) {
                throw new UsageError(`Meeting ${this.id} is not transcribed yet.`);
            }

            const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
            await mkdir(dirname(path), { recursive: true });
            try {
                // `wx`: a file another run wrote since the check above is not overwritten either.
                await writeFile(path, renderFirefliesTranscript(transcript, { timeZone }), { flag: 'wx' });
            } catch (error) {
                if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
                    throw new UsageError(`${path} already exists; it is not overwritten.`);
                }
                throw error;
            }

            this.context.stdout.write(`${path}\n`);
        }
    };
}
