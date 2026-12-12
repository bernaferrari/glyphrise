from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np
import math
import sys
import subprocess
from functools import lru_cache
from fontTools.ttLib import TTFont
from pathlib import Path

C = Path("promo/.cache")
W, H = 1920, 1080
white = "#faf9ff"
ink = "#111226"
pink = "#ff92b9"
blue = "#8bbaff"
for name in ["geist", "geist-mono"]:
    f = TTFont(f"node_modules/next/dist/next-devtools/server/font/{name}-latin.woff2")
    f.flavor = None
    f.save(C / (name + ".ttf"))


@lru_cache(None)
def font(size, weight, mono):
    f = ImageFont.truetype(C / ("geist-mono.ttf" if mono else "geist.ttf"), size)
    f.set_variation_by_axes([weight])
    return f


def label(im, word, x, y, size, col=white, weight=630, center=False, mono=False):
    f = font(size, weight, mono)
    gap = -size * (0 if mono else 0.047 if size > 85 else 0.023)
    w = f.getlength(word) + (len(word) - 1) * gap
    if center:
        x -= w / 2
    d = ImageDraw.Draw(im)
    for k, ch in enumerate(word):
        d.text(
            (round(x + f.getlength(word[:k]) + k * gap), round(y)),
            ch,
            col,
            font=f,
            anchor="ls",
        )
    return w


def ease(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def out(x):
    return 1 - (1 - min(1, max(0, x))) ** 4


def mix(a, b, t):
    return a + (b - a) * t


def field(bg, lights):
    y, x = np.mgrid[0:270, 0:480]
    arr = np.zeros((270, 480, 3)) + bg
    for cx, cy, r, c in lights:
        arr += np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / r**2)[:, :, None] * c
    return Image.fromarray(arr.clip(0, 255).astype("uint8")).resize((W, H), 3)


dark = field([9, 9, 18], [(355, 120, 135, [32, 20, 53]), (430, 235, 102, [18, 20, 41])])
end = field(
    [7, 8, 18], [(240, 350, 160, [41, 46, 112]), (155, -100, 155, [17, 18, 48])]
)
ice = field([239, 240, 255], [(370, 130, 180, [12, -21, 0]), (0, 0, 160, [-28, 0, 0])])
logo = Image.open("public/glyphrise-icon.png").convert("RGBA")


def put(im, a, x, y, s=1):
    w, h = a.size
    if s != 1:
        a = a.resize((round(w * s), round(h * s)), Image.Resampling.LANCZOS)
    im.paste(
        a,
        (round(x - a.width / 2), round(y - a.height / 2)),
        a if a.mode == "RGBA" else None,
    )


def brand(im, col):
    put(im, logo, 111, 96, 76 / logo.width)
    label(im, "Glyphrise", 161, 111, 43, col, 650)


@lru_cache(12)
def art(id, i):
    return Image.open(C / f"{id}{i}.png").convert("RGBA").crop((220, 220, 1180, 1180))


def shadow(im, x, y, width, col):
    a = Image.new("RGBA", (900, 240))
    ImageDraw.Draw(a).ellipse((450 - width / 2, 94, 450 + width / 2, 146), col)
    put(im, a.filter(ImageFilter.GaussianBlur(34)), x, y)


def title(im, lines, t, col, accent):
    for j, word in enumerate(lines):
        p = out((t - 0.07 * j) / 0.46)
        if p == 0:
            continue
        layer = Image.new("RGBA", (970, 204))
        label(
            layer,
            word,
            4,
            158 + round(168 * (1 - p)),
            166,
            col if j == 0 else accent,
            650,
        )
        im.paste(layer, (120, 312 + 169 * j), layer)


def frame(i):
    t = i / 30
    if i < 180:
        p = ease((t - 1.76) / 0.43)
        im = (
            Image.blend(ice, dark, p) if 0 < p < 1 else (ice if p == 0 else dark).copy()
        )
        col = ink if p < 0.5 else white
        brand(im, col)
        a = art("heart", max(0, i - 60))
        x = 1390
        y = 540 + 15 * math.sin(t * 3.14)
        if t < 2:
            title(im, ["Start with", "an SVG."], t + 0.08, col, "#5552e3")
            flat = Image.new("RGBA", a.size, ink)
            flat.putalpha(a.getchannel("A"))
            a = Image.blend(flat, a, ease((t - 1.5) / 0.47))
            size = 450 + 135 * out(t / 0.68) + 20 * t
            z = size / 586
            put(im, a, x, y, z)
            if t < 1.78:
                d = ImageDraw.Draw(im)
                r = size / 2 + 26
                h = size * 0.46 + 26
                for u, v in [
                    (x - r, y - h),
                    (x + r, y - h),
                    (x + r, y + h),
                    (x - r, y + h),
                ]:
                    d.rectangle(
                        (u - 8, v - 8, u + 8, v + 8),
                        fill=white,
                        outline="#5451f1",
                        width=3,
                    )
                d.rectangle((x - r, y - h, x + r, y + h), outline="#5451f1", width=2)
                label(im, "heart.svg", x, y + h + 68, 31, "#5552e3", 500, True, True)
        else:
            title(
                im,
                ["Make it", "3D."] if t < 4 else ["Pick a", "finish."],
                t % 2,
                white,
                pink,
            )
            shadow(im, x, 913, 530, (0, 0, 0, 215))
            put(im, a, x, y + 27, 1.06 + 0.055 * math.sin((t - 2) * 1.6))
            d = ImageDraw.Draw(im)
            if t < 4:
                amt = (1 - math.cos(math.pi * min(1, (t - 2) / 1.2))) / 2
                label(im, "Depth", 130, 761, 38, white, 480)
                label(
                    im, f"{0.1 + 13 * amt:05.2f}", 586, 761, 34, pink, 500, False, True
                )
                d.rounded_rectangle((132, 801, 690, 811), 5, "#484254")
                v = 139 + 535 * amt
                d.rounded_rectangle((132, 801, v, 811), 5, pink)
                d.ellipse((v - 16, 790, v + 16, 822), white)
            else:
                k = (i - 120) // 15
                for n, c in enumerate(["#ff719f", "#b5a1ff", "#ffb0cb", "#f5dff6"]):
                    u = 164 + n * 92
                    if k == n:
                        d.ellipse((u - 38, 734, u + 38, 810), outline=white, width=3)
                    d.ellipse((u - 29, 743, u + 29, 801), c)
                label(
                    im, ["Gloss", "Holo", "Gel", "Pearl"][k], 507, 786, 42, white, 510
                )
    elif i < 300:
        u = t - 6
        im = end.copy()
        a = Image.open(C / f"ui{i - 180}.jpg")
        scale = 0.662 + 0.031 * u + 0.48 * ease((u - 1.9) / 2.1)
        x = 960 + (scale - 0.72) * 570
        y = (
            656
            + (scale - 0.72) * 160
            - 147 * ease((u - 1.86) / 1.4)
            + 400 * (1 - out(u / 0.55))
        )
        a = a.resize((round(2160 * scale), round(1350 * scale)), 3)
        mask = Image.new("L", a.size)
        ImageDraw.Draw(mask).rounded_rectangle(
            (0, 0, a.width - 1, a.height - 1), 30, 255
        )
        im.paste(a, (round(x - a.width / 2), round(y - a.height / 2)), mask)
        if u < 1.91:
            label(
                im,
                "Time it with keyframes.",
                960,
                109 - 150 * ease((u - 1.34) / 0.52),
                73,
                white,
                590,
                True,
            )
    elif i < 420:
        u = t - 10
        im = frame(299) if u < 0.8 else end.copy()
        for j, (id, word, bg, c) in enumerate(
            [
                ("pulse", "Pulse", "#ffd9e6", "#9a174d"),
                ("bell", "Ring", "#fff0c7", "#925007"),
                ("wifi", "Wipe", "#d5e5ff", "#234dbb"),
            ]
        ):
            a = Image.new("RGB", (640, H), bg)
            p = out((u - 0.12 * j) / 0.55)
            yy = 510 + 15 * math.sin(u * 3 + j)
            shadow(a, 320, 779, 340, (23, 11, 60, 85))
            put(a, art(id, i - 300), 320, yy + 300 * (1 - p), 0.69 if j != 2 else 0.66)
            label(a, word, 320, 915, 81, c, 620, True)
            im.paste(a, (640 * j, round(1080 * (1 - p))))
    elif i < 510:
        u = t - 14
        im = dark.copy()
        brand(im, white)
        title(im, ["Export", "your icon."], u, white, blue)
        shadow(im, 1410, 952, 480, (0, 0, 0, 186))
        put(
            im,
            art("calendar", round(119 * u / 3)),
            1410,
            550,
            1.01 + 0.10 * out(u / 0.65),
        )
        for j, word in enumerate(["PNG", "MP4", "WebM", "GLB"]):
            p = out((u - 0.26 - j * 0.15) / 0.37)
            if p > 0:
                label(
                    im,
                    word,
                    [130, 292, 455, 650][j],
                    790 + 60 * (1 - p),
                    48,
                    white,
                    480,
                    False,
                    True,
                )
    else:
        u = t - 17
        im = end.copy()
        p = out(u / 0.62)
        put(im, logo, 960, 302 + 50 * (1 - p), (235 + 66 * p) / logo.width)
        label(im, "Glyphrise", 960, 650 + 70 * (1 - p), 202, white, 660, True)
        if u > 0.2:
            label(
                im,
                "Turn SVGs into 3D motion.",
                960,
                756 + 45 * (1 - out((u - 0.2) / 0.45)),
                60,
                "#d9defd",
                450,
                True,
            )
        if u > 0.47:
            label(
                im,
                "glyphrise.vercel.app",
                960,
                909 + 40 * (1 - out((u - 0.47) / 0.45)),
                49,
                blue,
                530,
                True,
                True,
            )
    return im


if "--preview" in sys.argv:
    sheet = Image.new("RGB", (1440, 1350))
    for n, i in enumerate(
        [33, 87, 129, 148, 170, 203, 232, 259, 289, 320, 367, 405, 454, 491, 565]
    ):
        sheet.paste(frame(i).resize((480, 270), 3), (480 * (n % 3), 270 * (n // 3)))
    sheet.save(C / "proof.jpg", quality=94)
else:
    proc = subprocess.Popen(
        "ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 1920x1080 -r 30 -i - -i promo/.cache/score.wav -c:v libx264 -preset fast -crf 15 -vf scale=out_color_matrix=bt709,format=yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -af volume=-3dB -c:a aac -b:a 256k -movflags +faststart promo/Glyphrise.mp4".split(),
        stdin=subprocess.PIPE,
    )
    for i in range(600):
        im = frame(i)
        if i == 93:
            im.save("promo/Glyphrise-cover.jpg", quality=96)
        proc.stdin.write(im.tobytes())
    proc.stdin.close()
    sys.exit(proc.wait())
