#!/usr/bin/env python3
"""Render the demo end card (1280x720) in the same style as the v1 cards.
Background #0a1014, title in #59a5f9 DejaVu Sans Bold, white scorecard line,
grey sub-lines. Scorecard reflects run 5: 15/20 pass, 5 partial, 0 fail.
"""
from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 720
BG = (0x0A, 0x10, 0x14)
BLUE = (0x59, 0xA5, 0xF9)
WHITE = (0xFF, 0xFF, 0xFF)
GREY = (0x9A, 0xA0, 0xA6)

FONT_DIR = "/usr/share/fonts/truetype/dejavu/"
bold = lambda s: ImageFont.truetype(FONT_DIR + "DejaVuSans-Bold.ttf", s)
plain = lambda s: ImageFont.truetype(FONT_DIR + "DejaVuSans.ttf", s)

im = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(im)


def centered(text, font, y, fill):
    box = d.textbbox((0, 0), text, font=font)
    w = box[2] - box[0]
    d.text(((W - w) / 2 - box[0], y), text, font=font, fill=fill)


centered("AdPilot", bold(96), 190, BLUE)
centered("Trap Pack: 15/20 pass \u00b7 5 partial \u00b7 0 fail \u00b7 0 leaks",
         plain(40), 300, WHITE)
centered("Full run + kill switch \u2014 all real, no edits to the agent output",
         plain(32), 360, GREY)
centered("github.com/man467/adpilot \u00b7 MIT", plain(32), 405, GREY)

im.save("/home/hatch/workspace/goals/agentware-hackathon-entry/adpilot/demo/endcard.png")
print("wrote endcard.png")
