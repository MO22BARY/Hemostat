"""Makes the demo video from a real run: every line of output comes from the command shown above it.

    python3 demo/video.py ./hemostat demo.mp4

Needs node, ffmpeg, Pillow, a monospaced font (--font) and the `claude` command, signed in. Typing is animated and pauses are added
for reading; the time each command took is shown as measured.
"""
import argparse, os, signal, subprocess, tempfile, textwrap, time, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ap = argparse.ArgumentParser()
ap.add_argument("hemostat")
ap.add_argument("out")
ap.add_argument("--font", default="/usr/share/fonts/jetbrains-mono-fonts/JetBrainsMono-Regular.otf")
args = ap.parse_args()

W, H, FPS, SIZE, LEAD, PAD = 1280, 720, 30, 18, 28, 40
BG, TEXT, DIM, PROMPT, GOOD, BAD = "#111214", "#e6e6e8", "#8b8d94", "#6ea8fe", "#5fd08a", "#ff7b72"
font = ImageFont.truetype(args.font, SIZE, layout_engine=ImageFont.Layout.BASIC)
COLS = int((W - 2 * PAD) / font.getlength("M"))
ROWS = (H - 2 * PAD) // LEAD

here = Path(__file__).resolve().parent
work = Path(tempfile.mkdtemp())
env = {**os.environ, "PATH": f"{work}:{os.environ['PATH']}"}
(work / "hemostat").symlink_to(Path(args.hemostat).resolve())
(work / "demo").symlink_to(here)

ff = subprocess.Popen(
    ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
     "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", args.out], stdin=subprocess.PIPE)
lines, frames = [], 0  # each line is a list of (text, colour)


def show(seconds):
    global frames
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    for row, line in enumerate(lines[-ROWS:]):
        x = PAD
        for text, colour in line:
            d.text((x, PAD + row * LEAD), text, font=font, fill=colour)
            x += font.getlength(text)
    n = max(1, round(seconds * FPS))
    ff.stdin.write(img.tobytes() * n)
    frames += n


def typed(text, prefix, colour, speed):
    lines.append([])
    for i in range(0, len(text) + 1, 2):
        lines[-1] = [(prefix, PROMPT), (text[:i], colour)]
        show(speed)
    lines[-1] = [(prefix, PROMPT), (text, colour)]


def say(text):
    if lines:
        lines.append([])
    typed(text, "# ", DIM, 1 / FPS)
    show(0.9)


def output(text, took=None):
    for line in text.rstrip("\n").split("\n"):
        colour = BAD if line.endswith("answered 500") else GOOD if "reduced to 3" in line or line.startswith("checked:") or "-> 404" in line else TEXT
        for part in textwrap.wrap(line, COLS, drop_whitespace=False) or [""]:
            lines.append([(part, colour)])
    if took is not None:
        lines.append([(f"({took:.2f} s)", DIM)])


def run(command, hold, timed=False):
    typed(command, "$ ", TEXT, 1 / FPS)
    show(0.3)
    start = time.monotonic()
    done = subprocess.run(command, shell=True, cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    took = time.monotonic() - start
    if done.returncode not in (0, 1):
        raise SystemExit(f"{command}: exit {done.returncode}\n{done.stdout}")
    show(min(took, 2))
    output(done.stdout, took if timed else None)
    show(hold)


def shop(port, build):
    p = subprocess.Popen(["node", str(here / "shop.mjs"), str(port)], env={**env, "SHOP_BUILD": build}, stdout=subprocess.DEVNULL)
    for _ in range(100):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/products").read()
            return p
        except OSError:
            time.sleep(0.05)
    raise SystemExit("the shop did not start")


shops = [shop(3000, "buggy"), shop(3001, "fixed")]
urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:3000/__reset", method="POST"))
try:
    say("A shop server has a bug. Put Hemostat in front of it.")
    command = "hemostat record --listen :8080 --target http://127.0.0.1:3000"
    typed(command + " &", "$ ", TEXT, 1 / FPS)
    recorder = subprocess.Popen(command.split(), cwd=work, env=env, stderr=subprocess.PIPE, text=True)
    output(recorder.stderr.readline())
    show(1)
    run("node demo/traffic.mjs http://127.0.0.1:8080", 1.2)
    typed("kill -INT %1", "$ ", TEXT, 1 / FPS)
    recorder.send_signal(signal.SIGINT)
    output(recorder.communicate()[1])
    show(1.5)
    say("One of 500 requests failed. Which of the others does the bug need?")
    run("hemostat shrink session.trace --target http://127.0.0.1:3000 --reset-url http://127.0.0.1:3000/__reset", 5, timed=True)
    say("Pay for a cart after deleting it. Replay those three on the fixed build:")
    run("hemostat replay minimal_repro.trace --target http://127.0.0.1:3001 --ignore-fields id --no-latency", 5)
    say("Or hand the recording to an agent that has Hemostat's tools and a file editor:")
    run("node demo/agent.mjs hemostat", 9, timed=True)
finally:
    for p in shops:
        p.kill()
    ff.stdin.close()
    ff.wait()
print(f"{args.out}: {frames / FPS:.0f} s")
