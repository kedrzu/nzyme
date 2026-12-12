import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { createFirefliesClient } from './createFirefliesClient.js';
import type { FirefliesCommandParams } from './FirefliesCommandsOptions.js';
import type { FirefliesTranscript } from './FirefliesTypes.js';
import { formatMinutes } from './utils/formatMinutes.js';
import { toMinutes } from './utils/toMinutes.js';

/** Fireflies' maximum `limit` of one `transcripts` page. */
const PAGE_SIZE = 50;

const MEETINGS_QUERY = `
    query Meetings($fromDate: DateTime, $limit: Int, $skip: Int) {
        transcripts(mine: true, fromDate: $fromDate, limit: $limit, skip: $skip) {
            id
            title
            date
            duration
            meeting_info { summary_status }
        }
    }
`;

/** One meeting as `meetings --json` prints it. */
export interface FirefliesMeetingsJsonItem {
    id: string;
    title: string;
    /** ISO 8601, UTC; null when Fireflies has no date. */
    date: string | null;
    durationMinutes: number;
    /** Whether Fireflies' summary is ready (`summaryStatus` is `processed`). */
    summaryReady: boolean;
    /** Fireflies' `summary_status`: `processing`, `processed`, `failed`, `skipped`; null when absent. */
    summaryStatus: string | null;
}

/** What `meetings --json` prints. */
export interface FirefliesMeetingsJson {
    meetings: FirefliesMeetingsJsonItem[];
    /** The minutes the listed meetings take up in Fireflies' storage. */
    totalMinutes: number;
}

/**
 * Defines `<prefix> meetings [--since <date>] [--json]`: the meetings the API key's user organised,
 * newest first, every page of them.
 * @__NO_SIDE_EFFECTS__
 */
export function defineFirefliesMeetingsCommand(params: FirefliesCommandParams): CommandClass {
    const { prefix } = params;

    return class FirefliesMeetingsCommand extends Command {
        static override paths = [[...prefix.split(' '), 'meetings']];
        static override usage = Command.Usage({
            category: 'Fireflies',
            description: 'List your own meetings, newest first',
            details: `
                Lists the meetings you organised (the API key's user), across every page. Each line:
                id, local date and time, duration in minutes, summary status (\`processed\` means
                Fireflies' summary is ready; \`processing\`, \`failed\`, \`skipped\`, or \`none\`), title.
                The last line is \`# N meetings, M min\`: the storage the listed meetings take. With
                \`--json\`, prints \`{ meetings, totalMinutes }\` with ISO dates instead.
            `,
            examples: [
                ['All your meetings', `${prefix} meetings`],
                ['Meetings since a date, as JSON', `${prefix} meetings --since 2026-12-01 --json`],
            ],
        });

        since = Option.String('--since', {
            description: 'Only meetings on or after this local date (YYYY-MM-DD)',
        });
        json = Option.Boolean('--json', false, { description: 'Print JSON instead of lines' });

        override async run() {
            const fromDate = this.since === undefined ? undefined : parseSince(this.since);
            const client = createFirefliesClient({
                apiKey: () => this.container.resolve(params.apiKey),
                endpoint: params.endpoint,
            });

            const meetings: FirefliesTranscript[] = [];
            for (let skip = 0; ; skip += PAGE_SIZE) {
                const page =
                    (await client<FirefliesTranscript[]>({
                        operation: 'transcripts',
                        query: MEETINGS_QUERY,
                        variables: { fromDate, limit: PAGE_SIZE, skip },
                    })) ?? [];
                meetings.push(...page);
                if (page.length < PAGE_SIZE) {
                    break;
                }
            }

            meetings.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
            let totalMinutes = 0;
            for (const meeting of meetings) {
                totalMinutes += toMinutes(meeting.duration);
            }

            if (this.json) {
                const output: FirefliesMeetingsJson = {
                    meetings: meetings.map(meeting => ({
                        id: meeting.id,
                        title: meeting.title ?? '',
                        date: meeting.date == null ? null : new Date(meeting.date).toISOString(),
                        durationMinutes: toMinutes(meeting.duration),
                        summaryReady: meeting.meeting_info?.summary_status === 'processed',
                        summaryStatus: meeting.meeting_info?.summary_status ?? null,
                    })),
                    totalMinutes: Math.round(totalMinutes * 10) / 10,
                };
                this.context.stdout.write(JSON.stringify(output, null, 2) + '\n');
                return;
            }

            const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
            for (const meeting of meetings) {
                this.context.stdout.write(
                    formatTsvLine([
                        meeting.id,
                        meeting.date == null ? '' : formatLocalDateTime(meeting.date, timeZone),
                        formatMinutes(meeting.duration),
                        meeting.meeting_info?.summary_status ?? 'none',
                        meeting.title ?? '',
                    ]),
                );
            }
            this.context.stdout.write(`# ${meetings.length} meetings, ${formatMinutes(totalMinutes)} min\n`);
        }
    };
}

/** `--since` as the ISO instant of that local date's midnight. */
function parseSince(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
    if (!match || !date || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) {
        throw new UsageError(`--since must be a date as YYYY-MM-DD, got "${value}".`);
    }

    return date.toISOString();
}
