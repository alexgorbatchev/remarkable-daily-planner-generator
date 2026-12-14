"""Convert text in fresh Typst planner templates to vector artwork."""

import re

import pymupdf


# Typst emits one line of text operators followed by ET. Reject other layouts
# instead of editing ambiguous PDF content or rasterizing the writing grid.
TEXT_RUN = re.compile(rb"^BT 0 Tr/[^\n]+T[Jj]\nET$", re.MULTILINE)


def outline_page(page):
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
        page.show_pdf_page(page.rect, overlay, clip=page.rect, keep_proportion=False)
    if page.get_texttrace():
        raise ValueError(f"Selectable text remains on page {page.number + 1}")


def outline_pdf(source, destination):
    with pymupdf.open(source) as pdf:
        for page in pdf:
            outline_page(page)
        pdf.save(destination, garbage=1, deflate=True)
        return len(pdf)
