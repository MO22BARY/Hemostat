"""Fails when a link or picture in the Markdown files points at nothing: python3 ci/check_docs.py"""
import re
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
files = subprocess.run(["git", "ls-files", "*.md"], cwd=root, check=True, capture_output=True, text=True).stdout.split()


def anchors(page):
    text = re.sub(r"^```.*?^```", "", page.read_text(), flags=re.M | re.S)
    return {re.sub(r"[^\w\- ]", "", h.lower()).replace(" ", "-") for h in re.findall(r"^#+ (.+)$", text, re.M)}


bad = 0
for name in files:
    page = root / name
    for a, b in re.findall(r'\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"', page.read_text()):
        link = a or b
        if re.match(r"[a-z]+:", link):
            continue
        path, _, anchor = link.partition("#")
        target = (page.parent / path) if path else page
        if not target.exists() or (anchor and anchor not in anchors(target)):
            print(f"{name}: {link} points at nothing")
            bad += 1
sys.exit(1 if bad else 0)
