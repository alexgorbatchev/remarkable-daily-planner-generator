import io
import tempfile
import unittest
from pathlib import Path

import rmscene
from rmscene import scene_items as si, scene_stream as ss
from rmscene.crdt_sequence import CrdtSequenceItem
from rmscene.tagged_block_common import CrdtId

from migration.background import inventory
from migration.native import NativeDocument, prepare_transfer
from test_native import fixture


def native_bytes(blocks):
    stream = io.BytesIO()
    rmscene.write_blocks(stream, blocks)
    return stream.getvalue()


def line_block(value=None, deleted=899):
    return ss.SceneLineItemBlock(CrdtId(0, 11), CrdtSequenceItem(CrdtId(1, 16), CrdtId(0, 0), CrdtId(0, 0), deleted, value))


class AnnotationInventoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=Path.cwd() / ".tmp")
        self.directory = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def pages(self, data):
        source = NativeDocument(fixture(self.directory, "source", ["a", "b", "c", "d", "e"], {"b": data}))
        return source, inventory(source, 2026)

    def test_deleted_line_does_not_lock_background_and_is_still_transferred(self):
        data = native_bytes([ss.PageInfoBlock(1, 0, 0, 0), line_block()])
        source, pages = self.pages(data)
        self.assertFalse(pages[1]["has_annotations"])
        target = NativeDocument(fixture(self.directory, "target", ["v", "w", "x", "y", "z"]))
        transfer = self.directory / "transfer"
        transfer.mkdir()
        records = prepare_transfer(source, target, pages, transfer)
        self.assertEqual(records[0]["output_index"], 1)
        self.assertEqual((transfer / "page-0001.rm").read_bytes(), data)

    def test_live_stroke_highlight_and_typed_text_lock_background(self):
        line = si.Line(si.PenColor.BLACK, si.Pen.FINELINER_2, [si.Point(10, 20, 0, 0, 4, 255)], 1, 0)
        glyph = ss.SceneGlyphItemBlock(CrdtId(0, 11), CrdtSequenceItem(CrdtId(1, 16), CrdtId(0, 0), CrdtId(0, 0), 0, si.GlyphRange(None, 1, "x", si.PenColor.YELLOW, [si.Rectangle(1, 2, 3, 4)])))
        for blocks in ([line_block(line, 0)], [glyph], list(ss.simple_text_document("hello")), [ss.PageInfoBlock(1, 0, 1, 1)]):
            with self.subTest(blocks=blocks):
                self.assertTrue(self.pages(native_bytes(blocks))[1][1]["has_annotations"])

    def test_metadata_only_file_does_not_lock_background(self):
        self.assertFalse(self.pages(native_bytes([ss.MigrationInfoBlock(CrdtId(1, 1), True), ss.PageInfoBlock(1, 0, 0, 0)]))[1][1]["has_annotations"])

    def test_unknown_block_and_unparsed_line_data_lock_background(self):
        unknown = native_bytes([]) + bytes([0, 0, 0, 0, 0, 1, 1, 127])
        extra = line_block()
        extra.extra_data = b"unknown"
        for data in (unknown, native_bytes([extra])):
            with self.subTest(data=data):
                self.assertTrue(self.pages(data)[1][1]["has_annotations"])

    def test_malformed_native_file_stops_inventory(self):
        with self.assertRaises(ValueError):
            self.pages(b"not a native file")


if __name__ == "__main__":
    unittest.main()
