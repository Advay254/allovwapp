# Number safety

These rules lower the risk that WhatsApp restricts a number. They do not remove it. WhatsApp can still restrict a number, and sending to people who did not agree to hear from you is a common cause.

- **Gaps:** a random wait between sends from one session (Settings, Sending rules).
- **Caps per session:** per minute, hour and day. Defaults 15, 200 and 1000. A message over a cap waits for the next window and is not dropped. Waiting messages are kept up to 48 hours.
- **Warm-up:** optional per session. The daily cap starts at 50 and rises evenly over 14 days to the normal cap. Switch it on the session page.
- **Slowdown:** when the share of failed sends in the look-back window reaches the threshold, waits double and caps halve. It ends by itself when the failures leave the window.
- **Session page:** the Number safety card shows sent in the last 24 hours against the cap, the waits, warm-up and slowdown, from real counts.
- API: `GET /api/v1/sessions/:id/safety`, `PUT /api/v1/sessions/:id/warmup`.
