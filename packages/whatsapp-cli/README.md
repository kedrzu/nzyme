# @nzyme/whatsapp-cli

WhatsApp for agents, read-only: chats, messages and attachments from the WhatsApp desktop app on a Mac. WhatsApp has
no API for a personal account, and none is needed: the app keeps the whole history in a SQLite database, and this
package reads it without ever writing. Nothing here sends a message.

It ships a `whatsapp` binary that runs on Node 22.13 or newer, so it needs no install:

```bash
npx -y @nzyme/whatsapp-cli chats
```

and the same reader as a typed library, for code that reads WhatsApp in-process.

## Commands

|Command|Does|
|-|-|
|`chats [QUERY] [-n 30]`|Chats, most recent first: last message time, kind, message count, name, WhatsApp ID.|
|`messages [--chat C] [--grep T] [--since D] [--until D] [-n 200] [--json]`|The last `-n` messages of the range, oldest first. Without `--chat`, every chat, each line naming its chat.|
|`media --chat C [--kind K] [--since D] [--until D] [-n 50] [--copy DIR]`|A chat's attachments with their paths on disk; `--copy` copies the downloaded ones out as `YYYY-MM-DD_HHMM_<name>`.|

- `--chat` takes a name fragment (case- and accent-insensitive), a WhatsApp ID (matched exactly, never as a prefix)
  or a phone number of at least six digits. A name equal to the query wins over names containing it.
- Dates are `YYYY-MM-DD` or `'YYYY-MM-DD HH:MM'`, local time; `--since` is inclusive, `--until` exclusive.
- `--kind` is one of `image`, `video`, `audio`, `document`, `sticker`.
- `messages --json` prints one object a line: `id` (the WhatsApp message id), `time` (Unix seconds), `chat`, `jid`,
  `fromMe`, `sender`, `text`.
- An attachment is described in brackets with its path, or `not downloaded` when the app never fetched it on this
  Mac: `[image /…/photo.jpg] caption`, `[document Invoice.pdf /…/4F2A.pdf]`.

Exit codes:

|Code|Meaning|
|-|-|
|0|Done, including no results.|
|1|Bad arguments, or the database is missing or unreadable; one line on stderr says which.|
|2|`--chat` matches no chat.|
|3|`--chat` matches several chats; they are listed on stderr.|

## Library

```ts
import { openWhatsAppDatabase } from '@nzyme/whatsapp-cli/openWhatsAppDatabase.js';

const db = await openWhatsAppDatabase();
try {
    const lookup = db.findChat('Anna');
    if (lookup.status === 'found') {
        const messages = db.readMessages({ chat: lookup.chat, since: new Date('2026-12-01') });
    }
} finally {
    db.close();
}
```

- `openWhatsAppDatabase({ dir? })` opens the app's database read-only; it throws a `WhatsAppDatabaseError` whose
  `code` is `missing`, `unreadable` or `unsupportedRuntime`.
- `findChat(query)` returns `{ status: 'found', chat }`, `{ status: 'notFound' }` or
  `{ status: 'ambiguous', candidates }`: a chat that is not found is a result, not an error.
- `listChats({ query?, limit?, includeRemoved? })`, `readMessages({ chat?, exclude?, grep?, since?, until?, limit? })`
  and `readMedia({ chat?, kind?, since?, until?, limit? })` return plain objects (`WhatsAppTypes.ts`). Without
  `limit`, all of them. `includeRemoved` adds the chats the app marks removed (hidden by default, though their
  messages are still read); `exclude` is a list of chats whose messages `readMessages` leaves out.
- `copyWhatsAppFile({ message, dir })` copies an attachment out under the `--copy` name.
- `defineWhatsAppCommands({ prefix? })` registers the commands in a product CLI (prefix `whatsapp` by default).

It runs on Node and on Bun (both implement `node:sqlite`).

## Where the data is

- `~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared/ChatStorage.sqlite`, opened read-only. Read-only
  still reads the write-ahead log, so messages from the last minutes are there while the app runs. Never open it
  `immutable`: that skips the log.
- Attachments live under `Message/` next to it, at the path `ZWAMEDIAITEM.ZMEDIALOCALPATH` holds.
- `authorization denied` means macOS keeps the terminal out of other apps' data: grant it Full Disk Access in System
  Settings → Privacy & Security.
- The desktop app holds only what it synced since it was linked; the phone's older history is not here.
