# How the gateway works

## Who does what

The API only writes intent into the database (for example "this session should be running"). The worker owns every WhatsApp socket and carries the intent out. With `ALLOV_ROLE=all` both run in one process and the API wakes the worker at once. As separate processes the worker looks at the database every 2 seconds.

Only `server/provider/` imports the WhatsApp library (`@whiskeysockets/baileys`, pinned to 6.7.22). The rest of the code uses the normalized types in `provider-types.ts` and the capability list in `provider-capabilities.ts`, so the library can be swapped.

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

| Close code | What happens |
|---|---|
| 401 logged out | Credentials deleted, status `logged_out`, no reconnect. Link again. |
| 403 forbidden | Status `error`, no reconnect until a person connects again. |
| 440 replaced | Status `disconnected`, no reconnect. Another session of the same account took over. |
| 515 restart required | Reconnect at once, no backoff. |
| anything else | Backoff 5 seconds doubling to 5 minutes, plus or minus 30 percent. The streak resets after 10 healthy minutes. |

After a service restart the first session connects at once and the others follow 20 to 60 seconds apart. When the last drops are evenly spaced (gaps within 2 minutes of each other) the session page says so, because that often points to a timeout on the host or network.

## Sending rules

These rules protect the number and are enforced when a message is queued:

- **Warm-up by number age** (days since linking): day 1 to 3: 200 messages a day, 10 to new contacts. Day 4 to 7: 400 and 20. Day 8 to 14: 700 and 40. Day 15 to 21: 1000 and 60. After that 1500 and 100. Per hour an eighth of the day limit. Per minute 6 at first, up to 12.
- **Cold outreach**: a new contact is anyone who never wrote to this session. A second message to a new contact who has not replied is refused for 25 hours. The same text to 5 different new contacts within an hour is refused.
- **Replies** to people who wrote first are never held back by the cold outreach rules.
- **Duplicates**: the same message to the same person within 60 seconds is refused.
- **Pacing**: the sender waits 1.5 to 5 seconds before a reply, 3 to 10 seconds before a known contact and 8 to 25 seconds before a new contact, one message at a time per session.
- A queued message that waits more than 30 minutes for the session to connect fails.

Refusals name the rule and how long to wait, and set `Retry-After` when waiting helps.

## What changed from the older gateway

- Webhook retries now run up to 8 attempts over about 3 hours (the old gateway retried for about 5 minutes).
- The sending answer is 202 with a queued message. The old gateway held the request until the message left.
- Not ported: health based slowdowns and protected pauses, status posting helpers, batching and takeover detection. The older gateway's protocol patches for interactive messages were left out, since this version sends only text, images, documents and audio.
- `MAX_CONNECTIONS` is still read as a fallback name for `MAX_SESSIONS`.

## Known limits of this version

Inbound media files are not downloaded, only their type and caption are stored. View once messages keep metadata only. Group messages are stored with the group as the chat.
