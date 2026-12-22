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
| Storage, AI, security and MCP settings                                | yes   | no      | no        | no        | no                           |
| Sending rules, retention, flows and tools settings                    | yes   | yes     | no        | no        | no                           |
| Flow secrets                                                          | yes   | yes     | yes       | no        | no                           |
| Destructive actions (own password)                                    | yes   | yes     | no        | no        | no                           |
| Members, API keys, Settings values, exports, files, live event stream | yes   | by role | by role   | no        | never                        |

## Guests

- Only the owner and admins invite. The form takes a label and an expiry: 1 hour, 1 day, 7 days, or a custom time from 5 minutes to 30 days.
- The one-time code is shown once. Only its hash is stored.
- `POST /api/v1/auth/guest` with `{ "code": "..." }` signs in. The session ends at the invite expiry. Repeated wrong codes lock the address out.
- `DELETE /api/v1/members/guests/:id` revokes at once and removes the guest's sessions. The retention job deletes expired guests.
- The server replaces sensitive fields with a placeholder and adds `masked: true` to that object. The real value is never sent.
- Invites, sign ins and revokes are written to the audit log without secrets.

## Guest screens

Owners and admins see a Guests card on the Members page: label, who invited, when access ends, last seen, and Revoke now. The invite form takes a label and an expiry and shows the link and the code once, each with a copy button. The link carries the code after the `#` sign, so it is not sent to the server as part of a URL. A guest sees a banner on every page with the time access ends. Settings, API keys, Members and Tools are not shown to guests, and the server refuses them as well. Masked values are shown blurred.

## Ownership

There is exactly one owner. The owner can hand ownership to an active admin from the Members page (Make owner). It asks for the owner's password, the admin becomes the owner and the previous owner becomes an admin. Nobody can assign the owner or guest role in any other way, and nobody can change, disable, remove or reset the owner.

## Guests and every route

A guest is refused for anything except reading, and for credentials, people, settings, the activity log, webhooks, exports, files and the live stream. This check runs in the shared sign-in check, so a route cannot forget it. Values the server replaced by a placeholder are blurred on every screen.

## Permission check

`server/test/permissions.test.ts` signs in as each role and checks a list of routes against the table above. Add a route to its list when you add a route with a new rule.
