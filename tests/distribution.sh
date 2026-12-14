#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"
WORK_DIR="${TMPDIR:?Run through tests/build-all.sh}"
cp -R src scripts "${WORK_DIR}/"
cp README.md dates-2026-usa.csv dates-2026-ca-on.csv dates-2027-usa.csv dates-2027-ca-on.csv "${WORK_DIR}/"

bash "${WORK_DIR}/scripts/build-all.sh" 2027 --standup=false

for YEAR in 2026 2027; do
  COUNT="$(rg -c "^- \\*\\*\\[${YEAR}," "${WORK_DIR}/README.md")"
  [[ "${COUNT}" == 6 ]] || { printf 'Expected six download links for %s, got %s\n' "${YEAR}" "${COUNT}" >&2; exit 1; }
done

for PDF in "${WORK_DIR}"/build/*-2027.pdf; do
  [[ -s "${PDF}" ]] || { printf 'Missing PDF: %s\n' "${PDF}" >&2; exit 1; }
  [[ -s "${PDF%.pdf}.page-map.json" ]] || { echo "Missing page map for ${PDF}" >&2; exit 1; }
done

bash "${WORK_DIR}/scripts/build.sh" 2026 --standup
cp "${WORK_DIR}/build/planner-2026.pdf" "${WORK_DIR}/outlined.pdf"
cp "${WORK_DIR}/build/planner-2026.page-map.json" "${WORK_DIR}/outlined.page-map.json"
bash "${WORK_DIR}/scripts/build.sh" 2026 --standup --outline=false
[[ ! -e "${WORK_DIR}/build/planner-2026.page-map.json" ]]
uv run --python .venv/bin/python python tests/verify-outlines.py "${WORK_DIR}"

printf '%s\n' 'Batch distribution assertions passed.'
