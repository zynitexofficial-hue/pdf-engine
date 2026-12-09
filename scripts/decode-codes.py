"""Decode every QR code/barcode on each page of a PDF (scannability check).
Needs: pip install pypdfium2 zxing-cpp.   Usage: python scripts/decode-codes.py file.pdf [more.pdf]"""
import sys
import pypdfium2 as pdfium
import zxingcpp

for path in sys.argv[1:]:
    pdf = pdfium.PdfDocument(path)
    for n in range(len(pdf)):
        res = zxingcpp.read_barcodes(pdf[n].render(scale=4).to_pil().convert("L"))
        for r in res:
            print(f"{path} p{n + 1}  {str(r.format):14} {r.text}")
