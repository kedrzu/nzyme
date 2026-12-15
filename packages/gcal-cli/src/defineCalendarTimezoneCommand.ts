import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import type { CalendarPeopleCommandParams } from './CalendarCommandsOptions.js';
import { createCalendarClient } from './createCalendarClient.js';
import { parseTimeZone } from './utils/parseTimeZone.js';

/**
 * Defines `<prefix> timezone`: writes the machine's time zone to the signed-in person's entry on the
 * people list when it differs, since working hours are read in it and only the person's own machine
 * knows where they are.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarTimezoneCommand(params: CalendarPeopleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarTimezoneCommand extends Command {
        static override paths = [commandPath(prefix, 'timezone')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: "Publish the machine's time zone to the people list",
            details: `
                Compares the machine's time zone with the one the people list holds for the signed-in
                account, and replaces it when they differ, printing the old and the new one; otherwise
                prints that it is current. Others' slot searches read the account's working hours in
                this zone. Fails when the account has no entry on the list.
            `,
            examples: [['Publish it', `$0 ${commandLine(prefix, 'timezone')}`]],
        });

        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const { email } = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const people = this.container.resolve(params.people);
            const machineZone = parseTimeZone(undefined);

            const person = (await people.list()).find(entry => entry.email === email.toLowerCase());
            if (!person) {
                throw new UsageError(
                    `${email} has no entry on the people list, so it has no time zone to update: add the person first.`,
                );
            }

            if (person.timeZone === machineZone) {
                this.context.stdout.write(`Time zone of ${email} is current: ${machineZone}\n`);
                return;
            }

            await people.setTimeZone(person.email, machineZone);
            this.context.stdout.write(`Time zone of ${email}: ${person.timeZone} → ${machineZone}\n`);
        }
    };
}
