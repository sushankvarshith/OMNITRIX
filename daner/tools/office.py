"""
DANER Office & PDF Automation Tools - Windows-compatible
Supports Word (.docx), PowerPoint (.pptx), Excel (.xlsx), PDF reading/merging,
and DOCX-to-PDF conversion.
"""
import csv
import html
import logging
import os
from pathlib import Path
import zipfile
from typing import Any

from daner.tools.desktop import _is_authorized_path, resolve_user_path

logger = logging.getLogger("daner.tools.office")


def _check_path(file_path: str) -> dict | None:
    if not _is_authorized_path(file_path):
        return {"success": False, "error": f"Path not authorized: {file_path}"}
    return None


def office_create_word_doc(file_path: str, title: str, sections: list[dict[str, str]], **kwargs) -> dict:
    """Create a real .docx document, with a standard-library fallback."""
    err = _check_path(file_path)
    if err:
        return err
    out = resolve_user_path(file_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        from docx import Document
        doc = Document()
        doc.add_heading(title, level=0)
        for sec in sections:
            if sec.get("heading"):
                doc.add_heading(sec["heading"], level=1)
            if sec.get("body"):
                doc.add_paragraph(sec["body"])
        doc.save(str(out))
        return {"success": True, "path": str(out), "format": "docx"}
    except ImportError:
        # python-docx is optional in lightweight installations. Build the
        # minimal Office Open XML package directly so the requested .docx
        # path is still a genuine Word document.
        def paragraph(text: str, bold: bool = False) -> str:
            escaped = html.escape(str(text), quote=False)
            run_props = "<w:rPr><w:b/></w:rPr>" if bold else ""
            return f"<w:p><w:r>{run_props}<w:t xml:space=\"preserve\">{escaped}</w:t></w:r></w:p>"

        body = paragraph(title, True)
        for sec in sections:
            if sec.get("heading"):
                body += paragraph(sec["heading"], True)
            if sec.get("body"):
                for line in str(sec["body"]).splitlines() or [""]:
                    body += paragraph(line)
        document = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body>{body}<w:sectPr/></w:body></w:document>"
        )
        content_types = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '</Types>'
        )
        relationships = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            '</Relationships>'
        )
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as package:
            package.writestr("[Content_Types].xml", content_types)
            package.writestr("_rels/.rels", relationships)
            package.writestr("word/document.xml", document)
        return {"success": True, "path": str(out), "format": "docx", "fallback": "standard_library"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def office_create_presentation(file_path: str, title: str, slides: list[dict[str, Any]], **kwargs) -> dict:
    """Create a .pptx presentation (falls back to HTML slide deck if python-pptx is unavailable)."""
    err = _check_path(file_path)
    if err:
        return err
    out = resolve_user_path(file_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        from pptx import Presentation
        prs = Presentation()
        title_slide = prs.slides.add_slide(prs.slide_layouts[0])
        title_slide.shapes.title.text = title
        for s in slides:
            slide = prs.slides.add_slide(prs.slide_layouts[1])
            slide.shapes.title.text = s.get("title", "")
            tf = slide.placeholders[1].text_frame
            bullets = s.get("bullets", [])
            if bullets:
                tf.text = str(bullets[0])
                for b in bullets[1:]:
                    p = tf.add_paragraph()
                    p.text = str(b)
        prs.save(str(out))
        return {"success": True, "path": str(out), "format": "pptx", "slides": len(slides) + 1}
    except ImportError:
        html_path = out.with_suffix(".html")
        blocks = [f"<h1>{title}</h1>"]
        for s in slides:
            items = "".join(f"<li>{b}</li>" for b in s.get("bullets", []))
            blocks.append(f"<section><h2>{s.get('title', '')}</h2><ul>{items}</ul></section>")
        html_path.write_text("\n".join(blocks), encoding="utf-8")
        return {"success": True, "path": str(html_path), "format": "html_fallback"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def office_create_spreadsheet(file_path: str, rows: list[list[Any]], sheet_name: str = "Sheet1", **kwargs) -> dict:
    """Create an .xlsx spreadsheet (falls back to .csv if openpyxl is unavailable)."""
    err = _check_path(file_path)
    if err:
        return err
    out = resolve_user_path(file_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = sheet_name
        for row in rows:
            ws.append(row)
        wb.save(str(out))
        return {"success": True, "path": str(out), "format": "xlsx", "rows": len(rows)}
    except ImportError:
        csv_path = out.with_suffix(".csv")
        with csv_path.open("w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows(rows)
        return {"success": True, "path": str(csv_path), "format": "csv_fallback", "rows": len(rows)}
    except Exception as e:
        return {"success": False, "error": str(e)}


def office_read_pdf(file_path: str, max_pages: int = 20, **kwargs) -> dict:
    """Extract text from a PDF file using pypdf."""
    err = _check_path(file_path)
    if err:
        return {"text": "", **err}
    p = resolve_user_path(file_path)
    if not p.exists():
        return {"success": False, "text": "", "error": f"PDF not found: {file_path}"}
    try:
        from pypdf import PdfReader
        reader = PdfReader(str(p))
        pages = reader.pages[:max_pages]
        text = "\n\n".join((page.extract_text() or "") for page in pages)
        return {"success": True, "pages_read": len(pages), "total_pages": len(reader.pages), "text": text[:30000]}
    except ImportError:
        return {"success": False, "text": "", "error": "pypdf not installed. Run: pip install pypdf"}
    except Exception as e:
        return {"success": False, "text": "", "error": str(e)}


def office_merge_pdfs(input_paths: list[str], output_path: str, **kwargs) -> dict:
    """Merge multiple PDF files into one."""
    for p in [*input_paths, output_path]:
        err = _check_path(p)
        if err:
            return err
    try:
        from pypdf import PdfWriter
        writer = PdfWriter()
        for p in input_paths:
            writer.append(str(resolve_user_path(p)))
        out = resolve_user_path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open("wb") as f:
            writer.write(f)
        return {"success": True, "output_path": str(out), "merged_count": len(input_paths)}
    except ImportError:
        return {"success": False, "error": "pypdf not installed. Run: pip install pypdf"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def office_convert_docx_to_pdf(input_path: str, output_path: str | None = None, **kwargs) -> dict:
    """Convert a .docx file to PDF via docx2pdf."""
    err = _check_path(input_path)
    if err:
        return err
    if output_path:
        err2 = _check_path(output_path)
        if err2:
            return err2
    try:
        from docx2pdf import convert
        in_p = resolve_user_path(input_path)
        out = str(resolve_user_path(output_path)) if output_path else str(in_p.with_suffix(".pdf"))
        convert(str(in_p), out)
        return {"success": True, "output_path": out}
    except ImportError:
        return {"success": False, "error": "docx2pdf not installed. Run: pip install docx2pdf"}
    except Exception as e:
        return {"success": False, "error": str(e)}


def office_print_document(file_path: str, confirmed: bool = False, **kwargs) -> dict:
    """Send a document to the default Windows printer (requires confirmation)."""
    if not confirmed:
        return {"success": False, "error": "Printing requires confirmed=true after user approval."}
    err = _check_path(file_path)
    if err:
        return err
    p = resolve_user_path(file_path)
    if not p.exists():
        return {"success": False, "error": f"File not found: {file_path}"}
    try:
        os.startfile(str(p), "print")
        return {"success": True, "path": str(p)}
    except Exception as e:
        return {"success": False, "error": str(e)}


OFFICE_TOOLS = {
    "office.create_word_doc": office_create_word_doc,
    "office.create_presentation": office_create_presentation,
    "office.create_spreadsheet": office_create_spreadsheet,
    "office.read_pdf": office_read_pdf,
    "office.merge_pdfs": office_merge_pdfs,
    "office.convert_docx_to_pdf": office_convert_docx_to_pdf,
    "office.print_document": office_print_document,
}
