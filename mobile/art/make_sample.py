#!/usr/bin/env python3
"""Draws the store-graphics sample comic "Ame no Hi no Neko" (original work, no source material).

    python3 make_sample.py OUT_DIR     # writes panel_1.svg ... panel_5.svg, page_1.svg and page_2.svg
"""
import pathlib
import random
import sys

W, H = 1000, 1100
INK = "#141414"
random.seed(7)

# What each thing is filled with. Ink patterns here; `make_gallery.py` changes them to colours.
FILL = {
    "sky": "url(#t1)", "building": "#fff", "windows": ["url(#t2)", "url(#t2)", "url(#t3)"], "ground": "#fff",
    "rain": INK, "umbrella": "url(#t2)", "coat": "url(#t1)", "collar": "#fff", "trousers": "#fff", "skin": "#fff",
    "box": "#fff", "flaps": "url(#t1)", "wet_wall": "url(#t2)", "dark_room": "url(#t3)", "outside": "#fff", "cushion": "#fff",
}

DEFS = """<defs>
<pattern id="t1" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#fff"/><circle cx="4.5" cy="4.5" r="1.7" fill="#141414"/></pattern>
<pattern id="t2" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#fff"/><circle cx="4.5" cy="4.5" r="3" fill="#141414"/></pattern>
<pattern id="t3" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#141414"/><circle cx="4" cy="4" r="1.6" fill="#fff"/></pattern>
</defs>"""


def bubble(cx, cy, rx, ry, columns, size=56, tail=None):
    """Speech bubble with vertical text, columns right to left."""
    out = ""
    if tail:
        (x1, y1), (x2, y2), (x3, y3) = tail
        out += f'<path d="M{x1} {y1}L{x3} {y3}L{x2} {y2}Z" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>'
    out += f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="#fff" stroke="{INK}" stroke-width="7"/>'
    if tail:
        out += f'<path d="M{x1} {y1}L{(x1+x3)/2} {(y1+y3)/2}L{(x2+x3)/2} {(y2+y3)/2}L{x2} {y2}Z" fill="#fff"/>'
    gap = size * 1.3
    x0 = cx + gap * (len(columns) - 1) / 2
    for i, col in enumerate(columns):
        top = cy - size * 1.06 * (len(col) - 1) / 2
        for j, ch in enumerate(col):
            x, y = x0 - i * gap, top + j * size * 1.06
            if ch in "、。":
                x, y = x + size * 0.55, y - size * 0.5
            turn = f' transform="rotate(90 {x} {y})"' if ch in "ー…" else ""
            out += (f'<text x="{x}" y="{y}" font-family="Noto Sans CJK JP" font-weight="700" font-size="{size}" '
                    f'text-anchor="middle" dominant-baseline="central" fill="{INK}"{turn}>{ch}</text>')
    return out


def rain(n, top=0, bottom=H, width=4, skip=None):
    out = ""
    for _ in range(n):
        x, y = random.uniform(-40, W + 60), random.uniform(top, bottom - 60)
        length = random.uniform(40, 95)
        if skip and skip(x, y):
            continue
        out += f'<path d="M{x:.0f} {y:.0f}l{-length*0.2:.0f} {length:.0f}"/>'
    return f'<g stroke="{FILL["rain"]}" stroke-width="{width}" stroke-linecap="round" opacity=".75">{out}</g>'


def cat(x, y, s=1.0, mood="open"):
    """Front view of the black-patched cat, sitting. Origin is between the ears."""
    if mood == "open":
        eyes = ('<ellipse cx="-34" cy="66" rx="15" ry="20" fill="#141414"/><ellipse cx="34" cy="66" rx="15" ry="20" fill="#141414"/>'
                '<circle cx="-29" cy="58" r="6" fill="#fff"/><circle cx="39" cy="58" r="6" fill="#fff"/>')
    else:
        eyes = ('<path d="M-52 66q18 18 36 0M16 66q18 18 36 0" fill="none" stroke="#141414" stroke-width="7" stroke-linecap="round"/>')
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
<path d="M-62 120C-110 200-100 290-84 300H84C100 290 110 200 62 120Z" fill="#fff"/>
<path d="M-34 300v-70M34 300v-70" fill="none"/>
<path d="M-90 60L-84-34L-34 0Q0-10 34 0L84-34L90 60C92 118 50 140 0 140S-92 118-90 60Z" fill="#fff"/>
<path d="M34 0L84-34L90 60C70 62 44 44 34 0Z" fill="{INK}"/>
{eyes}<path d="M-8 90h16l-8 9Z" fill="{INK}" stroke-width="4"/>
<path d="M0 99q-3 15-17 14M0 99q3 15 17 14" fill="none" stroke-width="5"/>
<path d="M-62 92l-50-8M-62 102l-48 10M62 92l50-8M62 102l48 10" fill="none" stroke-width="4"/></g>'''


def face(x, y, s=1.0, mood="calm"):
    """Girl with a bob cut. Origin is the centre of the face."""
    eyes = {
        "calm": '<ellipse cx="-38" cy="10" rx="12" ry="19" fill="#141414"/><ellipse cx="38" cy="10" rx="12" ry="19" fill="#141414"/><circle cx="-34" cy="3" r="5" fill="#fff"/><circle cx="42" cy="3" r="5" fill="#fff"/>',
        "happy": '<path d="M-56 14q18-22 36 0M20 14q18-22 36 0" fill="none" stroke="#141414" stroke-width="8" stroke-linecap="round"/>',
        "up": '<ellipse cx="-34" cy="2" rx="12" ry="18" fill="#141414"/><ellipse cx="42" cy="2" rx="12" ry="18" fill="#141414"/><circle cx="-30" cy="-8" r="6" fill="#fff"/><circle cx="46" cy="-8" r="6" fill="#fff"/>',
    }[mood]
    mouth = {
        "calm": '<path d="M-14 52q14 10 28 0" fill="none" stroke-width="6"/>',
        "happy": '<path d="M-20 44q20 34 40 0Z" fill="#141414" stroke-width="5"/>',
        "up": '<ellipse cx="2" cy="52" rx="9" ry="11" fill="#141414" stroke="none"/>',
    }[mood]
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
<path d="M-122 92C-150-60-92-138 0-138S150-60 122 92C96 104 78 96 74 82H-74C-78 96-96 104-122 92Z" fill="{INK}"/>
<path d="M-88-10C-90 66-40 96 0 96S90 66 88-10C70-52-70-52-88-10Z" fill="{FILL["skin"]}"/>
<path d="M-94 6C-90-70-60-96 0-96S90-70 94 6C74-6 66-30 60-46C40-24 12-20-4-44C-22-16-70-22-94 6Z" fill="{INK}"/>
<path d="M-60 40h14M46 40h14" stroke-width="4" opacity=".6"/>
{eyes}{mouth}</g>'''


def umbrella(x, y, s=1.0, handle=420, tilt=0):
    return f'''<g transform="translate({x} {y}) rotate({tilt}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round">
<path d="M0-10V{handle}q0 34 30 34t30-30" fill="none" stroke-width="12"/>
<path d="M-300 20C-280-150-130-220 0-220S280-150 300 20Q250-18 200 20Q150-18 100 20Q50-18 0 20Q-50-18-100 20Q-150-18-200 20Q-250-18-300 20Z" fill="{FILL["umbrella"]}"/>
<path d="M0-220C-60-150-98-60-100 20M0-220C60-150 98-60 100 20M0-220C-150-160-196-60-200 20M0-220C150-160 196-60 200 20" fill="none" stroke-width="6"/>
<path d="M0-220v-34" stroke-width="12"/></g>'''


def coat(x, y, s=1.0, arm=""):
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
<path d="M-60 200v150h44V200ZM16 200v150h44V200Z" fill="{FILL["trousers"]}"/><path d="M-66 330h54v44h-70q-4-34 16-44ZM12 330h54q20 10 16 44H12Z" fill="{INK}"/>
<path d="M-52-4C-104 30-128 170-130 236H130C128 170 104 30 52-4Z" fill="{FILL["coat"]}"/>
<path d="M-52-4L0 48L52-4L30-18H-30Z" fill="{FILL["collar"]}"/><path d="M0 48V236" fill="none"/>
<circle cx="20" cy="100" r="7" fill="{INK}"/><circle cx="20" cy="160" r="7" fill="{INK}"/>{arm}</g>'''


def box(x, y, s=1.0):
    return f'''<g transform="translate({x} {y}) scale({s})" stroke="{INK}" stroke-width="8" stroke-linejoin="round">
<path d="M-190 0H190L166 170H-166Z" fill="{FILL["box"]}"/><path d="M-190 0L-246 54L-216 70L-180 40ZM190 0L246 54L216 70L180 40Z" fill="{FILL["flaps"]}"/>
<path d="M-40 0v60h80V0" fill="{FILL["flaps"]}"/></g>'''


def town(horizon):
    out = f'<rect width="{W}" height="{horizon}" fill="{FILL["sky"]}"/>'
    x = -30
    while x < W:
        w, h = random.randint(110, 190), random.randint(180, 420)
        out += f'<rect x="{x}" y="{horizon-h}" width="{w}" height="{h}" fill="{FILL["building"]}" stroke="{INK}" stroke-width="6"/>'
        for wy in range(horizon - h + 34, horizon - 50, 70):
            for wx in range(x + 24, x + w - 34, 52):
                out += f'<rect x="{wx}" y="{wy}" width="26" height="34" fill="{random.choice(FILL["windows"])}" stroke="{INK}" stroke-width="3"/>'
        x += w
    out += f'<rect y="{horizon}" width="{W}" height="{H-horizon}" fill="{FILL["ground"]}"/><path d="M0 {horizon}H{W}" stroke="{INK}" stroke-width="8"/>'
    for _ in range(9):
        px, py = random.randint(40, W - 40), random.randint(horizon + 40, H - 30)
        out += f'<ellipse cx="{px}" cy="{py}" rx="{random.randint(30,80)}" ry="8" fill="none" stroke="{INK}" stroke-width="4"/>'
    return out


def page(body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">{DEFS}'
            f'<rect width="{W}" height="{H}" fill="#fff"/>{body}'
            f'<rect x="7" y="7" width="{W-14}" height="{H-14}" fill="none" stroke="{INK}" stroke-width="14"/></svg>')


CARRY = '<path d="M-116 110Q0 190 116 110" fill="none" stroke-width="44"/><path d="M-112 112Q0 186 112 112" fill="none" stroke="#fff" stroke-width="30"/>'


def scenes():
    """The pictures of the five panels, and for each the bubble with its Japanese words."""
    hand = '<circle cx="118" cy="120" r="26" fill="#fff"/>'
    yield (town(700) + rain(170) + coat(590, 690, 1.0, hand) + umbrella(708, 440, 1.0, 380) + face(590, 570, 1.0, "up"),
           (210, 280, 130, 200, ["あ、", "雨だ。"], 66, ((290, 420), (240, 460), (430, 540))))
    yield (f'<rect width="{W}" height="780" fill="{FILL["wet_wall"]}"/><rect y="780" width="{W}" height="320" fill="{FILL["ground"]}"/><path d="M0 780H{W}" stroke="{INK}" stroke-width="8"/>'
               + rain(150) + cat(560, 430, 1.5) + box(560, 790, 1.35),
           (200, 270, 120, 190, ["にゃあ……"], 62, ((270, 400), (222, 440), (400, 500))))
    shelter = lambda x, y: 300 < x < 960 and y > 330
    yield (f'<rect width="{W}" height="{H}" fill="{FILL["sky"]}"/><rect y="820" width="{W}" height="280" fill="{FILL["ground"]}"/><path d="M0 820H{W}" stroke="{INK}" stroke-width="8"/>'
               + rain(190, skip=shelter) + umbrella(600, 330, 1.12, 330) + cat(760, 590, 1.0) + box(760, 850, 0.95)
               + f'<g stroke="{INK}" stroke-width="7" stroke-linejoin="round"><path d="M250 1010C230 850 290 740 390 730C500 740 540 860 540 1010Z" fill="{FILL["coat"]}"/><path d="M470 800Q560 770 612 742" fill="none" stroke-width="46" stroke-linecap="round"/><path d="M470 800Q560 770 606 744" fill="none" stroke="#fff" stroke-width="32" stroke-linecap="round"/><path d="M250 990h130v44H240q-8-30 10-44ZM410 990h130q18 14 10 44H410Z" fill="{INK}"/></g>'
               + face(390, 620, 1.0, "calm"),
           (180, 250, 140, 200, ["寒い", "でしょう？"], 56, ((230, 410), (180, 430), (290, 500))))
    yield (town(620) + rain(130, skip=lambda x, y: 300 < x < 960 and y > 300) + umbrella(745, 330, 1.05, 420) + coat(610, 670, 1.1)
               + cat(560, 690, 0.62, "happy") + f'<g transform="translate(610 690) scale(1.1)" stroke="{INK}" stroke-linecap="round">{CARRY}</g>'
               + face(610, 540, 1.0, "happy"),
           (190, 300, 145, 240, ["いっしょに", "帰ろう！"], 58, ((270, 490), (215, 520), (440, 590))))
    window = (f'<rect width="{W}" height="{H}" fill="{FILL["dark_room"]}"/><g stroke="{INK}" stroke-width="10"><rect x="420" y="90" width="500" height="430" fill="{FILL["outside"]}"/></g>')
    yield (window + f'<svg x="425" y="95" width="490" height="420" viewBox="425 95 490 420">{rain(190, 60, 560)}</svg>'
               + f'<path d="M670 90V520M420 305H920" stroke="{INK}" stroke-width="12"/><rect x="396" y="516" width="548" height="28" fill="#fff" stroke="{INK}" stroke-width="7"/>'
               + f'<rect y="900" width="{W}" height="200" fill="{FILL["ground"]}"/><path d="M0 900H{W}" stroke="{INK}" stroke-width="8"/>'
               + f'<g stroke="{INK}" stroke-width="8" stroke-linejoin="round"><ellipse cx="610" cy="940" rx="330" ry="84" fill="{FILL["cushion"]}"/><path d="M370 920C360 790 470 730 620 730S880 800 860 924C800 980 430 980 370 920Z" fill="#fff"/><path d="M620 730C760 730 880 800 860 924C800 930 700 880 620 730Z" fill="{INK}"/><path d="M860 910C900 960 760 1000 640 962" fill="none" stroke-width="40" stroke-linecap="round"/><path d="M856 912C880 946 750 980 644 960" fill="none" stroke="#fff" stroke-width="24" stroke-linecap="round"/></g>'
               + cat(450, 790, 0.95, "happy").replace("M-62 120C-110 200-100 290-84 300H84C100 290 110 200 62 120Z", "M0 100Z").replace("M-34 300v-70M34 300v-70", "M0 100Z")
               + "".join(f'<text x="{560+i*56}" y="{690-i*62}" font-family="Noto Sans" font-weight="800" font-size="{54+i*16}" fill="#fff" stroke="{INK}" stroke-width="3">z</text>' for i in range(3)),
           (205, 330, 145, 230, ["おやすみ、", "ねこちゃん。"], 54))


def panels():
    for art, words in scenes():
        yield page(art + bubble(*words))


def home():
    """The girl comes in through the front door. Only the printed pages have this panel."""
    return page(f'<rect width="{W}" height="830" fill="url(#t1)"/><rect y="830" width="{W}" height="270" fill="#fff"/><path d="M0 830H{W}" stroke="{INK}" stroke-width="8"/>'
                + f'<g stroke="{INK}" stroke-width="8"><rect x="390" y="120" width="450" height="710" fill="#fff"/><rect x="430" y="160" width="370" height="670" fill="url(#t2)"/><path d="M615 160V830" stroke-width="10"/></g>'
                + f'<ellipse cx="610" cy="1046" rx="250" ry="34" fill="url(#t2)" stroke="{INK}" stroke-width="6"/>'
                + coat(610, 670, 1.0) + cat(560, 690, 0.6, "happy")
                + f'<g transform="translate(610 690)" stroke="{INK}" stroke-linecap="round">{CARRY}</g>'
                + face(610, 550, 1.0, "happy")
                + bubble(190, 300, 125, 220, ["ただいま！"], 62, ((265, 460), (215, 500), (440, 580))))


def pages(drawn):
    """Two printed pages, read right to left. Each has one wide panel and two half-width ones."""
    rain_falls, meow, cold, together, good_night = drawn
    width, height, margin, gutter = 1400, 2100, 50, 30
    wide = width - 2 * margin
    half = (wide - gutter) / 2
    half_height = half * H / W
    wide_height = height - 2 * margin - gutter - half_height
    right = margin + half + gutter

    def place(svg, x, y, w, h, top=0):
        """Puts a panel on the page, cut to `h` from `top`, and draws its frame again."""
        line = 14 * w / W
        inner = svg.replace(f'viewBox="0 0 {W} {H}" width="{W}" height="{H}"',
                            f'x="{x}" y="{y}" width="{w}" height="{h}" viewBox="0 {top} {W} {h * W / w}"')
        return (inner + f'<rect x="{x + line / 2}" y="{y + line / 2}" width="{w - line}" height="{h - line}" '
                f'fill="none" stroke="{INK}" stroke-width="{line}"/>')

    def sheet(body):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">'
                f'<rect width="{width}" height="{height}" fill="#fff"/>{body}</svg>')

    low = margin + wide_height + gutter
    yield sheet(place(rain_falls, margin, margin, wide, wide_height, 10)
                + place(meow, right, low, half, half_height) + place(cold, margin, low, half, half_height))
    low = margin + half_height + gutter
    yield sheet(place(together, right, margin, half, half_height) + place(home(), margin, margin, half, half_height)
                + place(good_night, margin, low, wide, wide_height, 62))


if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    drawn = list(panels())
    for name, svgs in (("panel", drawn), ("page", pages(drawn))):
        for number, svg in enumerate(svgs, 1):
            (out / f"{name}_{number}.svg").write_text(svg, encoding="utf-8")
