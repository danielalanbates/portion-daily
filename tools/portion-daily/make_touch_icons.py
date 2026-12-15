# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved. https://batesai.org
# Draws the Portion Daily PNG icons with Pillow, no browser needed:
#   python3 tools/portion-daily/make_touch_icons.py
# The plate matches icons/icon.svg. apple-touch-icon.png is opaque (iOS fills
# transparent corners with black) and full square (iOS rounds the corners).
# make_icons.py renders the same PNGs from the SVGs through Chrome, plus og.png.
from PIL import Image, ImageDraw, ImageFilter
import math, sys
S = 2048  # draw big, scale down
import os
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'portion-daily', 'icons')
def make(size, out, pad_scale=1.0):
    img = Image.new('RGB', (S, S))
    top, bot = (0x27,0x8f,0x5c), (0x15,0x5a,0x39)
    d = ImageDraw.Draw(img)
    for y in range(S):
        t = y/(S-1)
        d.line([(0,y),(S,y)], fill=tuple(round(top[i]+(bot[i]-top[i])*t) for i in range(3)))
    c = S/2
    R = 0.36*S*pad_scale     # plate rim
    r = 0.30*S*pad_scale     # food area
    # shadow
    sh = Image.new('L', (S,S), 0); ImageDraw.Draw(sh).ellipse([c-R, c-R+0.025*S, c+R, c+R+0.025*S], fill=110)
    sh = sh.filter(ImageFilter.GaussianBlur(0.03*S))
    img.paste((10,50,30), mask=sh)
    d = ImageDraw.Draw(img)
    d.ellipse([c-R,c-R,c+R,c+R], fill=(250,250,247))
    d.ellipse([c-R*0.93,c-R*0.93,c+R*0.93,c+R*0.93], fill=(236,239,233))
    # wedges: half veg (left), quarter protein (top right), quarter carbs (bottom right); PIL angles: 0=east, clockwise
    box = [c-r,c-r,c+r,c+r]
    d.pieslice(box, 90, 270, fill=(0x34,0xb8,0x64))     # veg
    d.pieslice(box, 270, 360, fill=(0xe8,0x7a,0x4c))    # protein
    d.pieslice(box, 0, 90, fill=(0xf2,0xc1,0x4e))       # carbs
    gap = 0.022*S
    w = (250,250,247)
    d.line([(c, c-r-2), (c, c+r+2)], fill=w, width=int(gap))
    d.line([(c, c), (c+r+2, c)], fill=w, width=int(gap))

    img.resize((size,size), Image.LANCZOS).save(out, optimize=True)
make(180, OUT + '/apple-touch-icon.png')
make(192, OUT + '/icon-192.png')
make(512, OUT + '/icon-512.png')
make(512, OUT + '/icon-maskable-512.png', pad_scale=0.80)
# Home screen icons under a new name (Dec 14 2026): iOS keeps an icon it has
# fetched before under the same address, so a new address makes "Add to Home
# Screen" read the plate fresh. One file per size iOS asks for.
for px in (180, 167, 152, 120):
    make(px, OUT + f'/touch-icon-plate-{px}.png')
