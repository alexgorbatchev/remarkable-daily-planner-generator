#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"
mkdir -p .tmp
WORK_DIR="$(mktemp -d .tmp/distribution-test.XXXXXX)"
cp -R src scripts "${WORK_DIR}/"
cp README.md dates-2026-usa.csv dates-2026-ca-on.csv dates-2027-usa.csv dates-2027-ca-on.csv "${WORK_DIR}/"

bash "${WORK_DIR}/scripts/build-all.sh" 2027

for YEAR in 2026 2027; do
  COUNT="$(rg -c "^- \\*\\*\\[${YEAR}," "${WORK_DIR}/README.md")"
  [[ "${COUNT}" == 6 ]] || { printf 'Expected six download links for %s, got %s\n' "${YEAR}" "${COUNT}" >&2; exit 1; }
done

for PDF in "${WORK_DIR}"/build/*-2027.pdf; do
  [[ -s "${PDF}" ]] || { printf 'Missing PDF: %s\n' "${PDF}" >&2; exit 1; }
done

printf '%s\n' 'Batch distribution assertions passed.'
