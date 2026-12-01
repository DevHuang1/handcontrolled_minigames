from io import BytesIO
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.lib.colors import HexColor
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tmp" / "pdfs" / "sentio_prolog_workbook_mm_raw.pdf"
TARGET = ROOT / "output" / "pdf" / "SENTIO_Chess_Prolog_Latwet_Laykyintkhan_MM.pdf"


def overlay(width: float, height: float, page_number: int) -> PdfReader:
    stream = BytesIO()
    c = canvas.Canvas(stream, pagesize=(width, height))
    c.setStrokeColor(HexColor("#CBD5E1"))
    c.setLineWidth(0.45)
    c.line(48, 28, width - 48, 28)
    c.setFillColor(HexColor("#64748B"))
    c.setFont("Helvetica", 7.5)
    c.drawString(48, 16, "SENTIO  |  CHESS PROLOG WORKBOOK")
    c.drawRightString(width - 48, 16, f"{page_number:02d}")
    c.save()
    stream.seek(0)
    return PdfReader(stream)


def main() -> None:
    reader = PdfReader(SOURCE)
    writer = PdfWriter()
    for index, page in enumerate(reader.pages, start=1):
        if index > 1:
            mark = overlay(float(page.mediabox.width), float(page.mediabox.height), index - 1)
            page.merge_page(mark.pages[0])
        writer.add_page(page)

    writer.add_metadata(
        {
            "/Title": "SENTIO Chess Prolog လက်တွေ့လေ့ကျင့်ခန်းစာအုပ်",
            "/Author": "SENTIO Project",
            "/Subject": "မြန်မာဘာသာ Prolog လက်တွေ့လေ့ကျင့်ခန်း ၁၂ ခု",
            "/Keywords": "SENTIO, Chess, Prolog, Myanmar, လေ့ကျင့်ခန်း",
        }
    )
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    with TARGET.open("wb") as handle:
        writer.write(handle)
    print(TARGET)


if __name__ == "__main__":
    main()
