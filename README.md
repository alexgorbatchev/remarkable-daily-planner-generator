# reMarkable Daily Planner Generator

[![Typst](https://img.shields.io/badge/Powered%20By-Typst-blue.svg)](https://typst.app/)

A customizable daily planner system designed specifically for reMarkable tablet, however could very easily be adopted for any other screen size. In its default form it uses monospace font because I'm a software engineer. 

There are two main variants, one that excludes weekends (Sat/Sun) and one that includes them. Additionally, special dates (holidays, etc.) can be marked via a CSV file (USA and Canada, Ontario included as examples).

Customize navigation, typography, page geometry, and writing sections through `src/config.typ`.

## Structure
The planner generates a PDF with three main components and optional daily standup pages:

Pages are grouped to make day-to-day navigation easy: all Daily Planner pages form one chronological block, followed by all Daily Notes pages, then Daily Standup pages when enabled. Each block follows the same weekend setting. Appending standups keeps the existing Day and Notes page positions unchanged.

### 1. Annual Calendar View (1 page)
- Year overview with navigation to any day
- Quick visual reference for planning sprints and releases
- By default, weekends (Sat/Sun) are excluded from the calendar (use `--weekends=true` to include them)

### 2. Daily Planner Pages
Structured for engineering workflows:

- Primary: Eight grid rows for the day's main objectives
- Secondary: Twenty-five grid rows for additional objectives

Both sections use 5mm square cells, matching Notes and Standup. Each row has one checkbox centered in its first cell. Checkbox size, row counts, section titles, and writing patterns are configurable.

Each daily page includes:

- A left-aligned `YYYY Mon DD Weekday Notes Standup` header, with a bold date and short weekday
- A black box with white text identifying the active page type
- A year link to the annual calendar; the month and day are plain text
- Gray date links above the header, starting with the previous included date and preserving the current page type
- Configurable grid size, line spacing, navigation appearance, and alignment

Special dates (from CSV) can also be visually marked in the calendar view and shown beneath the weekday in the daily header.

### 3. Daily Notes Pages

A full-page 5mm grid for meeting notes and other writing, beneath the shared daily navigation.

### 4. Daily Standup Pages

Standup pages are disabled by default. Enable them with `--standup` or set `enabled: true` inside `STANDUP` in `src/config.typ`. Explicit `--standup=true` or `--standup=false` flags override the config value; omitting the flag preserves it. Both `just build` and `just build-all` accept these flags.

When enabled, there is one standup page per included date, with a grid matching Daily Notes below the daily navigation. The Standup tab identifies the page. Links return to that date's Day and Notes pages or the annual calendar. By default, gray date links show the previous included date first, followed by upcoming dates within the planner year, and preserve the current view. Disabled Standup tabs remain visible as plain text unless `show_disabled_standup` is false.

Customize grid size, writing pattern, style, and color through `STANDUP` in `src/config.typ`. Set `title_show: true` to display a body heading, with configurable title text, font size, and gap. The writing area adjusts to the remaining page height.

## Download

Pre-built 2026 and 2027 PDF planners are available for direct download, with USA, Canada Ontario, and no-locale variants. Each year offers versions with or without weekends. Distribution PDFs use the default Day and Notes pages; Standup is optional when building.

The 2027 PDFs use the 5mm objective grids shown in the previews. The 2026 distribution PDFs use an earlier layout.

<!-- generated -->
- **[2026, No locale, No weekends](build/planner-no-weekends-no-locale-2026.pdf)**
- **[2026, No locale, Weekends](build/planner-weekends-no-locale-2026.pdf)**
- **[2026, USA, No weekends](build/planner-no-weekends-usa-2026.pdf)**
- **[2026, USA, Weekends](build/planner-weekends-usa-2026.pdf)**
- **[2026, Canada Ontario, No weekends](build/planner-no-weekends-canada-ontario-2026.pdf)**
- **[2026, Canada Ontario, Weekends](build/planner-weekends-canada-ontario-2026.pdf)**
- **[2027, No locale, No weekends](build/planner-no-weekends-no-locale-2027.pdf)**
- **[2027, No locale, Weekends](build/planner-weekends-no-locale-2027.pdf)**
- **[2027, USA, No weekends](build/planner-no-weekends-usa-2027.pdf)**
- **[2027, USA, Weekends](build/planner-weekends-usa-2027.pdf)**
- **[2027, Canada Ontario, No weekends](build/planner-no-weekends-canada-ontario-2027.pdf)**
- **[2027, Canada Ontario, Weekends](build/planner-weekends-canada-ontario-2027.pdf)**
<!-- /generated -->

## Preview

### Calendar view, no weekends
![Calendar View / No Weekends](preview/calendar-view--no-weekends.png)

### Calendar view, weekends
![Calendar View / Weekends](preview/calendar-view--weekends.png)

### Day view

The preview shows five Primary rows and twenty-seven Secondary rows. The configured defaults are eight Primary rows and twenty-five Secondary rows, with headings “Primary” and “Secondary”.

![Day view with five Primary Objectives rows, twenty-seven Secondary Objectives rows, and centered checkboxes](preview/day-view.png)

### Day notes view

![Notes view with a 5mm grid and the Notes tab selected](preview/notes-view.png)

### Standup view

![Standup view with the same 5mm grid as Notes and no body heading](preview/standup-view.png)

## Configuration
The following settings are available in `src/config.typ`:

```typst
// Inputs and helpers
#import "lib/options.typ" as options
#import "lib/holidays.typ" as special_dates_lib

// Year for the planner (passed via `--input year=...`)
#let year = int(sys.inputs.at("year", default: "2026"))

// Weekends are excluded by default.
// Set `--input weekends=true` (or use `--weekends=true` in scripts) to include weekends.
// This affects both the daily pages and the calendar view.

// Typography
#let font = "DejaVu Sans Mono"

// Special dates
// Set by build scripts via `--country` (default: usa). Use `--country=none` to disable.
// Special date definitions are read from `dates-YYYY-COUNTRY.csv` in the repo root.
// CSV format: date,style,label (e.g. 2026-01-01,fade,New Year's Day)
// Supported styles: strike, fade

#let special_dates = special_dates_lib.special-dates(year, options.country())

// Calendar rendering configuration
#let calendar = (
  // Note: calendar.weekends means "include weekends".
  weekends: options.weekends(),
  // 0..255 gray level, where 0=black and 255=white.
  fade: 200,
  // line thickness for `style=strike`.
  strike_thickness: 0.8pt,
  // 0..255 gray level for `style=strike` (normal cells).
  strike_color: 100,

  // Horizontal gap between months in the year view.
  column_gap: if options.weekends() { 5mm } else { 15mm },
)

// Device Support - Pre-configured for reMarkable devices:
// - reMarkable 1: 158mm × 210mm
// - reMarkable 2: 158mm × 210mm (default)
// - reMarkable Pro: 158mm × 210mm

// Page layout (optimized for reMarkable 2)
#let page = (
  width: 158mm,
  height: 210mm,
  margin_x: 5mm,
  margin_y: 5mm
)

// Header configuration
#let header = (
  height: 15mm + 3pt,
  // Blank space above the navigation row for the top toolbar.
  top_gap: 4mm,
  date_font_size: 12pt,
  weekday_font_size: 12pt,
  // Font size for the special-day label shown beneath the weekday.
  day_label_font_size: 12pt * 60%,
  day_label_gap: 1mm + 2pt,
  navigation_font_size: 12pt,
  // Omit tokens to hide them; order determines their position.
  navigation_order: ("date", "day", "notes", "standup"),
  navigation_align: left, // left, center, or right
  navigation_gap: 4mm,
  notes_label: "Notes",
  standup_label: "Standup",
  show_disabled_standup: true,

  date_order: ("year", "month", "day"),
  date_separator: " ",
  date_weight: "bold",
  month_short: true,
  day_zero_pad: true,
  weekday_short: true,
  year_link: true, // month and day stay plain text
  year_link_padding: 2pt,

  active_style: "box", // "box", "underline", or "none"
  active_box_color: black,
  active_text_color: auto, // white for boxes, inactive color otherwise
  inactive_text_color: black,
  active_padding: 4pt,
  inactive_padding: 2pt,
  active_underline_thickness: 1pt,
  active_underline_offset: 2pt,
  active_underline_evade: false, // continuous underline

  // Quick jump links (left-aligned above the main header).
  // Shows the previous included date, then upcoming dates in the current page type.
  quick_jump_show: true,
  quick_jump_previous: true,
  quick_jump_same_view: true, // false sends date links to Day pages
  quick_jump_align: left,
  quick_jump_padding: 2pt,
  quick_jump_count: 5, // future dates only; zero allows previous-only navigation
  quick_jump_color: 180, // 0..255 gray level
  quick_jump_font_size: 12pt * 60%,
  quick_jump_gap: 5mm,
  // Navigation row height, reserved even when links are hidden.
  quick_jump_height: 4mm + 1pt,
  // Supported placeholders: {mon}, {month}, {day}, {dd}, {m}, {mm}, {dow}, {weekday}
  quick_jump_format: "{dow} {day}",

  // When your menu button is at the top-right corner, use 10mm, otherwise 5mm
  menu_margin_left: 5mm,
  // When your menu button is at the top-left corner, use 10mm, otherwise 5mm
  menu_margin_right: 5mm
)

// Line styling
#let lines_color = 100  // Gray level: 0=black, 255=white

// Shared writing defaults for every page type and Day section.
#let WRITING = (
  pattern: "grid",   // "lines", "grid", or "none"
  spacing: 5mm,      // Line gap or square grid cell size
  style: "dotted",  // "solid", "dotted", or "dashed"
  color: lines_color,
  thickness: 0.6pt,
)

// Daily planner sections (fully customizable)
#let daily_planner_sections = (
  (
    title_label: "Primary",
    title_font_size: 11pt,
    lines_count: 8,
    writing: WRITING,
    checkbox_show: true,
    // Number of checkboxes per row (default: 1). Grid checkboxes are centered
    // within cells; other patterns place them at the start of each column.
    columns: 1,
    checkbox_size: 4mm - 1.5pt,
    checkbox_color: 200
  ),
  (
    title_label: "Secondary",
    title_font_size: 11pt,
    lines_count: 25,
    writing: WRITING,
    checkbox_show: true,
    checkbox_size: 4mm - 1.5pt,
    checkbox_color: 200
  ),
)

// Daily notes configuration
#let daily_notes = (
  writing: WRITING,
)

// Optional standup heading and the same grid defaults as Notes.
#let STANDUP = (
  enabled: false,
  title_show: false,
  title: "Standup",
  title_font_size: 11pt,
  title_gap: 2mm,
  writing: daily_notes.writing,
)
```

Both navigation rows use `left`, `center`, or `right` alignment. `quick_jump_show: false` hides the entire gray row; `quick_jump_previous: false` hides only the back link. Tab labels and active styling apply to every daily view. Larger font sizes, labels, or padding may require increasing `height`, `quick_jump_height`, `navigation_gap`, or `day_label_gap` to preserve clearance.

All writing areas use the same `writing` settings and share 5mm grid cells by default. Set `pattern` to `"grid"`, `"lines"`, or `"none"`; `spacing` controls square cell size or horizontal line spacing. Set `style`, `color`, and `thickness` to change the strokes. Each Day section can override the defaults with, for example, `writing: (..WRITING, pattern: "grid", spacing: 7mm)`. Standup inherits Notes defaults; use `writing: (..WRITING, pattern: "lines")` inside `STANDUP` for horizontal lines, or `writing: (..daily_notes.writing, spacing: 6mm)` for an independent grid size. `lines_count` controls each Day section's height in rows; checkbox settings remain per section.

## Write a native handwriting page

Save the content as `notes.md`. Use one paragraph or list item per source line. Long entries wrap automatically, and blank lines add space.

```markdown
# Thursday
## Morning
09:30 Design review
- Bring the revised drawings
- [ ] Confirm the delivery date
- [x] Send the agenda
```

With Bun and just installed, run `bun install --frozen-lockfile` once. Then generate the page.

```sh
just ink-page notes.md notes.rm
```

The command writes one local reMarkable v6 ink page with editable strokes and room above the title for the planner header. Black is the default pen color for text, shapes, and diagrams. Choose a fresh output path for each render. If an entry exceeds the page or contains a character the handwriting alphabet cannot draw, the command reports the source line. The result is the ink component of a notebook page.

### Mermaid diagrams

Place a fenced Mermaid block wherever the diagram should appear. For example, this page puts a flowchart between its heading and the next task.

````markdown
# Field visit

```mermaid
flowchart LR
  A[Pack kit] --> B[Visit site] --> C[Log notes]
  class B double-outline
```

- [ ] Bring the field notebook
````

Run the same `just ink-page` command. The planner draws the diagram in editable ballpoint strokes with loosely traced outlines. Box labels, branch labels, and chart text use the same small-cap handwriting as the surrounding notes. In open space, each branch leaves near the middle of the facing side of a decision diamond and follows its own sweep toward the next box. Labels sit close to the ink, above horizontal arrows and on the outer sides of paired vertical arrows. Bar charts use uneven diagonal hatching, and line charts mark each sample with a cross. A bar and a line can share the black pen. A second line series gets a different color so you can follow it through a crossing. You can also set a color explicitly in Mermaid, for example to mark a status. The diagram fits the writing width, and the next entry starts below it.

Edit the Mermaid source and generate a fresh page to change a diagram as a group. The renderer works offline. Words outside the handwriting alphabet use local font outlines, and image nodes produce an error.

Flowchart boxes use a single outline by default. Apply the `double-outline` class to a box or decision diamond to draw a second line just inside its border.

### Positioned diagrams

Use a `.diagram.json` file when the positions of cards, groups, and arrow routes carry meaning. The [coffee lot example](examples/coffee-lot.diagram.json) includes two groups, a decision, and a return route. Render it directly as an editable notebook page.

```sh
just ink-page examples/coffee-lot.diagram.json coffee-lot.rm
```

To include the same figure in a note, put a Markdown image link on its own line. The path is relative to the note. Use angle brackets around a path containing spaces. The next paragraph starts below the figure.

```markdown
# Supply chain
![Coffee lot handoff](examples/coffee-lot.diagram.json)
Review the route.
```

A two-card diagram needs only positions, names, and a connection.

```json
{
  "nodes": [
    { "name": "Receive", "x": 12, "y": 12 },
    { "name": "Inspect", "x": 240, "y": 12, "doubleOutline": true }
  ],
  "arrows": [{ "from": "Receive", "to": "Inspect" }]
}
```

Coordinates start at the canvas's upper left. Cards default to 160 units wide, with height based on their text rows. The canvas grows to include the diagram. Set `width` and `height` to reserve space or reproduce an existing layout.

| Element | Authoring options |
| --- | --- |
| `nodes` | Set `x`, `y`, and `name`. Add an `id` for references independent of the display name, a `tag` above the name, and a `lines` array below. Use `"kind": "decision"` for a diamond, `"dashed": true` for a dashed outer outline, or `"doubleOutline": true` to add a solid inner outline. |
| `zones` | Give a group frame an `x`, `y`, `width`, `height`, and `label`. An optional `detail` sits below the frame's label. Place its cards in the same canvas coordinates. |
| `headings` | Place a free-standing `text` heading at `x`, `y`, optionally with one line of `detail`. |
| `arrows` | Set `from` and `to` to each node’s `id`, or its `name` when it has no separate ID. Supply an ordered `via` array of `[x, y]` waypoints to steer a route, or an open SVG `path` in canvas coordinates for exact ports and curves. `dashed` and `twoWay` control the shaft and heads. |
| Arrow labels | Set `label` for automatic placement, or set `labelAt` to a canvas point and `labelAlign` to `start`, `middle`, or `end`. |

For layouts generated in TypeScript, `layoutNotebookDiagram(scene, left, top, width)` accepts a typed `NotebookDiagramSource` object and returns native strokes and their drawing height. The handwriting package exports both. The same object can be saved as JSON for use in Markdown.

## Building

Install [Typst](https://typst.app/open-source/#download) and [just](https://just.systems/). Run `just` to list commands. The recipes forward arguments to the Bash scripts in `scripts/`.

```bash
# Generate the complete planner using the build script.
just build 2026

# Include standup pages and open the planner.
just build 2026 --standup --open

# Disable standups even when enabled in config.
just build 2026 --standup=false

# Include standups in all country/weekend variants.
just build-all 2026 --standup

# Generate all 2027 distribution variants with the default Day and Notes pages.
just build-all 2027

# Include weekends.
just build 2026 --weekends=true

# Select special dates country (default: usa).
just build 2026 --country=usa

# Disable special date markings.
just build 2026 --country=none

# Open the generated PDF after building.
just build 2026 --open

# Watch for changes (auto-regenerate on save).
just build 2026 --watch

# Compile directly with Typst.
typst compile --root . --input year=2026 src/index.typ build/planner-2026.pdf

# Include standups (direct Typst).
typst compile --root . --input year=2026 --input standup=true src/index.typ build/planner-2026.pdf

# Watch directly with Typst.
typst watch --root . --input year=2026 src/index.typ build/planner-2026.pdf

# Include weekends (direct Typst).
typst compile --root . --input year=2026 --input weekends=true src/index.typ build/planner-2026.pdf

# Select special dates country (direct Typst).
typst compile --root . --input year=2026 --input country=usa src/index.typ build/planner-2026.pdf
```

Single builds write `build/planner-YEAR.pdf`. `--open` opens the PDF in the default macOS app. Batch builds write six country/weekend variants and update that year's download links above, preserving links for other years; they require [ripgrep](https://github.com/BurntSushi/ripgrep).

Special-date presets are included for USA and Canada Ontario in 2026 and 2027. The 2027 files use [OPM's federal holiday dates](https://piv.opm.gov/policy-data-oversight/pay-leave/federal-holidays/) and [Ontario's calendar](https://www.ontario.ca/page/school-year-calendars), together with the named observances in the CSV files. Weekend holidays may also have an observed weekday entry. These presets are editable planner annotations.

To render images, install [Poppler](https://poppler.freedesktop.org/) (`pdftoppm`) and [ImageMagick](https://imagemagick.org/) (`magick`, required for the default shadows):

```bash
# Include standups in the source PDF, then render all page types.
just build 2026 --standup
just preview build/planner-2026.pdf 1:calendar 2:day 263:notes 524:standup
```

Images go in `preview/`. With no arguments, `just preview` uses the 2026 USA batch PDFs. Use `just preview --help` for page specs, resolution, and shadow settings. See [AGENTS.md](AGENTS.md) for validation commands.

## File Structure

```
.
├── justfile                   # Build, preview, and validation commands
├── scripts/
│   ├── build.sh               # Build a single planner PDF
│   ├── build-all.sh           # Build all variants + update README links
│   └── preview.sh             # Render selected PDF pages as PNGs
├── build/                     # Generated PDFs; published variants are tracked
├── preview/                   # Preview images and device photos
├── dates-YYYY-usa.csv         # Special dates (example)
├── dates-YYYY-ca-on.csv       # Special dates (example)
└── src/
    ├── config.typ             # Global configuration
    ├── index.typ              # Main coordinator
    ├── lib/                   # Shared utilities
    │   ├── calendar.typ       # Date calculations
    │   ├── date-navigator.typ # Previous and upcoming date links
    │   ├── holidays.typ       # Special dates loading + helpers
    │   ├── layout.typ         # Page layout system
    │   ├── link.typ           # Navigation links
    │   ├── navigation.typ     # Date header and page tabs
    │   ├── options.typ        # Reads Typst CLI inputs
    │   └── sections.typ       # Shared writing sections and checkboxes
    └── views/                 # Page templates
        ├── calendar.typ       # Annual calendar view
        ├── daily-planner.typ  # Daily task planning
        ├── daily-notes.typ    # Notes pages
        └── daily-standup.typ  # Daily standup pages
```

## License

MIT

## Contributing

Open a PR.
