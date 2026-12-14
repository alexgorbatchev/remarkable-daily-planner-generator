#!/usr/bin/env bash
# Shared by single and distribution builds.
OUTLINE=true

set_outline() {
  case "$1" in
    --outline|--outline=true) OUTLINE=true ;;
    --outline=false) OUTLINE=false ;;
    *) die "--outline requires true or false" ;;
  esac
}

compile_planner() {
  local mode="$1" output="$2"
  shift 2
  if [[ "${OUTLINE}" == false ]]; then
    # A long-running watch won't return to retire a previous build's map.
    if [[ "${mode}" == compile || -f "${output%.pdf}.page-map.json" ]]; then
      typst compile "$@" src/index.typ "${output}"
      rm -f -- "${output%.pdf}.page-map.json"
    fi
    if [[ "${mode}" == watch ]]; then
      typst watch "$@" src/index.typ "${output}"
    fi
  else
    command -v uv &> /dev/null || die "Install uv to outline labels or use --outline=false"
    mkdir -p .tmp
    uv run --no-project --with-requirements scripts/migration/requirements.txt \
      python scripts/outline.py "${mode}" "${output}" "${YEAR}" "$@"
  fi
}
