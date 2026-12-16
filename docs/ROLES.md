# Roles and guests

Order, highest first: owner, admin, developer, read only, guest. A member manages only people below their own rank and never changes their own role. There is exactly one owner.

| Action                                                                | Owner | Admin   | Developer | Read only | Guest                        |
| --------------------------------------------------------------------- | ----- | ------- | --------- | --------- | ---------------------------- |
| View sessions, chats, flows, run outcomes                             | yes   | yes     | yes       | yes       | yes, sensitive values masked |
| Send messages, flows, scheduled sends                                 | yes   | yes     | yes       | no        | no                           |
| Webhooks                                                              | yes   | yes     | yes       | view      | no                           |
| Own API keys                                                          | yes   | yes     | yes       | no        | no                           |
| Connect, disconnect, delete sessions                                  | yes   | yes     | no        | no        | no                           |
| Manage developers, read only members, guests                          | yes   | yes     | no        | no        | no                           |
| Create or remove admins, transfer ownership                           | yes   | no      | no        | no        | no                           |
| Storage and AI credentials, security settings                         | yes   | no      | no        | no        | no                           |
| Destructive actions (own password)                                    | yes   | yes     | no        | no        | no                           |
| Members, API keys, Settings values, exports, files, live event stream | yes   | by role | by role   | no        | never                        |

## Guests

- Only the owner and admins invite. The form takes a label and an expiry: 1 hour, 1 day, 7 days, or a custom time from 5 minutes to 30 days.
- The one-time code is shown once. Only its hash is stored.
- `POST /api/v1/auth/guest` with `{ "code": "..." }` signs in. The session ends at the invite expiry. Repeated wrong codes lock the address out.
- `DELETE /api/v1/members/guests/:id` revokes at once and removes the guest's sessions. The retention job deletes expired guests.
- The server replaces sensitive fields with a placeholder and adds `masked: true` to that object. The real value is never sent.
- Invites, sign ins and revokes are written to the audit log without secrets.

## Status in this build

Guests and masking are enforced on the server for the routes that use the standard sign in check. The masking is by field name and has not been checked route by route. The dashboard screens (guests list, invite form, blurred values, banner), the generated per-route permission check, ownership transfer and the owner-only rules for admin creation still need to be built or verified.
