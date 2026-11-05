#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
SCRATCH="$(mktemp -d "${TMPDIR:-${ROOT_DIR}/.tmp}/planner-test.XXXXXX")"
SCRATCH="$(cd "${SCRATCH}" && pwd -P)"
CHILD=
cleanup() {
    local STATUS=$?
    trap - EXIT HUP INT TERM
    if [[ -n "${CHILD}" ]]; then
        kill -TERM -- "-${CHILD}" 2>/dev/null || true
        for ((ATTEMPT=0; ATTEMPT<50; ATTEMPT++)); do
            kill -0 -- "-${CHILD}" 2>/dev/null || break
            sleep 0.1
        done
        kill -KILL -- "-${CHILD}" 2>/dev/null || true
        wait "${CHILD}" 2>/dev/null || true
    fi
    rm -rf -- "${SCRATCH}"
    exit "${STATUS}"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
export TMPDIR="${SCRATCH}"
export PYTHONDONTWRITEBYTECODE=1
set -m
"$@" &
CHILD=$!
wait "${CHILD}"
