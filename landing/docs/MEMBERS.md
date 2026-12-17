# Team members

More than one person can sign in to the same workspace. The owner account from `ADMIN_USERNAME` and `ADMIN_PASSWORD` is still the starting point. It is created at first start and cannot be removed, disabled or demoted from the dashboard.

## Roles

| Role      | Can do                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------- |
| Owner     | Everything. There is exactly one owner, who can hand ownership to an active admin.                      |
| Admin     | Everything a developer can, manages developers and read only members, and confirms destructive actions. |
| Developer | Builds flows, API keys and webhooks, sends messages. Cannot delete things or manage people.             |
| Read only | Looks at everything. Changes nothing.                                                                   |
| Guest     | A temporary viewer made by an invite, with sensitive details hidden. See [ROLES.md](ROLES.md).          |

Only owners and admins open the **Members** page. An admin cannot create, change, disable, reset or remove the owner or another admin, and cannot make anyone an owner or admin. Nobody can assign the owner or guest role except through ownership transfer and guest invites.

## Adding a person

1. Open **Members**, then **Add member**. Choose a username (3 to 32 lowercase letters, digits, dots, dashes or underscores) and a role.
2. The dashboard shows a **temporary password once**. It is never stored in readable form and appears in no log or audit entry. Give it to the person yourself.
3. At first sign in the person is asked to choose their own password. Until they do, every other route answers `403 password_change_required`.

## Rules the server enforces

- Nobody changes their own role, disables themselves or removes themselves. Use **Profile** for your own password.
- The owner cannot be removed, disabled, reset or changed to another role. Ownership moves only by the owner's hand-over to an admin (Members, Make owner), after which the previous owner is an admin.
- Disabling a member signs them out of every browser at once. Enabling lets them sign in again.
- Resetting a password signs the person out everywhere and gives a new temporary password, shown once.
- Removing a member signs them out and deletes the account when no workspace is left.
- Resetting a password and removing a member need the acting person's **own** password, like every destructive action.

## Destructive actions

Deleting a session, logging out or disconnecting a session, revoking an API key, deleting a webhook, deleting a flow, clearing flow memory, purging data, resetting a password and removing a member need a password check. Only an **owner or admin** can pass it, using their **own** password. Developers and read only members never see those buttons, and the server refuses them even if called directly.

## Profile

Every member has a **Profile** page (account menu) with their account details, a password change and the browsers they are signed in on, each of which can be signed out.

## Who did it

Each flow, API key and member shows who created it. The Activity page records member changes (`member.created`, `member.role_changed`, `member.disabled`, `member.enabled`, `member.password_reset`, `member.removed`) with the acting person and the target username. No password or token is ever recorded.
