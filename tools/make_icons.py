"""Draw Branch's home-screen PNG icons (the vine branch from icons/icon.svg) with Pillow.

    python -I tools/make_icons.py

Writes:
  icons/icon-180.png            iPhone home screen: full-bleed square (iOS rounds the corners itself;
                                transparent corners would show up black)
  icons/icon-192.png, -512.png  standard icons, rounded corners like the SVG
  icons/icon-maskable-512.png   Android adaptive icon: full-bleed background, artwork shrunk into the
                                central "safe zone" so a circle or squircle mask never clips it
Keep the drawing below in step with icons/icon.svg if the design changes.
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SS = 4                      # supersampling factor for smooth edges
BG = "#1c1a17"
VINE = "#e0a458"
LEAF, LEAF_LIGHT = "#8fb36a", "#a9c985"
GRAPE = "#7a3e7a"


def cubic(p0, p1, p2, p3, steps=64):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1 - t
        pts.append((
            mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0],
            mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1],
        ))
    return pts


def draw(size, rounded, art_scale):
    """Draw the icon on a size×size canvas. Coordinates below are in the SVG's 512-unit space."""
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = big / 512

    def tx(p):  # SVG space -> canvas, shrinking the artwork about the centre by art_scale
        return ((256 + (p[0] - 256) * art_scale) * k, (256 + (p[1] - 256) * art_scale) * k)

    if rounded:
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=112 * k, fill=BG)
    else:
        d.rectangle([0, 0, big, big], fill=BG)

    # The vine: a thick curved stroke with round ends.
    line = [tx(p) for p in cubic((150, 400), (220, 330), (250, 250), (360, 120))]
    w = 22 * k * art_scale
    d.line(line, fill=VINE, width=round(w), joint="curve")
    for end in (line[0], line[-1]):
        d.ellipse([end[0] - w / 2, end[1] - w / 2, end[0] + w / 2, end[1] + w / 2], fill=VINE)

    # Leaves: closed shapes made of two curves each.
    leaves = [
        (((232, 300), (200, 250), (150, 250), (128, 262)), ((128, 262), (150, 300), (200, 310), (232, 300)), LEAF),
        (((282, 220), (300, 170), (350, 150), (378, 156)), ((378, 156), (368, 200), (326, 226), (282, 220)), LEAF),
        (((310, 175), (280, 140), (240, 140), (222, 150)), ((222, 150), (242, 180), (282, 188), (310, 175)), LEAF_LIGHT),
    ]
    for a, b, colour in leaves:
        d.polygon([tx(p) for p in cubic(*a) + cubic(*b)], fill=colour)

    # Grapes.
    for cx, cy in ((196, 350), (222, 366), (206, 380)):
        x, y = tx((cx, cy))
        r = 16 * k * art_scale
        d.ellipse([x - r, y - r, x + r, y + r], fill=GRAPE)

    return img.resize((size, size), Image.LANCZOS)


def main():
    out = ROOT / "icons"
    targets = {
        "icon-180.png": (180, False, 1.0),
        "icon-192.png": (192, True, 1.0),
        "icon-512.png": (512, True, 1.0),
        "icon-maskable-512.png": (512, False, 0.72),   # artwork inside the central ~80% safe zone
    }
    for name, (size, rounded, scale) in targets.items():
        img = draw(size, rounded, scale)
        if not rounded:
            img = img.convert("RGB")       # full-bleed icons have no transparency
        img.save(out / name, optimize=True)
        print(f"wrote icons/{name} ({size}x{size})")


if __name__ == "__main__":
    main()
