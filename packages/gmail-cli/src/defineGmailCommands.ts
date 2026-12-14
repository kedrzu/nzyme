import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { defineGoogleAccountsCommand } from '@nzyme/google-auth/defineGoogleAccountsCommand.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';
import { defineGoogleAuthCommand } from '@nzyme/google-auth/defineGoogleAuthCommand.js';

import { defineGmailAttachmentSaveCommand } from './defineGmailAttachmentSaveCommand.js';
import { defineGmailDraftCreateCommand } from './defineGmailDraftCreateCommand.js';
import { defineGmailDraftDiscardCommand } from './defineGmailDraftDiscardCommand.js';
import { defineGmailDraftGetCommand } from './defineGmailDraftGetCommand.js';
import { defineGmailDraftListCommand } from './defineGmailDraftListCommand.js';
import { defineGmailDraftUpdateCommand } from './defineGmailDraftUpdateCommand.js';
import { defineGmailFiltersCreateCommand } from './defineGmailFiltersCreateCommand.js';
import { defineGmailFiltersDeleteCommand } from './defineGmailFiltersDeleteCommand.js';
import { defineGmailFiltersListCommand } from './defineGmailFiltersListCommand.js';
import { defineGmailLabelsCleanupCommand } from './defineGmailLabelsCleanupCommand.js';
import { defineGmailLabelsCreateCommand } from './defineGmailLabelsCreateCommand.js';
import { defineGmailLabelsListCommand } from './defineGmailLabelsListCommand.js';
import { defineGmailMessageCommand } from './defineGmailMessageCommand.js';
import { defineGmailSearchCommand } from './defineGmailSearchCommand.js';
import { defineGmailThreadCommand } from './defineGmailThreadCommand.js';
import { defineGmailThreadLabelCommand } from './defineGmailThreadLabelCommand.js';
import { defineGmailClient } from './defineGmailClient.js';
import type { GmailCommandParams, GmailCommandsOptions } from './GmailCommandsOptions.js';
import { gmailFiltersService, gmailService } from './gmailService.js';
import { assertLabelRules } from './labelRules.js';

/**
 * Defines the Gmail commands: sign-in and accounts, search, reading threads and messages, thread labels
 * under the label rules, labels, saving attachments, and Markdown drafts. None can send mail or
 * permanently delete a message, thread or draft, so none can empty the Trash. Moving a thread to the
 * Trash or Spam (`thread label --add TRASH`/`SPAM`) and discarding a draft are allowed: both are
 * recoverable. Only labels no message carries are deleted. With `filters: true` it also defines the
 * filter commands, whose filters only add and remove labels (or, with `allowTrashFilters: true`, also
 * move mail to the Trash), and sign-in asks for their scope. Export them from a plugin module or spread
 * them into a product CLI's `execute({ commands })`. Throws when the label rules are malformed, or when
 * `allowTrashFilters` is set without `filters`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailCommands(options: GmailCommandsOptions): CommandClass[] {
    const { prefix = 'gmail', auth, labels, reply, filters = false, allowTrashFilters = false } = options;

    if (labels) {
        assertLabelRules(labels);
    }

    if (allowTrashFilters && !filters) {
        throw new Error('allowTrashFilters needs filters: true, which registers the filter commands.');
    }

    const service = filters ? gmailFiltersService : gmailService;
    const googleAuth = defineGoogleAuth(auth);
    const params: GmailCommandParams = {
        prefix,
        service,
        auth: googleAuth,
        client: defineGmailClient({ prefix, service, auth: googleAuth }),
        labels,
        reply,
    };
    const commands = [
        defineGoogleAuthCommand(params),
        defineGoogleAccountsCommand(params),
        defineGmailSearchCommand(params),
        defineGmailThreadCommand(params),
        defineGmailMessageCommand(params),
        defineGmailThreadLabelCommand(params),
        defineGmailLabelsListCommand(params),
        defineGmailLabelsCreateCommand(params),
        defineGmailLabelsCleanupCommand(params),
        defineGmailAttachmentSaveCommand(params),
        defineGmailDraftCreateCommand(params),
        defineGmailDraftUpdateCommand(params),
        defineGmailDraftListCommand(params),
        defineGmailDraftGetCommand(params),
        defineGmailDraftDiscardCommand(params),
    ];
    if (filters) {
        commands.push(
            defineGmailFiltersListCommand(params),
            defineGmailFiltersCreateCommand(params, { allowTrash: allowTrashFilters }),
            defineGmailFiltersDeleteCommand(params),
        );
    }

    return commands;
}
