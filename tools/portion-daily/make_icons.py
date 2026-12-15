# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
"""Portion Daily: render the PNG icons and the social card from the SVG sources.

    python3 tools/portion-daily/make_icons.py

Needs Python Playwright. It drives the installed Google Chrome, headless,
with a throwaway profile; set PD_CHANNEL=chromium to use Playwright's own
Chromium instead. Outputs are committed; run this only when an SVG changes.
"""
import os
import pathlib
from playwright.sync_api import sync_playwright

ICONS = pathlib.Path(__file__).resolve().parents[2] / "public" / "portion-daily" / "icons"
JOBS = [
    ("icon.svg", "icon-192.png", 192, 192),
    ("icon.svg", "icon-512.png", 512, 512),
    ("icon-maskable.svg", "icon-maskable-512.png", 512, 512),
    ("icon-maskable.svg", "apple-touch-icon.png", 180, 180),
]
CARD = """<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:1200px;height:630px;background:#1c6f47;color:#fff;
font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}
.w{display:flex;align-items:center;gap:64px;height:630px;padding:0 96px;box-sizing:border-box}
svg{width:300px;height:300px;flex:none}h1{font-size:96px;margin:0 0 20px;letter-spacing:-2px;line-height:1}
p{font-size:42px;margin:0;opacity:.92;line-height:1.25}small{display:block;font-size:30px;margin-top:36px;opacity:.75}
</style><div class="w">%s<div><h1>Portion Daily</h1><p>Free food diary and nutrition coach</p>
<small>No account. No ads. Works offline.</small></div></div>"""


def main():
    with sync_playwright() as p:
        channel = os.environ.get("PD_CHANNEL", "chrome")
        browser = p.chromium.launch(**({} if channel == "chromium" else {"channel": channel}))
        for src, out, w, h in JOBS:
            page = browser.new_page(viewport={"width": w, "height": h})
            svg = (ICONS / src).read_text()
            page.set_content(
                "<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>" + svg)
            page.screenshot(path=str(ICONS / out), omit_background=True)
            page.close()
            print("wrote", out)
        page = browser.new_page(viewport={"width": 1200, "height": 630})
        mark = (ICONS / "icon-maskable.svg").read_text()
        page.set_content(CARD % mark)
        page.screenshot(path=str(ICONS / "og.png"))
        print("wrote og.png")
        browser.close()


if __name__ == "__main__":
    main()
