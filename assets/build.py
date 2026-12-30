"""Draws every picture in this directory except the video and the viewer's screenshot.

    pip install fonttools && python3 assets/build.py

Needs JetBrains Mono (--fonts) and Google Chrome or Chromium for the PNGs. Text becomes outlines, so
the pictures look the same on a machine without the font. The numbers are those of demo/run.sh.
"""
import argparse, shutil, subprocess, tempfile
from pathlib import Path
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ap = argparse.ArgumentParser()
ap.add_argument("--fonts", default="/usr/share/fonts/jetbrains-mono-fonts")
args = ap.parse_args()
OUT = Path(__file__).resolve().parent

DARK = dict(ink="#f4f3f1", muted="#8f929c", cell="#30323a", line="#3a3d46", box="#1b1d22", red="#ff5a52", ground="#121317")
LIGHT = dict(ink="#15161a", muted="#646772", cell="#d5d7dd", line="#c3c6ce", box="#f6f6f8", red="#e23a31", ground="#ffffff")

fonts = {}


def text(x, y, s, size, colour, weight="Regular", anchor="start"):
    """`s` as one path with its baseline at `y`."""
    if weight not in fonts:
        f = TTFont(next(Path(args.fonts).glob(f"JetBrainsMono-{weight}.*tf")))
        fonts[weight] = (f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm)
    glyphs, cmap, em = fonts[weight]
    k = size / em
    x -= {"start": 0, "middle": 0.5, "end": 1}[anchor] * len(s) * 0.6 * size
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    for c in s:
        g = glyphs[cmap[ord(c)]]
        g.draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
        x += g.width * k
    return f'<path fill="{colour}" d="{pen.getCommands()}"/>'


def svg(w, h, body, title):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img"><title>{title}</title>{body}</svg>\n'


def mark(x, y, size, jaw, red):
    """An H whose crossbar is a clamp holding one request. Drawn on a 40 by 40 grid."""
    left = "M2 0H8Q10 0 10 2V12H13.5Q15.6 12 14.6 13.8A8.8 8.8 0 0 0 14.6 26.2Q15.6 28 13.5 28H10V38Q10 40 8 40H2Q0 40 0 38V2Q0 0 2 0Z"
    return (f'<g transform="translate({x} {y}) scale({size / 40})"><path id="" fill="{jaw}" d="{left}"/>'
            f'<path fill="{jaw}" transform="matrix(-1 0 0 1 40 0)" d="{left}"/><circle cx="20" cy="20" r="6.4" fill="{red}"/></g>').replace(' id=""', "")


def icon():
    return svg(64, 64, f'<rect width="64" height="64" rx="14" fill="#15161a"/>{mark(13, 13, 38, DARK["ink"], DARK["red"])}', "Hemostat")


def logo(t):
    return svg(270, 64, mark(2, 10, 44, t["ink"], t["red"]) + text(64, 46, "hemostat", 42, t["ink"], "ExtraBold"), "Hemostat")


CULPRITS = {152: "POST   /carts", 302: "DELETE /carts/:id", 452: "POST   /carts/:id/pay"}


def shrink_picture(x, y, t):
    """500 recorded requests, the clamp, and the three it keeps. 860 wide, 190 high."""
    out = [text(x, y + 14, "500 recorded requests", 15, t["muted"])]
    for i in range(500):
        hit = i + 1 in CULPRITS
        grow = 1.5 if hit else 0
        out.append(f'<rect x="{x + i % 50 * 8.6 - grow:.1f}" y="{y + 34 + i // 50 * 14 - grow}" width="{6 + 2 * grow}" height="{10 + 2 * grow}" rx="1.5" fill="{t["red"] if hit else t["cell"]}"/>')
    out.append(mark(x + 466, y + 77, 50, t["ink"], t["red"]))
    out.append(text(x + 556, y + 14, "the 3 that cause the failure", 15, t["muted"]))
    for n, (seq, request) in enumerate(CULPRITS.items()):
        top = y + 34 + n * 46
        out.append(f'<rect x="{x + 556}" y="{top}" width="304" height="38" rx="6" fill="{t["box"]}" stroke="{t["line"]}"/>')
        out.append(text(x + 572, top + 24, f"#{seq}", 13.5, t["red"], "Medium") + text(x + 618, top + 24, request, 13.5, t["ink"], "Medium"))
    out.append(text(x + 860, y + 190, "500 Internal Server Error", 12.5, t["red"], "Medium", "end"))
    return "".join(out)


def hero(t):
    return svg(900, 214, shrink_picture(20, 10, t), "500 recorded requests go in; the 3 that cause the failure come out")


def box(x, y, w, h, head, sub, t, main=False):
    edge = f'stroke="{t["red"] if main else t["line"]}" stroke-width="{2 if main else 1.2}"'
    out = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{t["box"]}" {edge}/>'
    out += text(x + w / 2, y + h / 2 - 2, head, 15, t["ink"], "Bold", "middle")
    return out + text(x + w / 2, y + h / 2 + 17, sub, 11.5, t["muted"], "Regular", "middle")


def arrow(points, t, red=False):
    """A straight arrow along one axis."""
    (x0, y0), (x1, y1) = points
    dx, dy = ((a > b) - (a < b) for a, b in ((x1, x0), (y1, y0)))
    head = f"M{x1 - dx * 7 - dy * 4.5} {y1 - dy * 7 - dx * 4.5}L{x1} {y1}L{x1 - dx * 7 + dy * 4.5} {y1 - dy * 7 + dx * 4.5}"
    return f'<path d="M{x0} {y0}L{x1} {y1}{head}" fill="none" stroke="{t["red" if red else "muted"]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'


def flow(t):
    def label(x, y, s):
        return text(x, y, s, 11.5, t["muted"], "Regular", "middle")

    b = [
        box(20, 20, 210, 58, "clients", "browsers, apps, tests", t),
        box(20, 104, 210, 58, "database", "PostgreSQL, Redis", t),
        box(345, 20, 210, 142, "hemostat", "forwards, then reads", t, True),
        box(670, 20, 210, 142, "your server", "code unchanged", t),
        arrow([(234, 49), (341, 49)], t), arrow([(559, 49), (666, 49)], t), label(288, 40, "HTTP"), label(613, 40, "HTTP"),
        arrow([(666, 133), (559, 133)], t), arrow([(341, 133), (234, 133)], t), label(613, 124, "queries"), label(288, 124, "queries"),
        arrow([(450, 166), (450, 204)], t, True),
        box(345, 208, 210, 58, "session.trace", "one file, secrets masked", t),
        f'<path d="M450 270V292M120 314V292H780V314M340 292V314M560 292V314" fill="none" stroke="{t["muted"]}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>',
    ]
    for n, (head, sub) in enumerate([("replay", "what changed?"), ("shrink", "what causes it?"), ("chaos", "what breaks it?"), ("mcp", "let an agent look")]):
        b.append(box(20 + n * 220, 318, 200, 58, head, sub, t))
    return svg(900, 396, "".join(b), "While recording, HTTP traffic and database queries pass through Hemostat into one trace file. Replay, shrink, chaos and mcp work from that file.")


def social():
    t = DARK
    return svg(1280, 640, f'<rect width="1280" height="640" fill="{t["ground"]}"/>' + mark(80, 72, 72, t["ink"], t["red"])
               + text(180, 128, "hemostat", 62, t["ink"], "ExtraBold")
               + text(80, 226, "Record API traffic. Replay it on the next build.", 30, t["ink"])
               + text(80, 270, "Shrink a failure to the requests that cause it.", 30, t["ink"])
               + f'<g transform="translate(80 340) scale(1.302)">{shrink_picture(0, 0, t)}</g>', "Hemostat")


def png(source, target, w, h):
    chrome = next(c for c in ("google-chrome", "chromium", "chromium-browser") if shutil.which(c))
    with tempfile.TemporaryDirectory() as d:
        page = Path(d) / "page.html"
        page.write_text(f'<body style="margin:0">{source.replace(f"""width="{w}" height="{h}" role""", f"""width="{w}" height="{h}" style="display:block" role""")}</body>')
        subprocess.run([chrome, "--headless", "--disable-gpu", "--hide-scrollbars", "--default-background-color=00000000", f"--window-size={w},{h}",
                        f"--screenshot={target}", page.as_uri()], check=True, stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)


(OUT / "icon.svg").write_text(icon())
for name, t in (("dark", DARK), ("light", LIGHT)):
    (OUT / f"logo-{name}.svg").write_text(logo(t))
    (OUT / f"shrink-{name}.svg").write_text(hero(t))
    (OUT / f"flow-{name}.svg").write_text(flow(t))
png(social(), OUT / "social.png", 1280, 640)
