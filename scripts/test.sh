#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
: "${TMPDIR:?Run through scripts/test-run.sh}"
typst compile --root . --input standup=false tests/navigation.typ "${TMPDIR}/navigation-test.pdf"
typst compile --root . --input standup=true tests/navigation.typ "${TMPDIR}/navigation-standup-test.pdf"
typst compile --root . --input year=2026 --input standup=false src/index.typ "${TMPDIR}/planner-test.pdf"
typst compile --root . --input year=2026 --input standup=true src/index.typ "${TMPDIR}/planner-standup-test.pdf"
for PRESET in blue underline plain writing; do
    typst compile --root . --input year=2026 --input standup=true --input "preset=${PRESET}" tests/render.typ "${TMPDIR}/planner-config-${PRESET}.pdf"
done
bash tests/build-all.sh
just migration-test
uv run --python .venv/bin/python python -m unittest discover -s tests -p 'test_*.py'
