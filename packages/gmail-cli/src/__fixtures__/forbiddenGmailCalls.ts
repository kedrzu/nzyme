/**
 * The Gmail calls no source may make: what the tests scanning `@nzyme/gmail-cli` and `@nzyme/assistant`
 * look for.
 *
 * The Gmail scopes allow sending and permanent deletion; only the code keeps the commands from them.
 * Trashing is allowed: the Trash keeps a message for 30 days, and nothing may empty it, which takes a
 * permanent delete. The settings scope of the filter commands (gmail.settings.basic) also reaches the
 * vacation auto-reply, which sends mail, the send-as addresses and signatures (read, never written), and
 * the IMAP, POP and language settings, and the S/MIME and client-side encryption settings, whose
 * key pairs can be destroyed for good. Forwarding settings need a scope the CLI never asks for, and a
 * filter that forwards is held by the create command. Comments count too: a mention is either a call or
 * an invitation to write one.
 */
export const FORBIDDEN_GMAIL_CALLS = [
    '.send(',
    'drafts.delete',
    'messages.delete',
    'batchDelete',
    'threads.delete',
    'updateVacation',
    'sendAs.update',
    'sendAs.patch',
    'updateImap',
    'updatePop',
    'updateLanguage',
    'smimeInfo',
    '.cse.',
];
