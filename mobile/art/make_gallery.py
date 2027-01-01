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


def girl(x, y, s=1.0, mood="happy", gesture=""):
    arm = ""
    if gesture:
        hand = {"wave": (-185, -65), "me": (-24, 88), "reach": (-208, 144), "point": (-208, 45)}[gesture]
        arm = (f'<path d="M-72 48Q-144 168 {hand[0]} {hand[1]}" fill="none" stroke-width="37"/>'
               f'<path d="M-72 48Q-144 168 {hand[0]} {hand[1]}" fill="none" stroke="{COAT}" stroke-width="24"/>'
               f'<circle cx="{hand[0]}" cy="{hand[1]}" r="22" fill="{ink.FILL["skin"]}"/>')
    return coat(x, y + 128*s, s, arm) + face(x, y, s, mood)


def ball(x, y, color="#e4453a", s=1.0):
    return (f'<g transform="translate({x} {y}) scale({s})"><circle r="72" fill="{color}" stroke="{INK}" stroke-width="8"/>'
            '<path d="M-63-30Q0 28 63-30" fill="none" stroke="#fff" stroke-width="14"/></g>')


def table(x=605, y=670, width=490):
    return (f'<g stroke="{INK}" stroke-width="8" fill="#b98246"><path d="M{x} {y}v310h36V{y}M{x+width-36} {y}v310h36V{y}"/>'
            f'<rect x="{x-20}" y="{y}" width="{width+40}" height="44" rx="12" fill="#dba765"/></g>')


def cubby(x, y, size, inside):
    return (f'<ellipse cx="{x}" cy="{y}" rx="{178*size}" ry="{47*size}" fill="#b98246" stroke="{INK}" stroke-width="8"/>'
            + inside + box(x, y, size))


def hello_cat():
    home = room() + window(650, 85)
    yield home + cat(370, 710) + girl(735, 580, gesture="wave"), (608, 555)
    yield home + cat(305, 755, .8) + girl(685, 510, 1.18, gesture="me"), (540, 525)
    yield room("#f6d7c3") + cat(325, 710) + girl(686, 677, .84, "calm", "reach"), (565, 666)
    yield home + cat(610, 512, 1.6) + '<path d="M714 955q140 55 128-66q-6-45-42-32" stroke="#141414" stroke-width="21" fill="none" stroke-linecap="round"/>', (454, 559)
    yield home + girl(704, 600, gesture="reach") + cat(415, 693, 1.02) + f'<ellipse cx="484" cy="868" rx="22" ry="34" fill="#fff" stroke="{INK}" stroke-width="7"/>', (585, 602)


def three_fish():
    fish_layout = [[(0, -23, .86)], [(-68, -22, .49), (62, -26, .49)],
                   [(-94, -18, .35), (0, -34, .35), (94, -18, .35)]]
    home = room() + window(658, 75)
    for count, x, scale in [(1, 665, 1.0), (2, 570, 1.1), (3, 490, 1.2)]:
        food = ''.join(fish(*p) for p in fish_layout[count - 1])
        yield home + girl(785, 530, .92, gesture="reach") + cat(340, 633, scale) + bowl(x, 935, 1.13, food), (674, 530)
    yield home + girl(760, 530, mood="up") + cat(430, 595, 1.16) + bowl(573, 943, 1.17, fish(0, -20, .82)), (641, 542)
    yield room("#f6d7c3") + cat(621, 480, 1.4, "happy") + bowl(570, 934, 1.5, bones(-60, 0, .47) + bones(8, -25, .52) + bones(70, 0, .47)), (474, 535)


def red_blue():
    home = room("#f6d7c3") + window(655, 95)
    blue = "#4a86c4"
    yield home + girl(762, 555, gesture="point") + cat(354, 652, 1.04) + ball(588, 923), (640, 563)
    yield home + girl(757, 565, gesture="reach") + cat(305, 676) + ball(490, 925) + ball(672, 890, blue), (634, 565)
    yield home + girl(761, 573, mood="up", gesture="reach") + cat(430, 648) + ball(335, 934) + ball(579, 929, blue), (637, 570)
    yield room() + cat(572, 527, 1.42) + ball(486, 903, s=1.22) + ball(806, 961, blue, .87), (427, 582)
    yield room() + cat(617, 570, 1.2, "happy") + ball(532, 901) + ball(686, 892, blue), (490, 610)


def cat_in_box():
    home = room() + table(600, 645, 315)
    yield home + box(370, 900, .75) + girl(720, 568, .94, "up"), (609, 571)
    yield room() + girl(799, 540, .93, "calm", "point") + table(413, 664, 430), (682, 548)
    yield room() + table(549, 595, 374) + girl(447, 654, .87, "up", "reach"), (340, 655)
    yield home + cubby(550, 889, 1, cat(550, 869, .96)), (454, 850)
    yield home + girl(748, 550, 1.0) + cubby(479, 884, 1, cat(479, 693, 1.24, "happy")), (622, 550)


def water_please():
    home = room() + window(660, 70)
    water = '<ellipse rx="131" ry="27" fill="#8cc4e2" stroke-width="4"/>'
    jug = (f'<g stroke="{INK}" stroke-width="8" transform="translate(586 788) rotate(-28)">'
           '<path d="M15-65q90-35 68 44q-8 24-52 24" fill="none"/><path d="M-72-90h111L26 59h-72Z" fill="#8cc4e2"/>'
           '<path d="M-78-91l23 20h94" fill="none"/></g><path d="M481 711q-51 51-36 198" fill="none" stroke="#5f9fc4" stroke-width="18"/>')
    yield home + cat(607, 514, 1.33) + bowl(583, 946), (467, 545)
    yield home + girl(789, 587, .91) + cat(449, 655) + bowl(496, 944, .93), (340, 696)
    yield home + girl(765, 553, 1.06, gesture="reach") + jug + bowl(440, 950, 1, water), (633, 565)
    yield room("#f6d7c3") + cat(615, 510, 1.4, "happy") + bowl(554, 937, 1.18, water), (473, 520)
    yield home + girl(732, 584) + cat(357, 695, .98, "happy") + bowl(524, 975, .71, water), (605, 595)


def clock(hour):
    from math import cos, pi, sin
    marks = ''.join(f'<circle cx="{800 + 105*sin(i*pi/6):.0f}" cy="{248 - 105*cos(i*pi/6):.0f}" r="7"/>' for i in range(12))
    return (f'<circle cx="800" cy="248" r="134" fill="#fff" stroke="{INK}" stroke-width="10"/><g fill="{INK}">{marks}</g>'
            f'<path d="M800 161v87" stroke="{INK}" stroke-width="9" stroke-linecap="round"/>'
            f'<path d="M800 248L{800 + 56*sin(hour*pi/6):.0f} {248 - 56*cos(hour*pi/6):.0f}" stroke="#e4453a" stroke-width="12" stroke-linecap="round"/>')


def cat_clock():
    morning = room() + clock(7)
    noon = room("#f6d7c3") + clock(12)
    yield morning + cat(638, 566, 1.4), (492, 604)
    yield morning + girl(720, 575, gesture="point") + bowl(417, 935, 1, fish(0, -20, .84)), (604, 589)
    yield morning + cat(564, 488, 1.45, "happy") + bowl(553, 925, 1.12, fish(0, -20, .84)), (410, 540)
    yield noon + girl(748, 556, 1.03, "up") + bowl(405, 943) + cat(315, 650, .88), (617, 575)
    yield noon + cat(614, 540, 1.38, "happy") + bowl(601, 945), (465, 572)


def door(x, y, open_door=False):
    return (f'<g stroke="{INK}" stroke-width="8"><rect x="{x}" y="{y}" width="218" height="492" fill="#dba765"/>'
            + (f'<path d="M{x} {y}l-63 58v435l63-1Z" fill="#b98246"/><path d="M{x} {y}h218v492h-218Z" fill="#ffe1b7"/>'
               if open_door else f'<circle cx="{x+175}" cy="{y+262}" r="12" fill="#fff"/>') + '</g>')


def arrow(x, y, tilt):
    return (f'<path transform="translate({x} {y}) rotate({tilt})" d="M-82-18h90v-42L89 0 8 60V18h-90Z" '
            f'fill="#62a473" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>')


def cat_goes_left():
    hall = room("#bfe3e6", "#e9c79b", 744) + door(350, 278) + door(700, 278, True)
    yield hall + cat(646, 745, .98), (542, 765)
    yield hall + arrow(621, 677, -90) + cat(467, 776, .83) + girl(840, 650, .88, gesture="wave"), (734, 659)
    yield hall + arrow(447, 668, 180) + cat(597, 753, .98) + girl(836, 645, .91, gesture="point"), (725, 655)
    yield hall + arrow(663, 675, 0) + girl(359, 643, .88) + cat(729, 758, .98), (251, 644)
    yield room("#f6d7c3") + table(692, 723, 205) + cat(551, 541, 1.36, "happy") + bowl(618, 921, 1.13, fish(0, -20)), (411, 578)


def fish_shop():
    backdrop = room("#d7e5be") + f'<path d="M0 0h1000v132q-62 80-125 0q-62 80-125 0q-62 80-125 0q-62 80-125 0q-62 80-125 0q-62 80-125 0q-62 80-125 0q-62 80-125 0Z" fill="#e4453a" stroke="{INK}" stroke-width="8"/>'
    counter = table(470, 782, 434)
    price = (f'<rect x="756" y="634" width="87" height="102" rx="12" fill="#fff" stroke="{INK}" stroke-width="8"/>'
             f'<path d="M778 658q46-16 40 10q-4 12-25 14q43-4 24 21q-10 12-38 4" fill="none" stroke="{INK}" stroke-width="8" stroke-linecap="round"/>')
    purse = f'<path d="M790 929q0-83 62-83q70 0 70 83q-60 44-132 0Z" fill="#e4453a" stroke="{INK}" stroke-width="8"/><path d="M816 859q34-20 71 0" stroke="{INK}" stroke-width="10" fill="none"/>'
    coins = ''.join(f'<ellipse cx="{x}" cy="{y}" rx="27" ry="13" fill="#ffe27a" stroke="{INK}" stroke-width="6"/>' for x, y in [(567, 771), (622, 778), (600, 751)])
    yield backdrop + cat(480, 722, 1.0) + counter + fish(659, 733, 1.18), (374, 757)
    yield backdrop + counter + price + fish(706, 748, .88) + girl(431, 558, .93, "up", "me") + purse, (315, 572)
    yield backdrop + girl(676, 531, .91, "calm", "point") + counter + price + fish(661, 742, 1.06), (567, 545)
    yield backdrop + girl(781, 551, .96, gesture="reach") + counter + coins + fish(764, 741, .88), (661, 557)
    yield room() + cat(557, 538, 1.32, "happy") + bowl(559, 929, 1.12, fish(0, -22)) + purse, (418, 563)


def windy_day_cat():
    sunny = room() + window(605, 80)
    outside = ink.town(738)
    leaves = ''.join(f'<path d="M{x} {y}q38-43 71-10q-15 41-71 10Z" fill="#7bb274" stroke="{INK}" stroke-width="5"/>'
                     for x, y in [(160, 719), (805, 330), (585, 436), (785, 827), (276, 917)])
    gusts = '<path d="M120 566q118 22 202-28M518 325q90 8 138-29M664 749q95 13 183-34" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round"/>'
    yield sunny + girl(747, 562, 1.03, "up") + cat(387, 681), (617, 576)
    yield outside + leaves + gusts + cat(596, 610, 1.32), (461, 650)
    yield outside + leaves + gusts + girl(727, 600, .97, "up", "wave") + hat(729, 510, .72) + cat(391, 723, .9), (603, 598)
    yield outside + leaves + gusts + cat(651, 682, 1.1), (532, 725)
    yield sunny + cushion(612, 915) + cat(609, 597, 1.06, "happy"), (490, 643)


def cushion(x, y):
    return (f'<ellipse cx="{x}" cy="{y}" rx="243" ry="81" fill="#e98a7d" stroke="{INK}" stroke-width="8"/>'
            f'<path d="M{x-239} {y+2}q239 97 478 0" fill="none" stroke="{INK}" stroke-width="6"/>')


def sleepy_cat():
    home = room() + window(645, 72)
    night = room("#778bb7", "#9a876d") + f'<circle cx="812" cy="187" r="69" fill="#ffe27a"/><circle cx="843" cy="161" r="64" fill="#778bb7"/>'
    yield home + girl(748, 571, gesture="wave") + cushion(415, 919) + cat(415, 675, .83, "happy"), (633, 580)
    yield home + cat(558, 515, 1.38) + bowl(588, 932, 1.14, fish(0, -20)), (415, 566)
    yield room("#f6d7c3") + cat(539, 551, 1.27) + ball(613, 905) + '<path d="M703 851q53-25 93-13M707 912l66 5" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"/>', (401, 590)
    yield room("#eeb39c") + window(644, 81) + cushion(611, 926) + cat(615, 591, 1.12, "happy"), (497, 634)
    yield night + '<rect x="629" y="665" width="358" height="324" rx="32" fill="#7bb274" stroke="#141414" stroke-width="8"/>' + asleep(808, 633, .86) + cat(462, 607, 1.14) + bowl(448, 944), (344, 651)


def mountain_camping_cat():
    sky = '<rect width="1000" height="1100" fill="#a9c6dc"/>'
    ridge = f'<path d="M-40 790L588 265L787 454L913 339L1050 660V985H-40Z" fill="#7fa3bd" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>'
    snow = f'<path d="M414 410L588 265L732 402L654 381L611 414L550 377L506 421Z" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>'
    trail = (f'<path d="M0 730Q436 812 1000 644V1100H0Z" fill="#7bb274" stroke="{INK}" stroke-width="8"/>'
             f'<path d="M210 1100Q323 908 734 733Q653 846 529 1100Z" fill="#e9c79b" stroke="{INK}" stroke-width="7"/>')
    backpack = f'<rect x="753" y="686" width="125" height="182" rx="40" fill="#62a473" stroke="{INK}" stroke-width="8"/><path d="M825 800h49" stroke="{INK}" stroke-width="7"/>'
    tent = (f'<g stroke="{INK}" stroke-width="8" stroke-linejoin="round"><path d="M553 556L794 484L958 886L780 967Z" fill="#d33431"/>'
            '<path d="M553 556L780 967L362 971Z" fill="#e4453a"/><path d="M553 584L676 918L467 922Z" fill="#ffe27a"/>'
            '<path d="M553 584L568 922" fill="none"/><path d="M395 906L305 989m-16-21l19 35" fill="none"/></g>')
    clearing = f'<path d="M0 778Q440 690 1000 778V1100H0Z" fill="#7bb274" stroke="{INK}" stroke-width="8"/>'
    night = '<rect width="1000" height="1100" fill="#34466b"/>'
    for x, y in [(513, 160), (661, 240), (794, 128), (897, 284), (395, 319)]:
        night += f'<path d="M{x} {y-24}q4 20 24 24q-20 4-24 24q-4-20-24-24q20-4 24-24Z" fill="#ffe27a"/>'

    yield sky + ridge + snow + trail + backpack + girl(747, 621, .90, gesture="point") + cat(432, 770, .87), (633, 625)
    yield sky + ridge + snow + trail + cat(636, 643, 1.33), (495, 669)
    yield sky + ridge + snow + clearing + tent + girl(343, 674, .85, "calm", "reach") + cat(751, 790, .73), (236, 685)
    yield night + ridge + snow + clearing + tent + cat(314, 758, .94), (209, 789)
    inside = (f'<rect width="1000" height="1100" fill="#f6d7c3"/><path d="M53 1014L564 40L972 1014Z" fill="#ffe1b7" stroke="{INK}" stroke-width="9"/>'
              f'<path d="M0 871Q450 906 1000 871V1100H0Z" fill="#e9c79b" stroke="{INK}" stroke-width="8"/>')
    sleeping_bag = (f'<path d="M370 836Q473 796 670 828Q725 841 741 897L778 983Q794 1043 712 1060H353Q298 1061 314 1000Z" fill="#7bb274" stroke="{INK}" stroke-width="8"/>'
                    '<path d="M345 912Q527 942 751 922M327 972Q521 1003 769 982" fill="none" stroke="#fff" stroke-width="12"/>')
    yield inside + girl(793, 578, .91) + cat(514, 680, 1.16, "happy") + sleeping_bag, (386, 710)


def cafe_cup(x, y, color, drink):
    return (f'<g transform="translate({x} {y})" stroke="{INK}" stroke-width="7">'
            '<ellipse cy="50" rx="77" ry="18" fill="#fff"/>'
            f'<path d="M50 8q53-13 37 28q-7 17-36 16" fill="none"/><path d="M-54 0H54L42 43Q0 68-42 43Z" fill="{color}"/>'
            f'<ellipse rx="54" ry="15" fill="{drink}"/></g>')


def cafe_cat():
    door = (f'<rect x="590" y="283" width="286" height="585" rx="12" fill="#dba765" stroke="{INK}" stroke-width="9"/>'
            f'<rect x="619" y="321" width="228" height="305" rx="8" fill="#dff3ff" stroke="{INK}" stroke-width="7"/>')
    awning = ''.join(f'<path d="M{x} 239l15-90h75l-15 90q-38 31-75 0Z" fill="{color}" stroke="{INK}" stroke-width="6"/>'
                     for x, color in zip(range(440, 891, 75), ["#e4453a", "#fff"] * 4))
    yield room("#a9c6dc", "#d5dee4", 853) + door + awning + girl(713, 597, .94, gesture="point") + cat(383, 766, .91), (598, 611)
    counter = f'<rect x="318" y="792" width="639" height="295" fill="#b98246" stroke="{INK}" stroke-width="8"/><rect x="301" y="773" width="674" height="48" rx="14" fill="#dba765" stroke="{INK}" stroke-width="8"/>'
    teapot = (f'<g stroke="{INK}" stroke-width="7" fill="#e4453a"><path d="M753 696q91-36 78 20q-6 31-78 32M665 702l-70-41q12 72 69 81"/>'
              '<ellipse cx="704" cy="721" rx="72" ry="47"/><ellipse cx="704" cy="681" rx="44" ry="14"/><circle cx="704" cy="660" r="11"/></g>')
    yield room("#f6d7c3") + window(664, 104) + girl(533, 606, .98, "calm", "point") + counter + teapot, (409, 614)
    interior = room() + window(658, 90)
    chair = f'<g stroke="{INK}" stroke-width="8" fill="#62a473" stroke-linejoin="round"><rect x="393" y="524" width="250" height="281" rx="40"/><path d="M402 817h30v234h-30zM600 817h30v234h-30z"/><rect x="374" y="786" width="285" height="57" rx="16"/></g>'
    cafe_table = table(661, 775, 299)
    water = cafe_cup(740, 714, "#8cc4e2", "#dff3ff")
    tea = cafe_cup(882, 714, "#fff6d6", "#b98246")
    yield interior + chair + cat(296, 738, 1.05) + cafe_table, (184, 771)
    yield interior + chair + girl(782, 545, .93, gesture="reach") + cat(332, 805, .81) + cafe_table + tea + water, (666, 550)
    yield interior + girl(816, 498, .90) + chair + cat(517, 545, .78, "happy") + cafe_table + tea + water, (432, 585)


STORIES = {
    "cafe-cat": cafe_cat,
    "mountain-camping-cat": mountain_camping_cat,
    "rainy-day-cat": rainy_day_cat, "hungry-cat": hungry_cat, "lost-hat": lost_hat,
    "hello-cat": hello_cat, "three-fish": three_fish, "red-blue": red_blue, "cat-in-box": cat_in_box,
    "water-please": water_please, "cat-clock": cat_clock, "cat-goes-left": cat_goes_left,
    "fish-shop": fish_shop, "windy-day-cat": windy_day_cat, "sleepy-cat": sleepy_cat,
}


MARGIN = 40  # Around and between the panels of one page
GUTTER = 40

if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    boxes = {}
    for story, words in json.load(sys.stdin).items():
        random.seed(7)
        art = list(STORIES[story]())
        page_w = W + 2 * MARGIN
        page_h = 2 * MARGIN + len(art) * H + (len(art) - 1) * GUTTER
        panel_boxes = [
            [round((MARGIN + i * (H + GUTTER)) * 1000 / page_h), round(MARGIN * 1000 / page_w),
             round((MARGIN + i * (H + GUTTER) + H) * 1000 / page_h), round((MARGIN + W) * 1000 / page_w)]
            for i in range(len(art))
        ]
        for language, panels in words.items():
            found = boxes.setdefault(story, {}).setdefault(language, [])
            for number, ((picture, tip), lines) in enumerate(zip(art, panels, strict=True), 1):
                drawn, place = say(lines, language, tip)
                (out / f"{story}-{language}_{number}.svg").write_text(page(picture + drawn), encoding="utf-8")
                found.append([round(place[0] * 1000 / H), round(place[1] * 1000 / W), round(place[2] * 1000 / H), round(place[3] * 1000 / W)])
            (out / f"{story}-{language}_page.json").write_text(
                json.dumps({"width": page_w, "height": page_h, "panel_boxes": panel_boxes}), encoding="utf-8")
    json.dump(boxes, sys.stdout)
