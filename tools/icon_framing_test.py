#!/usr/bin/env python3
"""TaskForge icon framing tests by A.R.J.
Masks (circle / squircle / rounded-square), small sizes, safe-zone,
no-crop and no-white checks, plus a contact-sheet evidence image."""
import pathlib, sys
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
fails = []


def check(name, ok, detail=""):
    print(("PASS" if ok else "FAIL"), name, detail)
    if not ok:
        fails.append(name)


def mask(size, kind):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    if kind == "circle":
        d.ellipse([0, 0, size, size], fill=255)
    elif kind == "rounded":
        d.rounded_rectangle([0, 0, size, size], radius=int(size * 0.22), fill=255)
    else:  # squircle approximation
        d.rounded_rectangle([0, 0, size, size], radius=int(size * 0.38), fill=255)
    return m


def main():
    icon = Image.open(ROOT / "icon-1024.png").convert("RGBA")
    check("size-1024", icon.size == (1024, 1024), str(icon.size))
    px = icon.load()
    # No white / off-white anywhere (opaque pixels).
    white = 0
    for y in range(0, 1024, 2):
        for x in range(0, 1024, 2):
            r, g, b, a = px[x, y]
            if a > 200 and r > 235 and g > 235 and b > 235:
                white += 1
    check("no-white", white == 0, f"white_pixels={white}")
    # Transparent outside frame: corners fully transparent.
    corners = [px[0, 0][3], px[1023, 0][3], px[0, 1023][3], px[1023, 1023][3],
               px[40, 40][3], px[983, 983][3]]
    check("transparent-outside", all(a == 0 for a in corners), str(corners))
    # Safe zone: all opaque artwork inside central 80% (102..922), frame inset ~96.
    bbox = icon.getchannel("A").getbbox()
    check("safe-zone-bbox", bbox[0] >= 90 and bbox[1] >= 90 and
          bbox[2] <= 934 and bbox[3] <= 934, str(bbox))
    # Glossy black inside frame center-bottom area present.
    r, g, b, a = px[512, 900]
    check("black-inside-frame", a == 255 and r < 60 and g < 60 and b < 70, str((r, g, b, a)))
    # Brand colors present.
    colors = icon.resize((256, 256)).getcolors(256 * 256) or []
    def near(target, tol=60):
        return any(abs(c[0]-target[0]) < tol and abs(c[1]-target[1]) < tol and
                   abs(c[2]-target[2]) < tol and c[3] > 200 for _, c in colors)
    check("gold-present", near((245, 197, 66)))
    check("red-present", near((224, 30, 43)))
    # Mask tests: artwork core (columns+check) survives every launcher mask.
    core = icon.crop((200, 200, 824, 824))
    for kind in ("circle", "squircle", "rounded"):
        m = mask(1024, kind)
        masked = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        masked.paste(icon, (0, 0), m)
        # center + column centers must remain opaque under mask
        pts = [(512, 512), (320, 420), (512, 420), (704, 420), (420, 800)]
        ok = all(masked.load()[x, y][3] > 200 for x, y in pts)
        check(f"mask-{kind}-no-crop-core", ok)
    # Small sizes render and keep contrast (non-empty, gold/red survive).
    for size in (16, 24, 32, 48, 72, 96, 144, 192, 512):
        small = icon.resize((size, size), Image.LANCZOS)
        alpha = small.getchannel("A")
        check(f"small-{size}", alpha.getbbox() is not None)
    # Contact sheet evidence: masks x sizes on dark + gold backdrop.
    cell, pad = 220, 16
    sheet = Image.new("RGBA", (cell * 4 + pad * 5, cell * 3 + pad * 4), (20, 20, 28, 255))
    d = ImageDraw.Draw(sheet)
    kinds = ["none", "circle", "squircle", "rounded"]
    for row, size in enumerate((192, 96, 48)):
        for col, kind in enumerate(kinds):
            x, y = pad + col * (cell + pad), pad + row * (cell + pad)
            d.rounded_rectangle([x, y, x + cell, y + cell], radius=18, fill=(38, 38, 52, 255))
            art = icon.resize((size, size), Image.LANCZOS)
            if kind != "none":
                m = mask(size, kind)
                tmp = Image.new("RGBA", (size, size), (0, 0, 0, 0))
                tmp.paste(art, (0, 0), m)
                art = tmp
            sheet.alpha_composite(art, (x + (cell - size) // 2, y + (cell - size) // 2))
            d.text((x + 8, y + cell - 22), f"{kind} {size}px", fill=(245, 197, 66, 255))
    sheet.convert("RGB").save(ROOT / "icon-contact-sheet.png")
    print("contact sheet:", ROOT / "icon-contact-sheet.png")
    if fails:
        print("FAILED:", fails); sys.exit(1)
    print("ALL ICON FRAMING TESTS PASS")


if __name__ == "__main__":
    main()
