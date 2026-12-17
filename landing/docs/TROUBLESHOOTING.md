# Troubleshooting

Find the symptom, check the likely causes in order. Every fix here uses only settings and screens that exist in the dashboard.

## The service does not start

The log says which variable is wrong: a missing `DATABASE_URL`, an `ENCRYPTION_KEY` that is too short or too simple, an `ADMIN_PASSWORD` under 12 characters, or a number outside its range. See [ENVIRONMENT.md](ENVIRONMENT.md). If the log says `Database schema step "..." failed`, nothing was half applied; fix the cause it names and start again. `Schema drift:` lines are warnings about a difference the service does not repair by itself.

## The page or `/health` says the database is not ready

The service keeps retrying by itself. After the database comes back it reconnects, checks the schema and answers normally within about half a minute, with no restart. If it does not, check `DATABASE_URL`, `DATABASE_SSL` and that the database accepts connections from the service.

## Cannot link a number

1. Open the session page and read **Last note from the connection** and the **Connection history**.
2. `getaddrinfo ENOTFOUND` means the server cannot reach WhatsApp at all. Check its internet access and DNS.
3. WhatsApp allows four linked devices on one number. In WhatsApp, open Linked devices and remove one.
4. A QR code goes out of date. Request a new one and scan it at once. For a pairing code, type the number with the country code and enter the 8 characters on the phone.
5. Use the same phone for both steps and keep WhatsApp open and online while it links.

## The session keeps disconnecting

Look at **Connection health** on the Overview and the history on the session page. If the reason says the phone logged out, the link was removed on the phone: link the number again. If it drops and recovers by itself, check that the host does not sleep or restart the process (some free plans do) and that `ALLOV_ROLE` is `all`, or that exactly one worker is running.

## Messages arrive in the dashboard but not at my webhook

1. **Webhooks**: the endpoint must be on and subscribed to the event. Open its delivery list to see each attempt and the answer your server gave.
2. The address must be public HTTPS. Private and local addresses are refused.
3. Verify the `X-Allov-Signature` header against the secret shown when you created the endpoint. A wrong secret makes your own code reject the call.
4. On the session page, **Automation** can hold messages back: Human takeover pauses a chat after you reply from the phone, Message batching joins quick messages, and "Only these numbers" or "Never these numbers" filter senders.

## A scheduled message was not sent

The session must be connected at the time. A send that is long past its time is marked missed instead of going out late. A file attached to a missed send is kept so you can send it again. Times are shown in your browser's time zone.

## Messages wait and do not send

Open the session's **Number safety** card. A message over the per minute, hour or day cap waits for the next window and is kept for up to 48 hours. During warm-up the daily cap is low on the first days. **Slowed down** doubles the waits and halves the caps. **Paused** holds sends while most recent sends fail; it ends by itself once the failures leave the look-back window. All limits are under **Settings, Sending rules**. See [NUMBER-SAFETY.md](NUMBER-SAFETY.md).

## Media is missing, will not play or was removed

Chat media is removed after the retention time you set; the message stays. Statuses and view once files need a storage bucket under Settings. Conversion needs ffmpeg: one is bundled, or set `FFMPEG_PATH`. A kept deleted message keeps its file only until the normal retention time.

## The storage looks full

The Overview Storage card shows the size by kind. Lower the retention hours in Settings, delete files you do not need, or use a bucket with more room. The retention job runs on its own.

## Deleted messages still show, or no longer show

**Settings, Sending rules, Keep deleted messages** decides, and each session can override it. When it is on, a message deleted for everyone stays with a "deleted" marker. A message someone deletes only for themselves is never visible to a linked device. Turning the setting off asks first and removes the kept content now. See [DELETED-MESSAGES.md](DELETED-MESSAGES.md).

## A flow does not run or fails

Open the flow, then its run history and run detail. Common causes: the flow is not published, the session is not connected, a step fails and has no error branch, an AI step has no key under Settings, or a dry test was used when a live run was meant.

## I forgot the owner password

Set a new `ADMIN_PASSWORD` in the environment and restart. The owner password is reset and every session is signed out. Other members get a new temporary password from an owner or admin (Members, Reset password).

## The page shows old data

Reload the page. After an update the browser can hold the old dashboard; a hard reload fixes it. If a reverse proxy sits in front, make sure it does not cache `/api` or the dashboard page. Check `/health` for the running version. Lists refresh every few seconds on their own.

## A guest link does not work

The link is valid once per invite until it expires or is revoked. Wrong codes are counted and lock the address out for a while. Ask the owner or an admin for a new invite under Members, Guests.

## Still stuck

Raise `LOG_LEVEL` to `info`, reproduce the problem once, and read the log around that time. Never post your `ENCRYPTION_KEY`, API keys or webhook secrets.
