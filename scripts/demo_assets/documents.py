# ruff: noqa: E501  (embedded XML/PDF/prose literals)
"""Tiny but valid TXT / Markdown / PDF / EPUB documents for demo digital copies."""

import io
import random
import zipfile
from xml.sax.saxutils import escape

_SENTENCES = [
    "The evening settled over the town as it always did, slowly and without ceremony.",
    "Nobody could say exactly when the quiet had begun, only that it was now complete.",
    "A single lamp burned in the upstairs window, and its light lay across the wet cobbles.",
    "She read the letter twice, folded it along its old creases, and put it back in the drawer.",
    "There are books that one finishes and books that finish one; this was plainly the second kind.",
    "The road wound down to the river, and the river, in its own time, wound down to the sea.",
    "He had learned long ago that the truth rarely arrives all at once, and never when invited.",
    "In the margins of the old atlas someone had pencilled a route that no map admitted to.",
    "They spoke of small things for a long while, which is how people speak of large ones.",
    "Morning came grey and exact, and with it the plain business of deciding what to do next.",
    "The clock in the hall struck eleven; the house, as if reminded, creaked and was still.",
    "Whatever else might be said of the place, it kept its promises, and it kept its secrets.",
]


def paragraphs(seed: int, count: int) -> list[str]:
    rng = random.Random(seed)
    return [" ".join(rng.sample(_SENTENCES, rng.randint(3, 5))) for _ in range(count)]


def make_txt(title: str, author: str) -> bytes:
    parts = [f"{title}\nby {author}\n"]
    for chapter in range(1, 4):
        parts.append(f"\nCHAPTER {chapter}\n")
        parts.extend(f"{paragraph}\n" for paragraph in paragraphs(chapter * 31, 6))
    return "\n".join(parts).encode("utf-8")


def make_markdown(title: str, author: str) -> bytes:
    lines = [f"# {title}", f"*{author}*", ""]
    for chapter in range(1, 4):
        lines.append(f"## Chapter {chapter}")
        lines.append("")
        for paragraph in paragraphs(chapter * 57, 5):
            lines.extend([paragraph, ""])
        lines.extend(["> A note in the margin.", ""])
    return "\n".join(lines).encode("utf-8")


def _pdf_page_stream(heading: str, body: list[str]) -> bytes:
    def esc(text: str) -> str:
        return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    ops = ["BT", "/F2 22 Tf", "72 760 Td", f"({esc(heading)}) Tj", "/F1 11 Tf", "0 -34 Td", "15 TL"]
    for paragraph in body:
        words, line = paragraph.split(), ""
        for word in words:
            if len(line) + len(word) > 78:
                ops.append(f"({esc(line)}) Tj T*")
                line = ""
            line = f"{line} {word}".strip()
        ops.append(f"({esc(line)}) Tj T*")
        ops.append("T*")
    ops.append("ET")
    return "\n".join(ops).encode("latin-1", "replace")


def make_pdf(title: str, author: str) -> bytes:
    """Three-page PDF with Helvetica text and a correct xref table."""
    pages = [(f"{title} - {author}", paragraphs(11, 3))] + [
        (f"Chapter {n}", paragraphs(n * 13, 4)) for n in (1, 2)
    ]
    objects: list[bytes] = [b"<< /Type /Catalog /Pages 2 0 R >>"]
    kids = " ".join(f"{5 + 2 * i} 0 R" for i in range(len(pages)))
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode())
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
    for index, (heading, body) in enumerate(pages):
        content_id = 6 + 2 * index
        page = (
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            f"/Contents {content_id} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>"
        )
        stream = _pdf_page_stream(heading, body)
        objects.append(page.encode())
        objects.append(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream")
    return _assemble_pdf(objects)


def _assemble_pdf(objects: list[bytes]) -> bytes:
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{number} 0 obj\n".encode() + body + b"\nendobj\n")
    xref_at = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        out.write(f"{offset:010d} 00000 n \n".encode())
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n".encode()
    )
    return out.getvalue()


_CONTAINER = (
    '<?xml version="1.0"?>\n<container version="1.0" '
    'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
    '<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
    "</rootfiles></container>"
)
_XHTML = (
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n'
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'
    "<head><title>{title}</title><style>body{{font-family:serif;line-height:1.5}}</style></head>"
    "<body>{body}</body></html>"
)


def _chapter_html(number: int, title: str) -> str:
    paras = "".join(f"<p>{escape(p)}</p>" for p in paragraphs(number * 71, 7))
    return _XHTML.format(title=escape(title), body=f"<h1>{escape(title)}</h1>{paras}")


def make_epub(title: str, author: str, identifier: str) -> bytes:
    """EPUB 3 (with an NCX for older readers) containing three chapters."""
    chapters = [(f"chapter{n}.xhtml", f"Chapter {n}") for n in (1, 2, 3)]
    manifest = "".join(
        f'<item id="c{i}" href="{href}" media-type="application/xhtml+xml"/>'
        for i, (href, _) in enumerate(chapters, 1)
    )
    spine = "".join(f'<itemref idref="c{i}"/>' for i in range(1, len(chapters) + 1))
    opf = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<dc:identifier id="id">{escape(identifier)}</dc:identifier>'
        f"<dc:title>{escape(title)}</dc:title><dc:creator>{escape(author)}</dc:creator>"
        "<dc:language>en</dc:language>"
        '<meta property="dcterms:modified">2024-01-01T00:00:00Z</meta></metadata>'
        '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
        f'<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>{manifest}</manifest>'
        f'<spine toc="ncx">{spine}</spine></package>'
    )
    nav_items = "".join(f'<li><a href="{href}">{label}</a></li>' for href, label in chapters)
    nav = _XHTML.format(
        title="Contents",
        body=f'<nav epub:type="toc"><h1>Contents</h1><ol>{nav_items}</ol></nav>',
    )
    points = "".join(
        f'<navPoint id="n{i}" playOrder="{i}"><navLabel><text>{label}</text></navLabel>'
        f'<content src="{href}"/></navPoint>'
        for i, (href, label) in enumerate(chapters, 1)
    )
    ncx = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">'
        f'<head><meta name="dtb:uid" content="{escape(identifier)}"/></head>'
        f"<docTitle><text>{escape(title)}</text></docTitle><navMap>{points}</navMap></ncx>"
    )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")  # first, stored
        archive.writestr("META-INF/container.xml", _CONTAINER)
        archive.writestr("OEBPS/content.opf", opf)
        archive.writestr("OEBPS/nav.xhtml", nav)
        archive.writestr("OEBPS/toc.ncx", ncx)
        for number, (href, label) in enumerate(chapters, 1):
            archive.writestr(f"OEBPS/{href}", _chapter_html(number, label))
    return buffer.getvalue()
