#import "../src/lib/holidays.typ": special-dates, special-date-entry

// Loading another year's locale must provide its dated navigation labels.
#let USA = special-dates(2027, "usa")
#let ONTARIO = special-dates(2027, "ca-on")
#assert.eq(special-date-entry(USA, 1, 18).label, "MLK Day")
#assert.eq(special-date-entry(USA, 7, 5).label, "Independence Day (Observed)")
#assert.eq(special-date-entry(USA, 12, 24).label, "Christmas Eve / Christmas (Observed)")
#assert.eq(special-date-entry(ONTARIO, 3, 26).label, "Good Friday")
#assert.eq(special-date-entry(ONTARIO, 12, 27).label, "Christmas Day (Observed)")
#assert.eq(special-date-entry(ONTARIO, 12, 28).label, "Boxing Day (Observed)")
#assert.eq(special-date-entry(special-dates(2026, "usa"), 1, 19).label, "MLK Day")
#assert.eq(special-date-entry(special-dates(2026, "ca-on"), 4, 3).label, "Good Friday")
#assert.eq(special-dates(2027, "none"), false)
#assert.eq(special-dates(2027, "off"), false)
#assert.eq(special-dates(2027, "false"), false)
#assert.eq(special-dates(2027, "unknown"), ())
#assert.eq(special-dates(2028, "usa"), ())

Holiday assertions passed.
