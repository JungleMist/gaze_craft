"""Build the revised opening and retain the teammates' exact upstream PDF pages.

Requires tectonic on PATH and PyMuPDF (python -m pip install pymupdf).
Run from any directory: python docs/presentation/build.py
"""

from pathlib import Path
import subprocess
import tempfile

import fitz


ROOT = Path(__file__).resolve().parent
source = (ROOT / "main.tex").read_text(encoding="utf-8")
opening = source.split("% TEAMMATE PAGES BELOW:", 1)[0]
opening = opening.replace(r"\insertframenumber/\inserttotalframenumber", r"\insertframenumber/13")
opening = opening.replace(
    r"\nocite{papoutsaki2016webgazer,davalos2026webeyetrack,shneiderman2020human}", ""
)
opening += "\n\\end{document}\n"
with tempfile.TemporaryDirectory(prefix="gazecraft-opening-") as temporary:
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", suffix=".tex", prefix="opening-build-",
        dir=ROOT, delete=False,
    ) as stream:
        stream.write(opening)
        opening_path = Path(stream.name)
    try:
        subprocess.run(
            ["tectonic", "-X", "compile", "--outdir", temporary, str(opening_path)],
            cwd=ROOT, check=True,
        )
        rendered = Path(temporary) / opening_path.with_suffix(".pdf").name
        document = fitz.open(stream=rendered.read_bytes(), filetype="pdf")
    finally:
        opening_path.unlink(missing_ok=True)
path = ROOT / "main.pdf"
shared_state = None
for page in document:
    kind, value = document.xref_get_key(page.xref, "Resources")
    if kind == "xref":
        resource = int(value.split()[0])
        state_kind, state_value = document.xref_get_key(resource, "ExtGState")
        if state_kind == "xref":
            shared_state = state_value
            break

for page in document:
    kind, value = document.xref_get_key(page.xref, "Resources")
    if kind != "xref":
        continue
    resource = int(value.split()[0])
    state_kind, _ = document.xref_get_key(resource, "ExtGState")
    needs_state = any(
        b"/pgf@CA0.5" in document.xref_stream(xref)
        for xref in page.get_contents()
    )
    if needs_state and state_kind == "null":
        if shared_state is None:
            raise RuntimeError("Cannot repair missing cover opacity resources")
        document.xref_set_key(resource, "ExtGState", shared_state)

repaired = ROOT / "main.repaired.pdf"
frozen = fitz.open(ROOT / "assets" / "teammate-pages-569c44a.pdf")
if len(document) != 6 or len(frozen) != 9:
    raise RuntimeError("Expected six revised opening pages and nine teammate pages")
combined = fitz.open()
combined.insert_pdf(document, from_page=0, to_page=5)
combined.insert_pdf(frozen)
combined.set_metadata({
    "title": "GazeCraft presentation: merged opening and latest teammate pages",
    "author": "Junhang SU, Yuxuan OUYANG, Chenhui LIU",
    "subject": "Revised opening and related work; teammate pages preserved from 569c44a",
})
combined.save(repaired, garbage=4, deflate=True)
combined.close()
frozen.close()
document.close()
repaired.replace(path)
with fitz.open(path) as result:
    for page in result:
        fitz.TOOLS.mupdf_warnings(reset=True)
        page.get_pixmap()
        warnings = fitz.TOOLS.mupdf_warnings(reset=True)
        if "syntax error" in warnings or "cannot find" in warnings:
            raise RuntimeError(f"Page {page.number + 1}: {warnings}")
    print(f"Built {len(result)} pages: {path}")
