# How the gateway works

## Who does what

The API only writes intent into the database (for example "this session should be running"). The worker owns every WhatsApp socket and carries the intent out. With `ALLOV_ROLE=all` both run in one process and the API wakes the worker at once. As separate processes the worker looks at the database every 2 seconds.

Only `server/provider/` imports the WhatsApp library (`@whiskeysockets/baileys` `^7.1.1`, linked-device identity `Ubuntu / Chrome / 20.0.04`, one constant in `server/provider/provider-identity.ts`; the phone lists it as "Google Chrome (Ubuntu)"). The rest of the code uses the normalized types in `provider-types.ts` and the capability list in `provider-capabilities.ts`, so the library can be swapped.

## Leases

A session is run by one instance at a time. The instance takes a lease row (`session_leases`) valid for 45 seconds, renews all its leases in one statement every 2 seconds, and stops a socket 5 seconds before its lease would run out if it cannot renew. Time is judged on the database clock. A second instance that sees an expired lease may take over.

## Credentials

Stored in `session_credentials`, one row per key, each value encrypted with AES-256-GCM. The key is derived from `ENCRYPTION_KEY` with HKDF and each value is bound to its session and key name. Reads are batched, writes go through one ordered queue per session. Credentials are deleted in four situations only: the person logs out, the session is deleted, WhatsApp reports the device logged out (401), and the person starts linking an unlinked session. A console filter stops the Signal library from printing session secrets to the logs.

## Linking

1. The person starts linking with a method (`pairing_code` or `qr`). A pairing code also needs the phone number, digits only with the country code.
2. The API stores an encrypted challenge (`session_challenges`, one per session) and the worker opens a fresh socket. For a pairing code it waits about 3 seconds for the handshake before asking WhatsApp for the code. For a QR it stores each new QR WhatsApp produces.
3. The dashboard polls the link status every 2 seconds and shows the code or QR. People without a changing role never receive them.
4. When the phone confirms, WhatsApp asks for a restart (code 515). The worker reconnects at once and keeps the new credentials. When the connection opens the session is marked linked and the challenge is deleted.

Limits: one attempt at a time, 3 minutes per attempt, one pairing code per 60 seconds, 5 attempts per hour. A failed or expired attempt never reconnects by itself.

## Status and reconnects

Statuses: `created`, `connecting`, `qr_required`, `connected`, `reconnecting`, `disconnected`, `logged_out`, `error`. Every change is stored in `session_events` with the close code, a reason cut to 300 characters, how long the socket lived and which instance ran it.

| Close code           | What happens                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| 401 logged out       | Credentials deleted, status `logged_out`, no reconnect. Link again.                                            |
| 403 forbidden        | Status `error`, no reconnect until a person connects again.                                                    |
| 440 replaced         | Status `disconnected`, no reconnect. Another session of the same account took over.                            |
| 515 restart required | Reconnect at once, no backoff.                                                                                 |
| anything else        | Backoff 5 seconds doubling to 5 minutes, plus or minus 30 percent. The streak resets after 10 healthy minutes. |

After a service restart the first session connects at once and the others follow 20 to 60 seconds apart. When the last drops are evenly spaced (gaps within 2 minutes of each other) the session page says so, because that often points to a timeout on the host or network.

## Sending

A send is stored as `queued` and answered at once. The worker sends one message at a time per session, with a random wait between sends (2 to 6 seconds by default). Before a text it shows typing for as long as the text would take to type (28 to 62 milliseconds a character, between 0.9 and 9 seconds). Before a voice note it shows recording for the length of the audio. Both are editable in Settings, and `simulate: false` skips them for one send. A message that waits more than 30 minutes for the session to connect fails.

Two rules protect the number, both in memory with a time limit and both editable:

- **Duplicates**: the same content to the same person within 60 seconds is refused (`duplicate_message`, 409).
- **Bulk**: the same content to more than 5 different people within an hour is refused (`bulk_message_blocked`, 409).

The older gateway's warm-up limits, daily and hourly caps and cold outreach rules are not used. Refusals name the rule and set `Retry-After`. Requests are also limited per session (30 messages a minute by default, 429).

WhatsApp may restrict or ban accounts that send messages people do not want. These rules reduce the risk and do not remove it. What is sent, to whom, and whether recipients agreed to receive it is the responsibility of the operator.

## Receiving

Messages, reactions, edits and deletions are stored and sent to webhooks. A reaction is kept on the message it belongs to. Messages you write on your phone are stored as sent. A received file is not stored: `GET /sessions/:id/messages/:messageId/media` streams it from WhatsApp when asked for. View once messages keep metadata only in the chat, and their file is saved separately in the bucket for a while (see below). Typing indicators of the other person reach the dashboard live.

## Automation (per session, off by default)

Human takeover pauses the webhooks of a chat for a set time after you reply from your phone. Batching joins quick texts from one person into one event. Auto statuses view and react with allow and block lists. Commands typed in your own chat (marker `!!` by default) pause and resume chats. Always online, read receipts and declining calls with a reply are also here. There are no numeric caps in any module.

## Statuses

Statuses your contacts post are stored for 48 hours. Pictures and videos go to your S3 bucket when one is set up.

## Resending

WhatsApp asks for a message again when a recipient could not read it. Sent messages are kept in a resend store for as long as temporary data lives, so a retry is answered even after a restart. Answered and unanswered requests are counted per session.

## What changed from the older gateway

- Webhook retries run up to 8 attempts over about 3 hours.
- The sending answer is 202 with a queued message.
- Ported: typing and recording time, duplicate and bulk rules, batching, takeover, self commands, auto statuses, call rejecting, presence, and number safety pacing: random gaps, per minute, hour and day caps, warm-up, slowdown and pause ([NUMBER-SAFETY.md](NUMBER-SAFETY.md)).
- Not ported: cold outreach rules and the older gateway's protocol patches for interactive messages. Polls, buttons and lists are not sent by this version.
- `MAX_CONNECTIONS` is still read as a fallback name for `MAX_SESSIONS`.

## Known limits of this version

View once messages are stored as metadata only (type `view_once`, no text, no file). When saving is on and a bucket is set up, the file is also downloaded at once and kept in the bucket until the view once hours pass, outside the message record. See `docs/API.md`.

Group messages are stored with the group as the chat and typing indicators are only watched for direct chats. Contacts are the ones WhatsApp has told the session about recently, kept for the same hours as other temporary data. Reactions, edits, deleting, read receipts and file downloads need the API and worker in one process. Replying to a status and reacting to one use the library's status path, which was written from its documentation and has not been tried against a real phone.

## Pairing

- A browser name is required. `Desktop` and `android` identities are rejected for new pairings.
- QR codes use the library timing (60 seconds, then 20). Only pairing code logins keep a 10 minute timer.
- A pairing code is requested after the handshake, never before.
- The published WhatsApp Web version is used until WhatsApp answers 405 to it, then the version shipped with Baileys.
- Sessions linked with the desktop identity must be linked again.

## One person, one chat

A chat is kept under the phone address whenever the pair of phone and private (`@lid`) address is known. Pairs come from contact events, the library's mapping events and message keys. When a pair is learned, and once an hour, older duplicate chats are merged, including stored messages, statuses and view once captures. A group's subject and size are read at most every six hours and on group events.

## Number safety and deleted messages (1.6.0)

Sends leave in a pace that depends on caps, warm-up, slowdown and pause, described in [NUMBER-SAFETY.md](NUMBER-SAFETY.md). When a person deletes a message for everyone, the message is kept and marked, unless the setting is off, described in [DELETED-MESSAGES.md](DELETED-MESSAGES.md). The webhook events `session.slowed_down` and `session.paused` and the extra fields on `message.deleted` are listed in [API.md](API.md).
