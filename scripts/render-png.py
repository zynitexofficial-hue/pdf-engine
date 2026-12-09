"""Rasterize a PDF to PNGs for visual checks: python scripts/render-png.py in.pdf outdir [scale]"""
import sys, os, pypdfium2 as pdfium
pdf = pdfium.PdfDocument(sys.argv[1]); out = sys.argv[2]; scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.5
os.makedirs(out, exist_ok=True)
for i in range(len(pdf)):
    pdf[i].render(scale=scale).to_pil().save(os.path.join(out, f"page-{i+1}.png"))
print(len(pdf), "pages")
