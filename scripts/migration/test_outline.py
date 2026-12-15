"""Check actual drawing reuse across pages, sizes and colors."""

from pathlib import Path
import subprocess
import tempfile
import unittest

import pymupdf

from migration.outline import outline_pdf


class SharedOutlineTests(unittest.TestCase):
    def test_shared_shape_keeps_size_color_and_opacity(self):
        with tempfile.TemporaryDirectory(dir=".tmp") as directory:
            source = Path(directory) / "source.pdf"
            output = Path(directory) / "outlined.pdf"
            subprocess.run(
                ["typst", "compile", "--no-pdf-tags", "-", source],
                input=b"#set page(width: 100pt, height: 100pt, margin: 10pt)\n"
                b'#text(18pt, fill: red)[AA]#pagebreak()#text(30pt, fill: rgb("#0000ff80"))[A]',
                check=True,
            )
            outline_pdf(source, output)
            with pymupdf.open(output) as pdf:
                used = []
                for page in pdf:
                    self.assertFalse(page.get_texttrace())
                    # Count actual calls, since a shared resource dictionary
                    # can also list shapes that this page never draws.
                    calls = {}
                    for ref, name, parent, _ in page.get_xobjects():
                        if parent:
                            count = pdf.xref_stream(parent).count(f"/{name} Do".encode())
                            if count:
                                calls[ref] = count
                    used.append(calls)
                shared = used[0].keys() & used[1].keys()
                self.assertEqual(len(shared), 1)
                ref = shared.pop()
                self.assertEqual([calls[ref] for calls in used], [2, 1])
                first, second = (page.get_drawings() for page in pdf)
                self.assertEqual(len(first), 2)
                self.assertEqual(len(second), 1)
                self.assertNotEqual(first[0]["fill"], second[0]["fill"])
                self.assertEqual(first[0]["fill_opacity"], 1)
                self.assertAlmostEqual(second[0]["fill_opacity"], 128 / 255, places=5)
                self.assertGreater(second[0]["rect"].height, first[0]["rect"].height)
