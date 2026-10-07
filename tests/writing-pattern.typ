#import "../src/config.typ" as config
#import "../src/lib/writing-pattern.typ": writing-pattern
#import "../src/lib/sections.typ": writing-section, checkbox-row, section-writing-body
#import "../src/views/daily-notes.typ": daily-notes
#import "../src/views/daily-planner.typ": daily-planner
#import "helpers.typ": descendants, plain

// Inspect generated shapes and positions, rather than configuration constants.
#let SIZE = (width: 32mm, height: 22mm)

// Every horizontal stroke must end at the final whole-cell column boundary.
#for spacing in (5mm, 6mm) {
  for width in (30mm, 32mm, 34mm, 148mm) {
    let background = writing-pattern((width: width, height: 30mm), (..config.WRITING, pattern: "grid", spacing: spacing))
    let horizontals = descendants(background, place).filter(it => it.body.at("length", default: none) != none)
    let verticals = descendants(background, place).filter(it => it.body.at("length", default: none) == none)
    let right = calc.floor(width / spacing) * spacing
    assert.eq(verticals.last().dx, right, message: "Grid needs its final whole-cell vertical boundary")
    for boundary in horizontals {
      assert.eq(boundary.body.length, right, message: "Grid strokes must not extend beyond the last complete column")
    }
  }
}

// Smaller default checkboxes retain the same cell centers in both axes.
#for section in config.daily_planner_sections {
  let original = (..section, checkbox_size: 4mm)
  let row = checkbox-row(section, SIZE.width)
  let original-row = checkbox-row(original, SIZE.width)
  let shape = descendants(row, rect).first()
  assert(shape.width < 4mm and shape.height < 4mm, message: "Default checkboxes must be smaller than the previous 4mm squares")
  assert.eq(shape.width, 4mm - 1.5pt)
  assert.eq(shape.height, 4mm - 1.5pt)
  let position = descendants(row, place).first()
  let original-position = descendants(original-row, place).first()
  assert(calc.abs((position.dx.length + shape.width.length / 2) - (original-position.dx.length + 2mm)) < 0.0001pt)
  let body = section-writing-body(SIZE, section)
  let original-body = section-writing-body(SIZE, original)
  let rows = descendants(body, place).filter(it => it.body.func() == box)
  let original-rows = descendants(original-body, place).filter(it => it.body.func() == box)
  assert.eq(rows.len(), section.lines_count)
  for (current, previous) in rows.zip(original-rows) {
    assert(calc.abs((current.dy.length + shape.height.length / 2) - (previous.dy.length + 2mm)) < 0.0001pt)
  }
}

// Default Day, Notes, and Standup grids share their rendered cell dimensions.
#let NOTES_GRID = writing-pattern(SIZE, config.daily_notes.writing)
#let STANDUP_GRID = writing-pattern(SIZE, config.STANDUP.writing)
#let GRID_OFFSETS(background) = descendants(background, place).filter(it => it.body.at("length", default: none) != none).map(it => it.dy)
#let NOTES_CELL_SIZE = GRID_OFFSETS(NOTES_GRID).at(1) - GRID_OFFSETS(NOTES_GRID).first()
#assert.eq(GRID_OFFSETS(STANDUP_GRID).at(1) - GRID_OFFSETS(STANDUP_GRID).first(), NOTES_CELL_SIZE)
#for section in config.daily_planner_sections {
  let background = section-writing-body(SIZE, section)
  let offsets = GRID_OFFSETS(background)
  assert.eq(offsets.at(1) - offsets.first(), NOTES_CELL_SIZE, message: "Day cells must match the Notes and Standup grid size")
}

#let CENTERED_ROW_SETTINGS = (..config.daily_planner_sections.first(), columns: 1, checkbox_size: 4mm, writing: (..config.WRITING, pattern: "grid", spacing: 6mm))
#let CENTERED_ROW = checkbox-row(CENTERED_ROW_SETTINGS, 32mm)
#assert.eq(descendants(CENTERED_ROW, place).len(), 1)
#assert.eq(descendants(CENTERED_ROW, place).first().dx, 2mm)

#for (width, expected) in ((32mm, (2mm, 14mm)), (34mm, (3mm, 15mm)), (30mm, (1mm, 13mm))) {
  let row = checkbox-row((..CENTERED_ROW_SETTINGS, columns: 2), width)
  assert.eq(descendants(row, place).map(it => it.dx), expected)
  assert.eq(descendants(row, rect).len(), 2)
}

#for style in ("dotted", "solid", "dashed") {
  let settings = (..config.WRITING, pattern: "lines", spacing: 7mm, style: style, color: 180, thickness: 0.8pt)
  let pattern = writing-pattern(SIZE, settings)
  let strokes = descendants(pattern, line)
  assert.eq(strokes.len(), 4)
  assert.eq(descendants(pattern, place).map(it => it.dy), (0mm, 7mm, 14mm, 21mm))
  for stroke in strokes {
    assert.eq(stroke.length, SIZE.width)
    assert.eq(stroke.stroke.paint, luma(180))
    assert.eq(stroke.stroke.thickness, 0.8pt)
    assert.eq(stroke.stroke.dash, line(stroke: (dash: style)).stroke.dash)
  }
  assert.eq(descendants(pattern, rect).len(), 0)
}

#for (spacing, width, height) in ((5mm, 30mm, 21mm), (6mm, 30mm, 19mm)) {
  let pattern = writing-pattern(SIZE, (..config.WRITING, pattern: "grid", spacing: spacing))
  let shapes = descendants(pattern, box)
  assert.eq(shapes.len(), 1)
  assert.eq(shapes.first().width, width)
  assert.eq(shapes.first().height, height)
  assert.eq(descendants(pattern, align).first().alignment, center + top)
  let horizontals = descendants(pattern, place).filter(it => it.body.at("length", default: none) != none)
  assert.eq(horizontals.map(it => it.dy), range(0, int(calc.floor(SIZE.height / spacing)) + 1).map(index => index * spacing))
  let verticals = descendants(pattern, place).filter(it => it.body.at("length", default: none) == none)
  assert.eq(verticals.map(it => it.dx), range(0, int(calc.floor(SIZE.width / spacing)) + 1).map(index => index * spacing))
}

// Whole cells must still fit when the available area divides exactly.
#let BOUNDED = writing-pattern((width: 30mm, height: 24mm), (..config.WRITING, pattern: "grid", spacing: 6mm))
#assert.eq(descendants(BOUNDED, box).first().width, 30mm)
#assert.eq(descendants(BOUNDED, box).first().height, 24mm)
#assert.eq(descendants(BOUNDED, place).filter(it => it.body.at("length", default: none) != none).map(it => it.dy), (0mm, 6mm, 12mm, 18mm, 24mm))
#assert.eq(writing-pattern(SIZE, (..config.WRITING, pattern: "none")), none)

// Grids need every horizontal boundary, including the bottom edge.
// Fixed Day rows must also survive slightly shortened measured layout areas.
#for style in ("solid", "dotted", "dashed") {
  for (rows, spacing) in ((5, 7mm), (18, 7mm), (4, 6mm)) {
    for shortfall in (0mm, 0.01mm) {
      let height = rows * spacing - shortfall
      let settings = (..config.WRITING, pattern: "grid", spacing: spacing, style: style, color: 180, thickness: 0.8pt)
      let background = writing-pattern((width: 148mm, height: height), settings, rows: rows)
      let shape = descendants(background, box).first()
      assert.eq(shape.height, height, message: "Grid must include the final writing row")
      let boundaries = descendants(background, place).filter(it => it.body.at("length", default: none) != none)
      assert.eq(boundaries.len(), rows + 1)
      assert.eq(boundaries.last().dy, height)
      for (index, boundary) in boundaries.enumerate() {
        assert.eq(boundary.dy, calc.min(index * spacing, height))
        assert.eq(boundary.body.length, shape.width)
        assert.eq(boundary.body.stroke.paint, luma(180))
        assert.eq(boundary.body.stroke.thickness, 0.8pt)
        assert.eq(boundary.body.stroke.dash, line(stroke: (dash: style)).stroke.dash)
      }
    }
  }
}

#for rows in (3, 7, 13) {
  let pattern = writing-pattern((width: 148mm, height: rows * 7mm), (..config.WRITING, pattern: "lines", spacing: 7mm))
  assert.eq(descendants(pattern, line).len(), rows + 1, message: "Include the last boundary line in a whole-row area")
}

// Explicit Day row counts keep boundary lines despite fractional layout rounding.
#let FIXED_ROWS = writing-pattern((width: 148mm, height: 48.99mm), (..config.WRITING, pattern: "lines", spacing: 7mm), rows: 7)
#assert.eq(descendants(FIXED_ROWS, line).len(), 8)
#assert.eq(descendants(FIXED_ROWS, place).last().dy, 48.99mm)

#for pattern in ("lines", "grid", "none") {
  for checkboxes in (false, true) {
    let settings = (..config.daily_planner_sections.first(), lines_count: 3, columns: 2, checkbox_show: checkboxes, checkbox_size: 4mm, writing: (..config.WRITING, pattern: pattern, spacing: 8mm))
    let section = writing-section(settings)
    let areas = descendants(section, block).filter(it => it.at("height", default: auto) != auto)
    assert.eq(areas.len(), 1)
    assert.eq(areas.first().height, 24mm)
    let body = section-writing-body((width: 32mm, height: areas.first().height), settings)
    let placements = descendants(body, place).filter(it => it.body.func() == box)
    let offsets = if pattern == "grid" { (1.7mm, 9.7mm, 17.7mm) } else { (2mm, 10mm, 18mm) }
    assert.eq(placements.len(), if checkboxes { offsets.len() } else { 0 })
    for (placement, offset) in placements.zip(offsets) {
      assert.eq(placement.dy.ratio, 0%)
      assert(calc.abs(placement.dy.length - offset) < 0.0001pt)
    }
    assert.eq(descendants(body, rect).len(), if checkboxes { 6 } else { 0 })
  }
}

#for pattern in ("grid", "lines", "none") {
  let notes = daily-notes(year: 2026, month: 9, day: 30, settings: (writing: (..config.WRITING, pattern: pattern)))
  let areas = descendants(notes, block).filter(it => it.at("height", default: auto) != auto)
  assert.eq(areas.len(), 1)
  assert.eq(areas.first().height, config.page.height - 2 * config.page.margin_y - config.header.height)
}

// Verify Day emits the configured objective sections, in order and at their sizes.
#let DAY = daily-planner(year: 2026, month: 9, day: 30)
#let DAY_AREAS = descendants(DAY, block).filter(it => it.at("height", default: auto) != auto)
#let DAY_TITLES = config.daily_planner_sections.map(it => it.title_label)
#for (index, section) in config.daily_planner_sections.enumerate() {
  // Explicit inputs check requested allocations; ordinary fixtures follow config.
  let expected_rows = int(sys.inputs.at("expected-objective-rows-" + str(index), default: str(section.lines_count)))
  assert.eq(DAY_AREAS.at(index).height, expected_rows * section.writing.spacing, message: "Objective writing area must fit every requested row")
  let body = section-writing-body((width: config.page.width - 2 * config.page.margin_x, height: DAY_AREAS.at(index).height), section)
  assert.eq(descendants(body, place).filter(it => it.body.func() == box).len(), if section.checkbox_show { expected_rows } else { 0 }, message: "Every objective row needs its own checkbox")
}
#assert.eq(DAY_AREAS.len(), config.daily_planner_sections.len())
#assert.eq(descendants(DAY, block).filter(it => it.at("height", default: auto) == auto).map(it => plain(it.body)).filter(it => it in DAY_TITLES), DAY_TITLES)
#for index in range(DAY_AREAS.len()) {
  let area = DAY_AREAS.at(index)
  let section = config.daily_planner_sections.at(index)
  assert.eq(area.height, section.lines_count * section.writing.spacing)
  let background = writing-pattern((width: config.page.width - 2 * config.page.margin_x, height: area.height), section.writing, rows: section.lines_count)
  if section.writing.pattern == "grid" {
    let boundaries = descendants(background, place).filter(it => it.body.at("length", default: none) != none)
    assert.eq(boundaries.len(), section.lines_count + 1)
    assert.eq(boundaries.last().dy, area.height)
  } else if section.writing.pattern == "lines" {
    assert.eq(descendants(background, line).len(), section.lines_count + 1)
  } else {
    assert.eq(background, none)
  }
}

// Section count remains configurable rather than fixed inside the view.
#let CUSTOM_SECTIONS = range(3).map(index => (..config.daily_planner_sections.first(), title_label: "Custom " + str(index)))
#let CUSTOM_DAY = daily-planner(year: 2026, month: 9, day: 30, sections: CUSTOM_SECTIONS)
#assert.eq(descendants(CUSTOM_DAY, block).filter(it => it.at("height", default: auto) != auto).len(), 3)

Writing pattern assertions passed.
