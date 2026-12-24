# Flows

A flow is an automation drawn on a canvas. It starts from one trigger, follows the steps you connect, and can send messages, call web addresses, ask an AI endpoint for text and remember small values between messages.

Flows are in the dashboard under Flows. The same flows can be managed through the API with the `flows:read` and `flows:write` scopes.

## Draft and published

Every flow has a draft and, once published, a published copy. Editing changes only the draft and saves by itself. Publishing checks the draft and freezes a copy; a live flow keeps running that copy until you publish again. Unpublishing stops the flow listening. Archiving a live flow needs your agreement to unpublish it first, stops runs in progress, and hides the flow. Unarchiving brings it back as a draft. Deleting is for archived flows only and is dashboard only.

Publishing is refused while the editor shows problems that must be fixed: no trigger, a loop, a step that is not connected to the trigger, a missing required field, two steps with the same name, a reference to data that does not exist before the step, or an error branch with nothing connected to On error.

## Steps

Triggers (one per flow): New message, Incoming webhook, Schedule, Session status change, Status received, Error trigger and Called by another flow.

Logic: If, Switch, Merge, Filter and Stop.

Actions: Send message, React, Mark as read, Set variable, Wait, Wait for reply, HTTP request, AI reply, Memory, Run flow, Group and Tool.

**Group** mentions everyone or the admins, adds, removes, promotes or demotes a member (the author of the message that was replied to, or numbers you list), and locks or unlocks a group. It works on the group the message came from, or on a group address you give. It starts with a check that the person who wrote the message is a group admin; switch that off only for flows members cannot start. The linked number must be an admin. A test run never changes a group.

**Tool** gives ready made utilities that answer with `found`, `text` and `url`: shorten a link, song lyrics, movie info, wallpapers, random avatars, website screenshots, and downloading a video or audio from a social media link (needs a download server, set in Settings, Tools, or a community one). Put `{{nodes["Tool"].output.text}}` in a Send message step, or the `url` as the address of a picture or file. Tools that create something outside AllovWapp (shorten, download) are not called in a test run.

**Stickers**: Send message can send a sticker made from a web address, from the picture or video in the message that started the flow, or from the one it replied to.

**Commands**: a message trigger also reads `{{trigger.command}}` (the first word) and `{{trigger.args}}` (the rest), so `.lyrics Starboy` gives `.lyrics` and `Starboy`. Ready made templates for these are in the new flow dialog: Sticker maker, Tag everyone, Remove a member, Short links, Song lyrics, Movie info, Wallpapers, Website screenshots and Video downloader.

**Files**: for a message with a file, a message trigger also reads `{{trigger.mediaUrl}}`, a download address that needs no key and works for 10 minutes after the run starts, so an HTTP request step can hand it to n8n or another service. It is hidden in stored runs. Test runs have no file, so it is empty there. The exact fields of every step are at `GET /api/v1/flows/node-schema`.

Steps run one after another in a fixed order. A step runs when a connected path leads to it. Paths that are not followed are skipped, and a Merge waits only for the paths that were followed.

## Reading data

Any text field can read data with `{{ }}`: `{{trigger.text}}`, `{{nodes["Get price"].output.price}}`, `{{vars.name}}`, `{{inputs.name}}`, `{{secrets.NAME}}` and `{{error.message}}`. Typing `{` in a field lists what is available at that step. Filters: `| lower`, `| upper`, `| trim`, `| default("x")`, `| length`, `| json`. Nothing here runs code. A reference to a step that did not run is empty text. Renaming a step rewrites every reference to it.

Pattern matching uses `*` for any text and `?` for one character, never regular expressions, so a pattern cannot freeze the worker.

## Errors

A step that fails is retried up to 5 times, with 1 to 5 seconds between tries, but only for problems that may pass (a busy server, a rate limit, a timeout). Refusals by the send rules, bad addresses and settings problems are not retried.

With Use an error branch on, a step that still fails follows its red On error line and the run finishes as Succeeded with warnings. Otherwise the run fails, the steps after it are marked Not run, and, if the flow has an error report, the chosen error flow starts with the details. A flow started by an error report never reports onward, and a flow called by another flow reports only through the flow that called it.

## Waiting and memory

Wait for reply holds the run until the same chat writes back, or follows No reply after the time you set. The wait counts toward the run time limit. Memory keeps a small value for a chat, a session or the whole workspace, for up to 720 hours, in the database. Values expire, are removed with their session or flow, and Clear memory in the flow settings removes them all after a password check.

## Safety

- Send message goes through the normal send path, so the duplicate, bulk and pacing rules and the per session send limit apply.
- HTTP and AI steps use the same guarded request code as webhooks: private, loopback and cloud metadata addresses are refused, redirects are checked, and size and time are limited. Only the AI endpoint can be allowed onto a private network, by switching it on in Settings with your password. Metadata and reserved addresses stay blocked.
- Flow secrets and the AI key are encrypted, never returned, and removed from run logs.
- The secret web address of a webhook flow is stored only as a hash. It is shown once, and Make a new secret address stops the old one at once.
- Limits (steps per flow, steps per run, runs at once, run time, call depth, HTTP time and size, memory sizes) are in Settings under Automation. A flow can ask for less, never more.
- Only runs of kinds the flow turns on are saved, the latest 6 of each, and saved runs also follow the temporary data rule of 25 hours.

## Testing

Test runs use the draft. A dry run sends and writes nothing and skips waits. A live run does everything for real and is written to the audit log. Results come back at once and appear on the canvas. While the editor is open it also shows the steps lighting up as a run goes, when the flow runs in the same process as the dashboard.

## Backup

Export a flow as JSON from the API (`GET /flows/:id/export`) and import it with `POST /flows/import`. An export holds the graph and names, never secrets.

## Sticker and video tools

The Tool step can turn text into a sticker (large words or a quote bubble), and smooth or slow a replied video of at most 15 seconds. The video effects are off until Settings, Tools allows them. These tools send their result to the chat; a dry run makes and sends nothing. Downloads work for TikTok, Instagram and YouTube links as far as the Cobalt server supports them.
