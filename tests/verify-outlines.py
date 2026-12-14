"""Check actual distribution PDFs, including every planner view."""

import hashlib
import json
from pathlib import Path
import sys

import pymupdf


def verify(path, year):
    with pymupdf.open(path) as pdf:
        assert all(not page.get_texttrace() for page in pdf), path
        mapping = json.loads(path.with_suffix(".page-map.json").read_text())
        assert mapping["pdf_sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()
        pages = mapping["pages"]
        assert len(pages) == len(pdf)
        assert pages[0] == {"kind": "calendar", "date": None}
        count = 365 if path.name.startswith("planner-weekends-") else 261
        kinds = ["day", "notes", "standup"] if year == "2026" else ["day", "notes"]
        assert len(pdf) == 1 + count * len(kinds)
        for block, kind in enumerate(kinds):
            start = 1 + block * count
            assert pages[start] == {"kind": kind, "date": year + "-01-01"}
            assert pages[start + count - 1] == {"kind": kind, "date": year + "-12-31"}
            assert pdf[start].get_links()
            assert not pdf[start].get_images()
            assert pdf[start].get_xobjects()


root = Path(sys.argv[1])
variants = list((root / "build").glob("*-2027.pdf"))
assert len(variants) == 6
for filename in variants:
    verify(filename, "2027")
verify(root / "outlined.pdf", "2026")

with pymupdf.open(root / "build/planner-2026.pdf") as original, pymupdf.open(root / "outlined.pdf") as outlined:
    assert "January" in original[0].get_text()
    for index in (0, 1, 262, 523):
        old, new = original[index], outlined[index]
        assert old.rect == new.rect
        assert [(link["from"], link["page"], link["to"]) for link in old.get_links()] == [
            (link["from"], link["page"], link["to"]) for link in new.get_links()
        ]
        # Font hinting can affect edge pixels. Missing labels and damaged grids
        # must still be visible to this comparison.
        a, b = [page.get_pixmap(dpi=180, colorspace=pymupdf.csGRAY).samples for page in (old, new)]
        assert sum(abs(x - y) for x, y in zip(a, b)) / len(a) < (2 if index == 0 else 0.5)
