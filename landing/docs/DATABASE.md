# Database

The whole database is described in `server/db/schema-sync.ts`. It is applied at every start, under a lock, so several instances cannot run it at once. The old migration tracking table is left in place and ignored.

## Add a table or a column

Add it to `tables` (indexes go in `indexes`), then add the same column to the typed definitions in `server/db/schema*.ts`. A test fails if the two disagree. A new `NOT NULL` column without a default also needs a `backfill` entry.

## Add a one-time step

Renames, type changes, drops and data rewrites go at the end of `steps` with a new permanent id. Applied steps are recorded in `allov.schema_steps` and never run again. To rename: add the new column, copy the data, switch the code, and drop the old column in a later release.

## Destructive steps

One step removes columns: `2026-12-drop-legacy-send-columns` drops `messages.send_class`, `messages.fingerprint` and one old index. Release 1.2.0 already dropped them, so it only acts on a database that never ran that release, and nothing reads them. A future one needs a database backup first and must say so in its comment. `messages.media_data` is kept: the retention job still uses it to move files stored by older versions into the bucket.

## The startup log

`Database schema is up to date` means nothing changed. `Database schema updated: ...` lists what was applied. `Schema drift: ...` reports a difference that is not repaired automatically. A failed step stops the start and names the step.
