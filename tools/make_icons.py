#!/usr/bin/env python3
"""TaskForge icon by A.R.J. Clean flat 2D, no white/off-white anywhere,
transparent outside the frame, glossy black only inside the frame,
safe-zone inset so launchers never crop the artwork."""
import pathlib
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
S = 4096  # supersample, downscale for clean edges
BLACK = (11, 11, 15, 255)
BLACK_HI = (38, 38, 52, 255)
GOLD = (245, 197, 66, 255)
GOLD_D = (212, 160, 23, 255)
RED = (224, 30, 43, 255)
RED_D = (143, 15, 26, 255)
BRONZE = (169, 113, 44, 255)


def draw_icon(size=S):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    u = size / 1024.0
    # Frame: inset 96/1024 (~9.4%) safe zone, glossy black inside only.
    inset = 96 * u
    d.rounded_rectangle([inset, inset, size - inset, size - inset],
                        radius=210 * u, fill=BLACK)
    # Gloss highlight: flat lighter-black sheen band inside frame.
    d.rounded_rectangle([inset, inset, size - inset, size * 0.52],
                        radius=210 * u, fill=BLACK_HI)
    d.rectangle([inset, size * 0.40, size - inset, size * 0.52], fill=BLACK_HI)
    # Gold frame stroke (inside safe zone).
    d.rounded_rectangle([inset + 10 * u, inset + 10 * u,
                         size - inset - 10 * u, size - inset - 10 * u],
                        radius=200 * u, outline=GOLD_D, width=int(14 * u))
    # Three kanban columns: gold, vivid red, bronze (distinct TaskForge mark).
    cols = [(250, GOLD, 300), (442, RED, 420), (634, BRONZE, 240)]
    top = 300 * u
    for x, color, h in cols:
        d.rounded_rectangle([x * u, top, (x + 140) * u, (300 + h) * u],
                            radius=42 * u, fill=color)
        # card lines inside column (black, flat)
        for i in range(2):
            ly = (360 + i * 90) * u
            if ly < (300 + h - 50) * u:
                d.rounded_rectangle([(x + 28) * u, ly, (x + 112) * u, ly + 26 * u],
                                    radius=13 * u, fill=BLACK)
    # Bold gold check sweeping across lower third (task done).
    pts = [(238 * u, 700 * u), (420 * u, 852 * u), (806 * u, 520 * u)]
    d.line(pts, fill=GOLD, width=int(96 * u), joint="curve")
    for px, py in pts:
        r = 48 * u
        d.ellipse([px - r, py - r, px + r, py + r], fill=GOLD)
    # Red urgent dot, top-right inside frame.
    cx, cy, r = 796 * u, 252 * u, 52 * u
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=RED)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=GOLD, width=int(12 * u))
    return img


def save(img, name, size):
    img.resize((size, size), Image.LANCZOS).save(ROOT / name)
    print(name, size)


def main():
    master = draw_icon()
    save(master, "icon-1024.png", 1024)
    save(master, "icon-512.png", 512)
    save(master, "icon-192.png", 192)
    save(master, "apple-touch-icon.png", 180)
    # Maskable: extra padding, artwork inside central 80% safe zone.
    mask = Image.new("RGBA", (S, S), BLACK)
    inner = master.resize((int(S * 0.8), int(S * 0.8)), Image.LANCZOS)
    mask.alpha_composite(inner, (int(S * 0.1), int(S * 0.1)))
    save(mask, "icon-maskable-512.png", 512)
    # Android launcher xxxhdpi 192.
    android = ROOT / "android/res/mipmap-xxxhdpi/ic_launcher.png"
    android.parent.mkdir(parents=True, exist_ok=True)
    master.resize((192, 192), Image.LANCZOS).save(android)
    print(android)
    # favicon.ico multi-size
    master.resize((256, 256), Image.LANCZOS).save(
        ROOT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    # SVG source (flat, same geometry, no white).
    (ROOT / "icon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">'
        '<rect x="96" y="96" width="832" height="832" rx="210" fill="#0b0b0f"/>'
        '<rect x="106" y="106" width="812" height="812" rx="200" fill="none" stroke="#d4a017" stroke-width="14"/>'
        '<rect x="250" y="300" width="140" height="300" rx="42" fill="#f5c542"/>'
        '<rect x="442" y="300" width="140" height="420" rx="42" fill="#e01e2b"/>'
        '<rect x="634" y="300" width="140" height="240" rx="42" fill="#a9712c"/>'
        '<polyline points="238,700 420,852 806,520" fill="none" stroke="#f5c542" '
        'stroke-width="96" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="796" cy="252" r="52" fill="#e01e2b" stroke="#f5c542" stroke-width="12"/>'
        '</svg>\n')
    print("icon.svg")


if __name__ == "__main__":
    main()
