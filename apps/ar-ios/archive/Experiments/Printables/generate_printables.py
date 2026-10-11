"""Deterministically recreate the experimental recognition art and A4 sheets.

The 20 x 28 cm poster is inset on A4. Section A-D files are pixel-exact
quadrant crops of Poster A and must be printed only as part of the full poster.
"""

from pathlib import Path
import math
import random
import shutil
import argparse

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "Assets"
ASSETS.mkdir(exist_ok=True)
W, H = 2000, 2800  # Ten pixels/mm at intended print scale.
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def portable_font(size, mono=False):
    candidates = ([MONO, "C:/Windows/Fonts/consola.ttf", "/System/Library/Fonts/Menlo.ttc", "DejaVuSansMono.ttf"] if mono else [FONT, "C:/Windows/Fonts/arialbd.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "DejaVuSans-Bold.ttf"])
    for font in candidates:
        try:
            return ImageFont.truetype(font, size)
        except OSError:
            pass
    return ImageFont.load_default()


def star(draw, x, y, radius, color):
    points = []
    for index in range(10):
        theta = -math.pi / 2 + index * math.pi / 5
        r = radius if index % 2 == 0 else radius * .4
        points.append((x + r * math.cos(theta), y + r * math.sin(theta)))
    draw.polygon(points, fill=color)


def poster(which):
    rng = random.Random(1049 if which == "A" else 8931)
    im = Image.new("RGB", (W, H), "#fcfaf0")
    d = ImageDraw.Draw(im)
    d.rectangle((22, 22, W - 23, H - 23), outline="#15263a", width=15)
    d.line((W // 2, 28, W // 2, H - 28), fill="#8b6f45", width=8)
    d.line((28, H // 2, W - 28, H // 2), fill="#8b6f45", width=8)
    # Four fields carry different lines, edge corners, asymmetry and microtexture.
    for idx, code in enumerate("ABCD"):
        gx, gy = idx % 2, idx // 2
        ox, oy = gx * W // 2, gy * H // 2
        box = (ox + 45, oy + 46, ox + 955, oy + 1354)
        palette = ("#174f70", "#762a4d", "#337151", "#9b5d2c")
        color = palette[idx]
        d.rounded_rectangle(box, radius=34, outline=color, width=12)
        d.text((ox + 75, oy + 76), f"TEST_SECTION_{code}" if which == "A" else f"TEST_B_FIELD_{code}",
               font=portable_font(36), fill="#111827")
        d.text((ox + 77, oy + 126), f"POC ONLY | POSTER {which} | {idx + 1:02d}",
               font=portable_font(25, mono=True), fill=color)
        anchors = []
        for j in range(35):
            x, y = ox + rng.randint(100, 900), oy + rng.randint(230, 1290)
            anchors.append((x, y))
            if j and j % 4 != 0:
                px, py = anchors[j - 1]
                d.line((px, py, x, y), fill=color, width=4 + (j % 3))
            star(d, x, y, 11 + (j % 5) * 5, "#152c3d")
            d.ellipse((x - 5, y - 5, x + 5, y + 5), fill="#f4d678")
        for j in range(165):
            x, y = ox + rng.randint(70, 930), oy + rng.randint(200, 1330)
            d.ellipse((x, y, x + (j % 3) + 2, y + (j % 3) + 2), fill="#40545b")
        d.text((ox + 90, oy + 1170), f"{which}-{code} / {27 + idx * 17:03d}",
               font=portable_font(47), fill=color)
        d.polygon([(ox + 840, oy + 1140), (ox + 925, oy + 1210),
                   (ox + 850, oy + 1280)], fill=color)
    im.save(ASSETS / f"test_poster_{which.lower()}.png", optimize=True)
    if which == "A":
        for idx, code in enumerate("abcd"):
            gx, gy = idx % 2, idx // 2
            im.crop((gx * 1000, gy * 1400, (gx + 1) * 1000,
                     (gy + 1) * 1400)).save(ASSETS / f"test_section_{code}.png", optimize=True)
    return im


def sheet(image_path, pdf_path):
    page = canvas.Canvas(str(pdf_path), pagesize=A4)
    page.drawImage(str(image_path), 5 * mm, 8.5 * mm, width=200 * mm,
                   height=280 * mm, mask="auto")
    page.showPage()
    page.save()


def marker_sheets():
    originals = HERE.parents[2] / "MachikaneAR.swiftpm" / "Sources" / "Resources"
    for name in ("floor_a1", "filter_blue"):
        shutil.copyfile(originals / f"{name}.png", ASSETS / f"{name}.png")
    # The existing red file has a .png extension but JPEG bytes. Keep the
    # original untouched; normalize only this standalone print asset.
    Image.open(originals / "filter_red.png").save(ASSETS / "filter_red.png")
    doc = canvas.Canvas(str(HERE / "FLOOR_A1_FILTERS_A4_100percent.pdf"), pagesize=A4)
    doc.drawImage(str(ASSETS / "floor_a1.png"), 5 * mm, 66 * mm,
                  width=200 * mm, height=200 * mm)
    doc.setFont("Helvetica-Bold", 10)
    doc.drawString(5 * mm, 48 * mm, "FLOOR_A1 | POC TEST | 200 x 200 mm")
    doc.drawString(5 * mm, 41 * mm, "Print at actual size / 100% - measure the black image area.")
    doc.showPage()
    for index, name in enumerate(("filter_blue", "filter_red")):
        doc.drawImage(str(ASSETS / f"{name}.png"), (5 + index * 100) * mm,
                      149 * mm, width=100 * mm, height=100 * mm)
        doc.setFont("Helvetica-Bold", 9)
        doc.drawString((5 + index * 100) * mm, 137 * mm,
                       f"{name.upper()} | 100 x 100 mm")
    doc.setFont("Helvetica", 10)
    doc.drawString(5 * mm, 120 * mm, "POC TEST - Cut along image boundaries after printing at 100%.")
    doc.showPage()
    doc.save()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--include-posters", action="store_true", help="Also recreate historical poster fixtures")
    args = parser.parse_args()
    marker_sheets()
    for key in ("AB" if args.include_posters else ""):
        poster(key)
        sheet(ASSETS / f"test_poster_{key.lower()}.png",
              HERE / f"TEST_POSTER_{key}_A4_100percent.pdf")
