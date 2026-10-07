---
name: remarkable-planner-update
description: Use when slicing an existing reMarkable planner at a date and replacing future page templates while preserving editable native handwriting, including reuploads after template changes.
author: alexgorbatchev
metadata:
  created_on: 2026-09-30 07:29
  last_modified: 2026-10-06 15:07
  status: current
---

Use this workflow for an existing annotated planner; use ordinary build commands
for a fresh PDF without native handwriting to migrate.

1. Establish the source document, retained-through date, first replacement date,
   new title, country, and whether to add missing Standup pages. Reuse explicit
   conversation decisions. `--from` is the first replacement date, inclusive:
   keeping today means passing tomorrow. Resolve requested relative dates using
   the verified current date and user timezone, then state both absolute dates.
   Preserve those dates when resuming on another day. Do not derive a cutoff
   from a filename or choose one without a user instruction.
2. Read [setup](references/setup.md), [assembly](references/assembly.md),
   [cloud transfer](references/cloud.md), and [verification](references/verification.md).
   Read `AGENT=1 remarkable skill` before operational commands. Use only
   `remarkable` for cloud access, with `AGENT=1` on every invocation.
3. Check the required capabilities against the installed CLI's embedded skill.
   If native archive export, new PDF upload, or required tag/viewport transfer is
   unavailable, report the missing operation and stop that dependent cloud step.
   Never use rmapi, rm-upload, direct cloud requests, or old temporary scripts as
   a substitute. The runner requires remarkable CLI 1.2+ for these operations.
4. Run `just migrate prepare --source SOURCE --from YYYY-MM-DD --title 'NEW TITLE'`
   with the established inputs, or use `--source-archive` with a verified remarkable
   archive for local preparation. Save the background PDF, page map, and manifest
   in an unused `.tmp/` directory.
5. Inspect the background PDF and the reported page/link counts before publishing.
   Slice by logical page date, preserving source order across Day, Notes, and
   Standup sections; do not split a physical PDF prefix at today's Day page.
   Keep all original pages, including handwritten future pages and previously
   appended Standups. Add only missing requested future Standups. Stop on ambiguous
   inventory or writing-area geometry; do not discard ink to make the run pass.
6. With authorization for the reviewed result, run `just migrate publish RUN_DIR`.
   Preserve the original and create a separate destination. Have the user
   open it on the tablet, return to My files, and sync to initialize native page IDs.
7. Run `just migrate resume RUN_DIR` to import mapped native files and transfer
   tags/viewport settings as described in [cloud transfer](references/cloud.md).
   Never invent page IDs or CRDT state,
   discard conflicting destination ink, or flatten handwriting into the PDF.
8. Verify native bytes, page associations, PDF hash, and original preservation.
   Require successful exit status and `state: verified` from cloud mutations, or
   the fresh readback recovery proof in [cloud transfer](references/cloud.md).
   Save verification evidence; distinguish cloud checks from observed tablet editing.
9. Retain every run, temporary script, backup, page map, and verification log.
   Return the document title, retained-through and replacement dates, page count,
   native-file count, and run path. After verified transfer, have the user sync
   again to download the imported handwriting and settings.

For a requested template revision, follow the reupload guidance in
[assembly](references/assembly.md) and [cloud transfer](references/cloud.md).
Prepare a new reviewed run from the verified source containing the original ink.
For timeout recovery, resume the existing run and destination instead.

Use `just migrate status RUN_DIR` to inspect saved state without cloud access.
After an ambiguous import, inspect the destination before selecting the next
action. Never blindly repeat an import, create another copy because of a timeout,
or modify saved document IDs to bypass a conflict.
