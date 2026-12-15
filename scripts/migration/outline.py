"""Convert text in fresh Typst planner templates to vector artwork."""

import math
import re

import pymupdf


# Typst emits one line of text operators followed by ET. Reject other layouts
# instead of editing ambiguous PDF content or rasterizing the writing grid.
TEXT_RUN = re.compile(rb"^BT 0 Tr/[^\n]+T[Jj]\nET$", re.MULTILINE)

# In MuPDF's glyph-only SVG export, each filled path follows a transform
# or color operator. Leave both on the page so each use inherits them.
GLYPH_PATH = re.compile(rb"(?<=cm |rg )[-.0-9]+ [-.0-9]+ m [-.0-9 mlch]*f(?=[ /])")


class GlyphForms:
    """Share filled paths by exact geometry within one output PDF."""

    def __init__(self, pdf):
        self.pdf = pdf
        self.names = {}
        self.xobjects = pdf.get_new_xref()
        pdf.update_object(self.xobjects, "<< >>")

    def draw(self, match):
        path = match[0]
        if path not in self.names:
            # Enclose every endpoint and Bézier control point, including
            # descenders and overhangs. PDF clips forms to this box.
            extent = 1 + math.floor(max(abs(float(n)) for n in re.findall(rb"[-.0-9]+", path)))
            name = f"G{len(self.names)}"
            ref = self.pdf.get_new_xref()
            self.pdf.update_object(
                ref,
                f"<< /Type /XObject /Subtype /Form /BBox [-{extent} -{extent} {extent} {extent}] /Resources << >> >>",
            )
            self.pdf.update_stream(ref, path)
            self.pdf.xref_set_key(self.xobjects, name, f"{ref} 0 R")
            self.names[path] = f"/{name} Do".encode()
        return self.names[path]

    def share(self, overlay, count):
        stream, replaced = GLYPH_PATH.subn(self.draw, self.pdf.xref_stream(overlay))
        # Keep per-overlay graphics state, including custom label opacity.
        if replaced != count or self.pdf.xref_get_key(overlay, "Resources/XObject")[0] != "null":
            raise ValueError("Unsupported MuPDF glyph overlay")
        self.pdf.xref_set_key(overlay, "Resources/XObject", f"{self.xobjects} 0 R")
        self.pdf.update_stream(overlay, stream)


def outline_page(page, forms):
    # Only round-trip glyphs through SVG. Converting the whole page loses the
    # dash pattern in the grid. Keep the original shapes and link annotations.
    definitions, _, artwork = page.get_svg_image(text_as_path=True).partition("</defs>")
    glyphs = [line for line in artwork.splitlines() if line.startswith("<use data-text=")]
    count = sum(len(run["chars"]) for run in page.get_texttrace())
    if not count or len(glyphs) != count:
        raise ValueError(f"Cannot isolate all glyphs on page {page.number + 1}")
    contents, removed = TEXT_RUN.subn(b"", page.read_contents())
    if not removed or b"BT " in contents or len(page.get_contents()) != 1:
        raise ValueError(f"Unsupported Typst text operators on page {page.number + 1}")
    svg = definitions + "</defs>" + "".join(glyphs) + "</svg>"
    with pymupdf.open(stream=svg.encode(), filetype="svg") as image:
        paths = image.convert_to_pdf()
    with pymupdf.open(stream=paths, filetype="pdf") as overlay:
        page.parent.update_stream(page.get_contents()[0], contents)
        ref = page.show_pdf_page(page.rect, overlay, clip=page.rect, keep_proportion=False)
        forms.share(ref, count)
    if page.get_texttrace():
        raise ValueError(f"Selectable text remains on page {page.number + 1}")


def outline_pdf(source, destination):
    with pymupdf.open(source) as pdf:
        forms = GlyphForms(pdf)
        for page in pdf:
            outline_page(page, forms)
        pdf.save(destination, garbage=1, deflate=True)
        return len(pdf)
