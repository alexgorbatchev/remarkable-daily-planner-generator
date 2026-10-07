# Verify native migrations

`preparation-verification.json` records the PDF hash, page count, link count,
source native-file count, and added pages. Preparation verifies date/type
inventory, complete annual Day/Notes coverage, selected page dimensions,
annotated Notes grid geometry, and every rebuilt internal link.

Check that original page order is preserved, all historical backgrounds match the
run's source, and selected future backgrounds match the newly compiled template.
Compare against the source snapshot for this run; previews from an earlier run
may contain older handwriting if the source changed before fresh preparation.

Inspect rendered complete pages before publishing: calendar, historical annotated
Day and Notes pages, cutoff boundaries, handwritten future pages, first/last new
Standups, holidays, and year-end navigation. Raw stroke hashes establish byte
preservation; they do not establish visual alignment beneath a changed background.
Do not embed rendered ink or preview overlays into the migration PDF.

Require every source native file, including metadata-only files and future notes,
to appear once in the import mapping at its logical output page. Successful
remarkable import verifies native bytes and committed page associations and keeps
the destination PDF and `.content` bytes intact. Download imported native files
again with `--no-cache` and compare their hashes to the source. The runner performs
this through complete native archives. Settings transfer then verifies document
tags, mapped page tags, and all eight documented viewport fields, including their
presence or absence. Unrelated content, metadata, and attachments must remain
unchanged from the initialized destination baseline.

Require exit status zero and `state: verified` from remarkable cloud mutations,
or establish their completed result through the fresh readback recovery checks
in [cloud transfer](cloud.md). An error or `committed` state alone is insufficient. Retain
stdout, stderr, the mapping, source backups, and downloaded verification files.
Check destination PDF hash, native page associations, and original preservation.
The version-2 runner writes `cloud-verification.json` and enters `complete` only
after fresh destination verification and another unchanged-source check. A repeat
resume at `complete` rechecks cloud state without repeating mutation commands.
Do not claim tablet synchronization or select/move/erase behavior was checked
unless the user observed it.

Run `just migration-test` and the assembly helper tests when changing the runner.
Work red/green and temporarily disable native copying or link mapping to require
meaningful test failures; restore the change before the final successful checks.
