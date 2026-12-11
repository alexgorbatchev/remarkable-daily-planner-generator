set positional-arguments

# List available commands.
default:
    @just --list

# Build a planner, e.g. just build 2026 --standup --open.
build *args:
    bash scripts/build.sh "$@"

alias run := build

# Create a native handwriting page from Markdown, e.g. just ink-page notes.md notes.rm.
ink-page source output:
    @bun handwriting/writeInkPage.ts "$1" "$2"

# Prepare, publish, and resume native planner migrations.
migrate *args:
    uv run --python .venv/bin/python python scripts/migrate.py migration "$@"

# Native migration commands with compact agent output.
run-ai *args:
    AGENT=1 uv run --python .venv/bin/python python scripts/migrate.py "$@"

# Install migration dependencies into the project-local Python environment.
migration-setup:
    if [ ! -x .venv/bin/python ]; then uv venv .venv; fi
    uv pip install --python .venv/bin/python -r scripts/migration/requirements.txt

# Check native copying, page planning, and resumable cloud transitions locally.
migration-test:
    bash scripts/test-run.sh env PYTHONPATH=scripts uv run --python .venv/bin/python python -m unittest discover -s scripts/migration -p 'test_*.py'

# Build all country/weekend variants and update README download links.
build-all *args:
    bash scripts/build-all.sh "$@"

# Render preview PNGs; use --help for page specs and environment options.
preview *args:
    bash scripts/preview.sh "$@"

# Check shell syntax and TypeScript lint/format/types/unused.
lint:
    @for script in scripts/*.sh tests/*.sh; do bash -n "$script" || exit; done
    just ts-fmt-check
    just ts-lint
    just ts-typecheck
    just ts-unused

# Format TypeScript handwriting library.
ts-fmt:
    bun run oxfmt handwriting/ unused.config.ts package.json tsconfig.json .oxlintrc.json .oxfmtrc.json

# Check TypeScript formatting without modifying files.
ts-fmt-check:
    bun run oxfmt --check handwriting/ unused.config.ts package.json tsconfig.json .oxlintrc.json .oxfmtrc.json

# Lint TypeScript handwriting library.
ts-lint:
    bun run oxlint --deny-warnings handwriting/ unused.config.ts

# Typecheck TypeScript handwriting library.
ts-typecheck:
    bun run tsc --noEmit

# Check unused TypeScript exports and properties.
ts-unused:
    bun run --bun ts-unused check tsconfig.json

# Run TypeScript handwriting unit tests with coverage.
ts-test:
    bun test --coverage handwriting/

# Check navigation, smoke-compile both standup settings, and run TypeScript tests.
test:
    bash scripts/test-run.sh bash scripts/test.sh
    just ts-test

# Check shell syntax, TypeScript quality gates, and planner builds.
check: lint test

# Prepare dependencies for local development.
setup:
    typst --version
    mkdir -p .tmp
    bun install
    just migration-setup

# Remove ignored, reinstallable outputs and expired scratch files
clean:
    #!/bin/sh
    set -eu
    git config --no-includes --file .cleanup --list >/dev/null
    targets=$(git config --no-includes --file .cleanup --get-all clean.path) || test "$?" -eq 1
    printf '%s\n' "$targets" | while IFS= read -r target; do
        case "$target" in
            '') continue ;;
            /*|../*|*/../*|*/..|..|.|./*|*/./*) exit 1 ;;
            */) [ -d "$target" ] && [ ! -L "${target%/}" ] || continue ;;
            *) [ -f "$target" ] && [ ! -L "$target" ] || continue ;;
        esac
        git --literal-pathspecs clean -fdX -- "$target"
    done
    if [ -d .tmp ] && [ ! -L .tmp ] && git check-ignore -q -- .tmp/; then
        find .tmp -xdev -mindepth 1 -maxdepth 1 -type f -mtime +0 -ctime +0 \
            -exec git --literal-pathspecs clean -fX -- {} +
    fi
