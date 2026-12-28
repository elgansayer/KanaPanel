#!/usr/bin/env python3
"""Draws the free comics of the gallery: original stories about the girl and the cat of `make_sample.py`, in colour.

`gallery.mjs` calls this. It gives the words as JSON on standard input, {story: {language: [[line, ...], ...]}}
with the lines of the bubble in each panel, and reads where the bubbles are, in thousandths of the panel, from
standard output: {story: {language: [[top, left, bottom, right], ...]}}.

    python3 make_gallery.py OUT_DIR < words.json     # writes STORY-LANGUAGE_1.svg ... STORY-LANGUAGE_5.svg
"""
import json
import pathlib
import random
import sys

from PIL import ImageFont

import make_sample as ink
from make_sample import CARRY, H, INK, W, box, bubble, cat, coat, face, page

COAT, FLOOR, WALL = "#ffd54a", "#e9c79b", "#bfe3e6"
ink.FILL.update(
    sky="#a9c6dc", building="#eef2f4", windows=["#6f8ba3", "#6f8ba3", "#ffe27a"], ground="#d5dee4", rain="#2f6f9f",
    umbrella="#e4453a", coat=COAT, collar="#fff6d6", trousers="#4a6fa5", skin="#ffe3cd", box="#dba765", flaps="#b98246",
    wet_wall="#8fb0c4", dark_room="#34466b", outside="#7fa3bd", cushion="#e98a7d",
)

NOTO = "/usr/share/fonts/truetype/noto/"
CJK = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
# Font family, its file for measuring, and the distance between lines
FONTS = {
    "ko": ("Noto Sans CJK KR", CJK, 1.3), "zh-Hans": ("Noto Sans CJK SC", CJK, 1.3),
    "th": ("Noto Sans Thai", NOTO + "NotoSansThai-Bold.ttf", 1.5),
    "bn": ("Noto Sans Bengali", NOTO + "NotoSansBengali-Bold.ttf", 1.4),
    "hi": ("Noto Sans Devanagari", NOTO + "NotoSansDevanagari-Bold.ttf", 1.45),
    "ar": ("Noto Sans Arabic", NOTO + "NotoSansArabic-Bold.ttf", 1.5),
}
LATIN = ("Noto Sans", NOTO + "NotoSans-Bold.ttf", 1.25)
EDGE = 36  # Between the bubble and the frame


def tail(cx, cy, tip):
    """The tail from inside the bubble to the speaker. Without a `tip` the speaker is not in the picture."""
    if tip is None:
        return ""
    dx, dy = tip[0] - cx, tip[1] - cy
    length = (dx * dx + dy * dy) ** 0.5
    nx, ny = -dy / length * 34, dx / length * 34
    return (f'<path d="M{cx + nx:.0f} {cy + ny:.0f}L{tip[0]} {tip[1]}L{cx - nx:.0f} {cy - ny:.0f}Z" fill="#fff" '
            f'stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>')


def say(lines, language, tip):
    """A bubble at the top left. Returns its drawing and its box. Japanese is vertical, the others horizontal."""
    if language == "ja":
        size = 62
        rx = len(lines) * size * 1.3 / 2 * 1.4 + 38
        ry = max(map(len, lines)) * size * 1.06 / 2 * 1.2 + 34
        cx, cy = EDGE + rx, EDGE + ry
        return tail(cx, cy, tip) + bubble(cx, cy, rx, ry, lines, size), (cy - ry, cx - rx, cy + ry, cx + rx)

    family, file, leading = FONTS.get(language, LATIN)
    size = 64
    while True:
        font = ImageFont.truetype(file, size)
        wide = max(font.getlength(line) for line in lines)
        if wide <= 400 or size <= 50:
            break
        size -= 2
    w, h = wide + 84, len(lines) * size * leading + 64
    cx, cy = EDGE + w / 2, EDGE + h / 2
    out = tail(cx, cy, tip) + (f'<rect x="{EDGE}" y="{EDGE}" width="{w:.0f}" height="{h:.0f}" rx="{min(78, h / 2):.0f}" '
                               f'fill="#fff" stroke="{INK}" stroke-width="7"/>')
    way = ' direction="rtl" unicode-bidi="embed"' if language == "ar" else ""
    for i, line in enumerate(lines):
        y = cy + (i - (len(lines) - 1) / 2) * size * leading + size * 0.34
        out += (f'<text x="{cx:.0f}" y="{y:.0f}" font-family="{family}" font-weight="700" font-size="{size}" '
                f'text-anchor="middle" fill="{INK}"{way}>{line}</text>')
    return out, (EDGE, EDGE, EDGE + h, EDGE + w)


# Things in the rooms

def room(wall=WALL, floor=FLOOR, horizon=800):
    return (f'<rect width="{W}" height="{horizon}" fill="{wall}"/><rect y="{horizon}" width="{W}" height="{H-horizon}" fill="{floor}"/>'
            f'<rect y="{horizon-26}" width="{W}" height="26" fill="#fff" stroke="{INK}" stroke-width="6"/>')


def window(x, y):
    return (f'<g stroke="{INK}" stroke-width="8"><rect x="{x}" y="{y}" width="290" height="300" fill="#dff3ff"/>'
            f'<circle cx="{x+205}" cy="{y+82}" r="42" fill="#ffe27a" stroke-width="6"/>'
            f'<path d="M{x+145} {y}v300M{x} {y+150}h290" fill="none"/><rect x="{x-18}" y="{y+296}" width="326" height="22" fill="#fff" stroke-width="6"/></g>')


def fish(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
<path d="M70 0L128-42V42Z" fill="#5f9fc4"/><path d="M-120 0Q-40-74 80 0Q-40 74-120 0Z" fill="#8cc4e2"/>
<circle cx="-72" cy="-10" r="7" fill="{INK}" stroke="none"/><path d="M-42-30q18 30 0 60M0-28q12 28 0 56" fill="none" stroke-width="5"/></g>'''


def bones(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round" fill="none">
<path d="M-60 0H80M-30-24v48M0-28v56M30-24v48M80 0L116-30M80 0L116 30"/><path d="M-60-30Q-120-20-120 0T-60 30Z" fill="#fff"/><path d="M-96-6h2" stroke-width="12"/></g>'''


def bowl(x, y, s=1.0, inside=""):
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round">
<ellipse cx="0" cy="0" rx="170" ry="44" fill="#fff"/><ellipse cx="0" cy="4" rx="138" ry="30" fill="#d8dfe3" stroke-width="5"/>{inside}
<path d="M-170 0C-164 96-120 124-90 124H90C120 124 164 96 170 0C150 58-150 58-170 0Z" fill="#e4453a"/></g>'''


def hat(x, y, s=1.0):
    """A straw hat, the right way up. Origin is the middle of the brim."""
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round">
<ellipse cx="0" cy="0" rx="210" ry="52" fill="#f3cf6b"/><path d="M-118-6C-116-130-70-160 0-160S116-130 118-6C80 24-80 24-118-6Z" fill="#f3cf6b"/>
<path d="M-118-6C-118-30-117-44-114-58C-70-30 70-30 114-58C117-44 118-30 118-6C80 24-80 24-118-6Z" fill="#e4453a"/></g>'''


def nest(x, y, s, inside):
    """The hat upside down, with something in it."""
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round">
<ellipse cx="0" cy="0" rx="230" ry="58" fill="#c99a3a"/></g>{inside}<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round">
<path d="M-128 72C-122 156-84 190 0 190S122 156 128 72Z" fill="#f3cf6b"/><path d="M-128 72C-127 86-124 98-120 110C-70 140 70 140 120 110C124 98 127 86 128 72Z" fill="#e4453a"/>
<path d="M-230 0C-226 78 226 78 230 0C250 40 200 92 0 92S-250 40-230 0Z" fill="#f3cf6b"/></g>'''


def asleep(x, y, s=1.0):
    """The girl's face with closed eyes."""
    awake = face(x, y, s, "happy")
    awake = awake.replace("M-56 14q18-22 36 0M20 14q18-22 36 0", "M-56 8q18 20 36 0M20 8q18 20 36 0")
    return awake.replace('<path d="M-20 44q20 34 40 0Z" fill="#141414" stroke-width="5"/>', '<path d="M-10 54h20" fill="none" stroke-width="6"/>')


def stand(x):
    return (f'<g stroke="{INK}" stroke-linecap="round" fill="none"><path d="M{x} 260V900M{x-90} 912L{x} 850L{x+90} 912M{x-70} 250q0 60 70 70q70-10 70-70" stroke-width="34"/>'
            f'<path d="M{x} 260V900M{x-90} 912L{x} 850L{x+90} 912M{x-70} 250q0 60 70 70q70-10 70-70" stroke="#b98246" stroke-width="18"/></g>')


def rainy_day_cat():
    """The five pictures of the sample comic. The tails point where they do there."""
    sleeve = CARRY.replace('stroke="#fff"', f'stroke="{COAT}"')
    for art, words in ink.scenes():
        art = art.replace(CARRY, sleeve).replace('stroke="#fff" stroke-width="32"', f'stroke="{COAT}" stroke-width="32"')
        yield art, (words[6][2] if len(words) > 6 else None)


def hungry_cat():
    yield (room() + window(610, 90) + cat(610, 470, 1.45) + bowl(610, 936, 1.0), (450, 520))
    bed = (f'<g stroke="{INK}" stroke-width="8" stroke-linejoin="round"><rect x="905" y="330" width="60" height="620" rx="20" fill="#b98246"/>'
           '<rect x="120" y="700" width="800" height="250" fill="#fff"/><path d="M600 470Q760 420 900 480Q930 600 890 700Q740 740 590 700Q560 580 600 470Z" fill="#fff"/></g>')
    blanket = (f'<path d="M90 990V730Q110 660 240 660H640Q760 650 860 700V990Q470 1030 90 990Z" fill="#7bb274" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>'
               f'<path d="M96 800Q470 770 858 790M98 890Q470 860 858 880" fill="none" stroke="#fff" stroke-width="16"/>')
    yield (room("#f6d7c3") + bed + asleep(740, 590, 0.92) + blanket + cat(330, 430, 0.92), (320, 420))
    yield (room() + window(80, 420) + coat(650, 700, 1.1) + face(650, 570, 1.0, "happy")
           + cat(230, 830, 0.72) + bowl(650, 900, 0.95, fish(0, -26, 1.0)), (505, 560))
    yield (room("#f6d7c3") + cat(610, 440, 1.5, "happy") + bowl(610, 946, 1.05, bones(0, -8, 0.95)), (452, 500))
    yield (room() + window(660, 60) + coat(720, 720, 1.05) + face(720, 590, 1.0, "happy") + cat(300, 640, 1.0)
           + bowl(300, 990, 0.8), (300, 610))


def lost_hat():
    yield (room() + stand(870) + coat(560, 740, 1.1) + face(560, 600, 1.05, "up"), (425, 560))
    toys = (f'<g stroke="{INK}" stroke-width="8"><circle cx="410" cy="720" r="82" fill="#e4453a"/><path d="M334 700q76 40 152 0" fill="none" stroke="#fff" stroke-width="18"/>'
            f'<rect x="770" y="620" width="110" height="180" rx="14" fill="#7bb274"/></g>')
    yield (room("#f6d7c3") + toys + coat(600, 700, 1.05) + face(600, 580, 1.05, "calm") + box(600, 780, 1.5), (470, 540))
    yield (room() + window(80, 480) + coat(690, 720, 1.4) + face(690, 540, 1.3, "calm") + cat(350, 960, 1.15), (500, 520))
    yield (room("#f6d7c3") + nest(600, 780, 1.5, cat(600, 440, 1.35)), (455, 500))
    yield (room() + window(80, 470) + coat(720, 660, 1.1) + face(720, 520, 1.05, "happy")
           + nest(420, 930, 0.95, cat(420, 760, 0.8, "happy")), (570, 520))


STORIES = {"rainy-day-cat": rainy_day_cat, "hungry-cat": hungry_cat, "lost-hat": lost_hat}

if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    boxes = {}
    for story, words in json.load(sys.stdin).items():
        random.seed(7)
        art = list(STORIES[story]())
        for language, panels in words.items():
            found = boxes.setdefault(story, {}).setdefault(language, [])
            for number, ((picture, tip), lines) in enumerate(zip(art, panels, strict=True), 1):
                drawn, place = say(lines, language, tip)
                (out / f"{story}-{language}_{number}.svg").write_text(page(picture + drawn), encoding="utf-8")
                found.append([round(place[0] * 1000 / H), round(place[1] * 1000 / W), round(place[2] * 1000 / H), round(place[3] * 1000 / W)])
    json.dump(boxes, sys.stdout)
