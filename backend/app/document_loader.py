from io import BytesIO
from pathlib import Path

from docx import Document
from pypdf import PdfReader


MAX_CV_CHARS = 45000


def extract_cv_text(file_bytes: bytes, filename: str, content_type: str | None = None) -> str:
    suffix = Path(filename).suffix.lower()

    if suffix == ".pdf" or content_type == "application/pdf":
        text = _extract_pdf_text(file_bytes)
    elif suffix == ".docx":
        text = _extract_docx_text(file_bytes)
    else:
        text = _extract_plain_text(file_bytes)

    return text.strip()[:MAX_CV_CHARS]


def _extract_pdf_text(file_bytes: bytes) -> str:
    reader = PdfReader(BytesIO(file_bytes))
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def _extract_docx_text(file_bytes: bytes) -> str:
    document = Document(BytesIO(file_bytes))
    return "\n".join(paragraph.text for paragraph in document.paragraphs)


def _extract_plain_text(file_bytes: bytes) -> str:
    for encoding in ("utf-8", "utf-16", "latin-1"):
        try:
            return file_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return file_bytes.decode("utf-8", errors="ignore")
