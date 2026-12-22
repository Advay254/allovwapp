# Sessions and linking

A session is one linked WhatsApp number. Link it with a QR code or with a pairing code typed on the phone. The phone lists the device as "Google Chrome (Ubuntu)".

- Enter the number with its country code. Spaces, a plus sign and a leading 00 are removed.
- QR codes expire quickly and are replaced on screen. A pairing code appears once WhatsApp has answered.
- If linking fails, the dashboard says why. Wait a few minutes after repeated attempts.
- Sessions linked with the earlier desktop identity must be linked again.

## Pace and safety

Every session has a **Number safety** card on its page. It shows what the session sent in the last 24 hours against its caps, the current wait between sends, and whether warm-up, a slowdown or a pause is active. The first time a number is linked, warm-up starts by itself (Settings, Sending rules can turn that off, and an owner or admin can switch it per session). The same card lets an owner or admin choose whether deleted messages are kept for that session. See [NUMBER-SAFETY.md](NUMBER-SAFETY.md) and [DELETED-MESSAGES.md](DELETED-MESSAGES.md).

See `docs/GATEWAY.md` for how the connection is kept and `docs/API.md` for the routes.
