# Number safety

These rules lower the risk that WhatsApp restricts a number. They do not remove it. WhatsApp can still restrict a number, and sending to people who did not agree to hear from you is a common cause.

- **Gaps:** a random wait between sends from one session (Settings, Sending rules).
- **Caps per session:** per minute, hour and day. Defaults 15, 200 and 1000. A message over a cap waits for the next window and is not dropped. Waiting messages are kept up to 48 hours.
- **Warm-up:** optional per session. The daily cap starts at 50 and rises evenly over 14 days to the normal cap. Switch it on the session page.
- **Slowdown:** when the share of failed sends in the look-back window reaches the threshold, waits double and caps halve. It ends by itself when the failures leave the window.
- **Session page:** the Number safety card shows sent in the last 24 hours against the cap, the waits, warm-up and slowdown, from real counts.
- API: `GET /api/v1/sessions/:id/safety`, `PUT /api/v1/sessions/:id/warmup`.
- **Warm-up for new numbers:** on by default. The first time a number is linked, warm-up starts for that session. Turn it off in Settings or per session.
- **Pause:** when 60% or more of the recent sends fail (at least 10 sends), the session holds its messages instead of sending more. Nothing is dropped. It resumes when the failures leave the look-back window.
- **Webhook events:** `session.slowed_down` and `session.paused` are sent when a state starts and again when it ends, with `active`, `failureRatePercent`, `sample` and `windowMinutes`.
- **Overview:** the Overview page shows sent against the cap for every linked number, with Warm-up, Slowed down and Paused marks.
