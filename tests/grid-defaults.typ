#import "../src/config.typ" as config
#import "../src/views/daily-planner.typ": daily-planner
#import "../src/views/daily-notes.typ": daily-notes
#import "../src/views/daily-standup.typ": daily-standup
#import "helpers.typ": descendants, plain

// Evaluate the actual view callbacks so per-view defaults cannot silently drift.
#let backgrounds(view) = {
  let areas = descendants(view, block).filter(it => it.at("height", default: auto) != auto)
  areas.map(area => {
    let callbacks = descendants(area, layout(_ => none).func())
    assert.eq(callbacks.len(), 1)
    callbacks.first().fields().at("func")((
      width: config.page.width - 2 * config.page.margin_x,
      height: area.height,
    ))
  })
}
#let DAY = backgrounds(daily-planner(year: 2026, month: 10, day: 7))
#let NOTES = backgrounds(daily-notes(year: 2026, month: 10, day: 7)).first()
#let STANDUP = backgrounds(daily-standup(2026, 10, 7)).first()
#let TITLES = {
  let headings = descendants(daily-planner(year: 2026, month: 10, day: 7), block).filter(it => it.at("height", default: auto) == auto)
  headings.map(it => plain(it.body)).filter(it => it in config.daily_planner_sections.map(section => section.title_label))
}
#let EXPECTED_TITLES = sys.inputs.at("expected-section-titles", default: config.daily_planner_sections.map(section => section.title_label).join("|")).split("|")
#assert.eq(TITLES, EXPECTED_TITLES, message: "Day must display the requested section headings")
#let REFERENCE_STROKE = descendants(DAY.first(), line).first().stroke
#let VERTICAL_OFFSETS(background) = {
  let verticals = descendants(background, place).filter(it => it.body.func() == line and it.body.at("length", default: none) == none)
  verticals.map(it => it.dx)
}

#for background in (..DAY, NOTES, STANDUP) {
  let strokes = descendants(background, line)
  assert(strokes.len() > 0)
  for shape in strokes {
    assert.eq(shape.stroke, REFERENCE_STROKE, message: "Default Day, Notes, and Standup must render identical grid strokes and dots")
  }
  assert.eq(VERTICAL_OFFSETS(background), VERTICAL_OFFSETS(DAY.first()), message: "Default views must use identical grid column positions")
}

// Explicit per-page customization still reaches the shared renderer intact.
#let CUSTOM_WRITING = (..config.WRITING, spacing: 6mm, thickness: 0.8pt, color: 180, style: "solid")
#let CUSTOM_NOTES = backgrounds(daily-notes(year: 2026, month: 10, day: 7, settings: (writing: CUSTOM_WRITING))).first()
#let CUSTOM_STANDUP = backgrounds(daily-standup(2026, 10, 7, settings: (..config.STANDUP, writing: CUSTOM_WRITING))).first()
#for background in (CUSTOM_NOTES, CUSTOM_STANDUP) {
  let strokes = descendants(background, line)
  for shape in strokes {
    assert.eq(shape.stroke.paint, luma(CUSTOM_WRITING.color))
    assert.eq(shape.stroke.thickness, CUSTOM_WRITING.thickness)
    assert.eq(shape.stroke.dash, line(stroke: (dash: CUSTOM_WRITING.style)).stroke.dash)
  }
  let offsets = VERTICAL_OFFSETS(background)
  assert.eq(offsets.at(1) - offsets.first(), CUSTOM_WRITING.spacing)
}

Grid default assertions passed.
