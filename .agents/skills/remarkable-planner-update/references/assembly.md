# Native page mapping and backgrounds

The runner inventories every PDF page by logical identity `(kind, date)` and
matches physical PDF indices to the downloaded native page IDs. It supports the
observed legacy `pages` / `redirectionPageMap` and modern `cPages` formats. Missing,
duplicate, deleted, inserted, or unsupported native mappings stop the run.

Preparation recognizes the exercised old headers and current default headers.
For outlined or custom headers, supply `--source-map PAGE_MAP_JSON`. Outlined builds
write a matching `.page-map.json` beside the PDF. That map must contain
`pdf_sha256` matching the downloaded background PDF and a `pages` array with one
`kind` and `date` per physical page. Calendar has `date: null`; daily kinds are
`day`, `notes`, and `standup`. Earlier runs emit this file as `page-map.json`.
Never reuse an inventory based only on matching filenames or page counts.

Replacement templates use vector lettering by default. Pass `--no-outline` if the
user requests searchable replacement labels. Keep the resulting page map for
date lookup and future migrations, including when the output mixes both formats.

Keep source page order and existing page types. Treat `--from` as the first new
date, inclusive: retain every dated background before it and preserve the calendar.
Choose backgrounds by `(kind, date)` across all sections, not by taking a physical
prefix of the PDF; historical Notes and Standups may follow future Day pages.
For a planner without weekends, the first included replacement page may fall
after the requested date. Replace selected future backgrounds and append
only missing future Standups. `--no-standup` retains existing Standups. It does
not add new ones; incomplete future Standup link targets stop preparation.
The source must contain a complete annual Day and Notes calendar; weekend
inclusion is derived from those verified dates. Country is an explicit option.

## Template revisions

Apply the requested template changes before preparing the replacement run.
Render affected complete pages and check writing areas, spacing, and page bounds.
If fitting the request requires changing another section or reducing spacing,
resolve that tradeoff with the user before publication. Keep row counts and other
layout choices in the repository template, not as hardcoded migration settings.

The Typst migration template reserves the source Notes grid origin for annotated
future Notes pages. Validation compares its tile dimensions, spacing, and origin
against the original. Annotated future Day/Standup replacement is currently
accepted only when decoded page content is identical. Otherwise the runner stops;
a reviewed geometry override needs implementation before migrating those layouts.

The background assembler copies pages without native ink and rebuilds every
internal PDF link through explicit source-to-output maps. Validation resolves
all output links and checks their destinations and touch rectangles. Unsupported
annotations and unmapped links fail instead of being removed or redirected.

The tablet initializes the destination's native page IDs. Use the explicit
source-to-output map to extract native files and build the remarkable import
mapping. Native import retains the destination PDF and `.content`; the runner then
uses remarkable settings transfer to copy document tags, mapped page tags, and
the eight documented viewport fields. It verifies their values and field presence,
native page identities, unrelated content/metadata, and untouched attachments.
New destination ink must not be overwritten.
Unknown native archive attachments stop the run.
