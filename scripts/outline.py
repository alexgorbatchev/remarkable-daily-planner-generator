"""Publish complete outlined builds and their checksum-bound page maps."""

from pathlib import Path
import subprocess
import sys
import tempfile
import time

from migration.background import annual_dates
from migration.native import digest, write_json
from migration.outline import outline_pdf


def planner_pages(year, count):
    # The index emits the calendar, Day, Notes and optional Standup blocks.
    for weekends in (False, True):
        dates = annual_dates(year, weekends)
        for blocks in (2, 3):
            if count == 1 + blocks * len(dates):
                kinds = ("day", "notes", "standup")[:blocks]
                return [{"kind": "calendar", "date": None}] + [
                    {"kind": kind, "date": day} for kind in kinds for day in dates
                ]
    raise ValueError(f"Unexpected planner length for {year}: {count}")


def publish(source, output, year):
    result = source.with_name("outlined.pdf")
    count = outline_pdf(source, result)
    mapping = source.with_name("page-map.json")
    write_json(mapping, {"pdf_sha256": digest(result.read_bytes()), "pages": planner_pages(year, count)})
    result.replace(output)
    mapping.replace(output.with_suffix(".page-map.json"))


def watch(command, source, output, year):
    # Let Typst track its own dependencies. Snapshot each completed PDF so
    # another save during conversion cannot change the input under MuPDF.
    previous = None
    with subprocess.Popen(command) as process:
        try:
            while process.poll() is None:
                time.sleep(0.2)
                if not source.exists():
                    continue
                stamp = source.stat().st_mtime_ns
                if stamp == previous:
                    continue
                data = source.read_bytes()
                if not data.rstrip().endswith(b"%%EOF") or source.stat().st_mtime_ns != stamp:
                    continue
                snapshot = source.with_name("snapshot.pdf")
                snapshot.write_bytes(data)
                publish(snapshot, output, year)
                previous = stamp
                print(f"Outlined {output}", flush=True)
        finally:
            if process.poll() is None:
                process.terminate()
    return process.returncode


def main(mode, output, year, *inputs):
    with tempfile.TemporaryDirectory(dir=".tmp") as work:
        source = Path(work) / "template.pdf"
        command = ["typst", mode, "--no-pdf-tags", *inputs, "src/index.typ", source]
        if mode == "watch":
            return watch(command, source, Path(output), int(year))
        subprocess.run(command, check=True)
        publish(source, Path(output), int(year))


if __name__ == "__main__":
    try:
        sys.exit(main(*sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(130)
