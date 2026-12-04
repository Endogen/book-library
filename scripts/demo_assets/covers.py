"""Angular typographic book covers drawn with Pillow (for demos and visual review)."""

import hashlib
import io
import random
from collections.abc import Callable
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

Color = tuple[int, int, int]
Palette = tuple[Color, Color, Color, Color]  # background, accent, secondary, ink
Font = ImageFont.FreeTypeFont | ImageFont.ImageFont  # ImageFont when no TrueType font is found

WIDTH, HEIGHT, SCALE = 600, 900, 2  # drawn at 2x then downsampled for anti-aliasing

PALETTES: list[Palette] = [
    ((28, 42, 68), (176, 141, 60), (110, 31, 42), (244, 236, 220)),  # navy / brass / oxblood
    ((110, 31, 42), (244, 236, 220), (27, 22, 18), (244, 236, 220)),  # oxblood / parchment
    ((31, 58, 46), (176, 141, 60), (244, 236, 220), (244, 236, 220)),  # forest / brass
    ((244, 236, 220), (110, 31, 42), (28, 42, 68), (27, 22, 18)),  # parchment / oxblood
    ((27, 22, 18), (176, 141, 60), (110, 31, 42), (244, 236, 220)),  # ink / brass
    ((222, 90, 60), (27, 22, 18), (244, 214, 160), (27, 22, 18)),  # vermilion
    ((46, 94, 110), (240, 200, 90), (22, 40, 50), (248, 244, 232)),  # teal / saffron
    ((60, 40, 90), (232, 170, 180), (30, 20, 50), (250, 240, 235)),  # aubergine / rose
    ((226, 214, 190), (31, 58, 46), (176, 141, 60), (27, 22, 18)),  # sand / forest
    ((20, 20, 24), (230, 70, 60), (245, 245, 240), (245, 245, 240)),  # black / red
    ((90, 110, 70), (244, 236, 220), (40, 54, 36), (250, 248, 236)),  # moss
    ((200, 160, 120), (60, 36, 30), (240, 225, 200), (40, 26, 22)),  # leather
]

_SERIF = [
    r"C:\Windows\Fonts\georgiab.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
]
_SANS = [
    r"C:\Windows\Fonts\arialbd.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]


def _font(candidates: list[str], size: int) -> Font:
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size)


def _luminance(color: Color) -> float:
    red, green, blue = (channel / 255 for channel in color)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def _contrast_ink(background: Color) -> Color:
    return (250, 246, 236) if _luminance(background) < 0.5 else (27, 22, 18)


def _wrap(draw: ImageDraw.ImageDraw, text: str, font: Font, width: int) -> list[str]:
    lines: list[str] = []
    current = ""
    for word in text.split():
        trial = f"{current} {word}".strip()
        if current and draw.textlength(trial, font=font) > width:
            lines.append(current)
            current = word
        else:
            current = trial
    return [*lines, current] if current else lines


def _fit_title(
    draw: ImageDraw.ImageDraw, title: str, width: int, height: int
) -> tuple[Font, list[str], int]:
    size = 112 * SCALE
    while size > 30 * SCALE:
        font = _font(_SERIF, size)
        lines = _wrap(draw, title.upper(), font, width)
        widest = max(draw.textlength(line, font=font) for line in lines)
        if len(lines) * size * 1.12 <= height and widest <= width:
            return font, lines, size
        size -= 6 * SCALE
    font = _font(_SERIF, 30 * SCALE)
    return font, _wrap(draw, title.upper(), font, width), 30 * SCALE


def _draw_title(
    draw: ImageDraw.ImageDraw, title: str, box: tuple[int, int, int, int], ink: Color
) -> int:
    left, top, right, bottom = box
    font, lines, size = _fit_title(draw, title, right - left, bottom - top)
    y = top
    for line in lines:
        draw.text((left, y), line, font=font, fill=ink)
        y += int(size * 1.12)
    return y


def _tracked_width(draw: ImageDraw.ImageDraw, text: str, font: Font, tracking: int) -> float:
    return sum(draw.textlength(char, font=font) + tracking for char in text)


def _draw_author(draw: ImageDraw.ImageDraw, authors: list[str], x: int, y: int, ink: Color) -> None:
    text = " & ".join(authors).upper()
    available = (WIDTH - 2 * 52) * SCALE
    size = 26 * SCALE
    font = _font(_SANS, size)
    while size > 14 * SCALE and _tracked_width(draw, text, font, 3 * SCALE) > available:
        size -= SCALE
        font = _font(_SANS, size)
    cursor: float = x
    for char in text:  # manual tracking for a letter-spaced look
        draw.text((cursor, y), char, font=font, fill=ink)
        cursor += draw.textlength(char, font=font) + 3 * SCALE


def _diagonal(draw: ImageDraw.ImageDraw, palette: Palette, rng: random.Random) -> Color:
    _, accent, secondary, _ = palette
    w, h = WIDTH * SCALE, HEIGHT * SCALE
    cut = rng.uniform(0.56, 0.62)
    draw.polygon([(0, 0), (w, 0), (w, int(h * cut)), (0, int(h * (cut + 0.16)))], fill=accent)
    draw.polygon(
        [
            (0, int(h * (cut + 0.16))),
            (w, int(h * cut)),
            (w, int(h * (cut + 0.04))),
            (0, int(h * (cut + 0.2))),
        ],
        fill=secondary,
    )
    return accent


def _chevrons(draw: ImageDraw.ImageDraw, palette: Palette, rng: random.Random) -> Color:
    bg, accent, secondary, _ = palette
    w, h = WIDTH * SCALE, HEIGHT * SCALE
    colors = [accent, secondary, accent, secondary, accent]
    step = int(h * 0.075)
    base = int(h * rng.uniform(0.5, 0.58))
    for i, color in enumerate(colors):
        top = base + i * step
        draw.polygon(
            [
                (0, top),
                (w // 2, top + int(h * 0.12)),
                (w, top),
                (w, top + step),
                (w // 2, top + step + int(h * 0.12)),
                (0, top + step),
            ],
            fill=color,
        )
    return bg


def _blocks(draw: ImageDraw.ImageDraw, palette: Palette, rng: random.Random) -> Color:
    bg, accent, secondary, ink = palette
    w, h = WIDTH * SCALE, HEIGHT * SCALE
    cols, rows = 6, 3
    cell_w, cell_h = w // cols, int(h * 0.1)
    for row in range(rows):
        for col in range(cols):
            if rng.random() < 0.62:
                color = rng.choice([accent, secondary, ink])
                y = int(h * 0.56) + row * cell_h
                draw.rectangle(
                    [col * cell_w, y, (col + 1) * cell_w - 6 * SCALE, y + cell_h - 6 * SCALE],
                    fill=color,
                )
    return bg


def _fan(draw: ImageDraw.ImageDraw, palette: Palette, rng: random.Random) -> Color:
    bg, accent, secondary, _ = palette
    w, h = WIDTH * SCALE, HEIGHT * SCALE
    origin = (w, h) if rng.random() < 0.5 else (0, h)
    rays = 9
    for i in range(rays):
        if i % 2:
            continue
        x0 = (w * i / (rays - 1)) if origin[0] else w - (w * i / (rays - 1))
        x1 = (w * (i + 1) / (rays - 1)) if origin[0] else w - (w * (i + 1) / (rays - 1))
        draw.polygon(
            [origin, (x0, int(h * 0.58)), (x1, int(h * 0.58))],
            fill=accent if i % 4 == 0 else secondary,
        )
    return bg


def _frame(draw: ImageDraw.ImageDraw, palette: Palette, rng: random.Random) -> Color:
    bg, accent, secondary, _ = palette
    w, h = WIDTH * SCALE, HEIGHT * SCALE
    inset = 34 * SCALE
    draw.rectangle([inset, inset, w - inset, h - inset], outline=accent, width=3 * SCALE)
    draw.rectangle(
        [inset + 14 * SCALE, inset + 14 * SCALE, w - inset - 14 * SCALE, h - inset - 14 * SCALE],
        outline=secondary,
        width=SCALE,
    )
    cx, cy, r = w // 2, int(h * 0.7), int(w * 0.26)
    draw.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=accent)
    draw.polygon(
        [(cx, cy - r // 2), (cx + r // 2, cy), (cx, cy + r // 2), (cx - r // 2, cy)], fill=secondary
    )
    return bg


_STYLES: list[Callable[[ImageDraw.ImageDraw, Palette, random.Random], Color]] = [
    _diagonal,
    _chevrons,
    _blocks,
    _fan,
    _frame,
]


def _seed(title: str, index: int) -> int:
    return int(hashlib.sha256(f"{index}:{title}".encode()).hexdigest()[:8], 16)


def make_cover(title: str, authors: list[str], index: int) -> bytes:
    """Return a 600x900 JPEG cover. Deterministic for a given (title, index)."""
    rng = random.Random(_seed(title, index))
    palette = PALETTES[index % len(PALETTES)]
    style = _STYLES[(index // 2 + rng.randint(0, 2)) % len(_STYLES)]
    bg, accent, _, ink = palette
    image = Image.new("RGB", (WIDTH * SCALE, HEIGHT * SCALE), bg)
    draw = ImageDraw.Draw(image)
    top_surface = style(draw, palette, rng)
    margin = 52 * SCALE
    title_ink = _contrast_ink(top_surface) if style in (_diagonal,) else ink
    if style in (_chevrons, _blocks, _fan, _frame):
        title_ink = _contrast_ink(bg)
    title_box = (
        margin,
        60 * SCALE if style is not _frame else 90 * SCALE,
        (WIDTH - 52) * SCALE,
        400 * SCALE,
    )
    end_y = _draw_title(draw, title, title_box, title_ink)
    rule_y = min(end_y + 14 * SCALE, 430 * SCALE)
    draw.rectangle(
        [margin, rule_y, margin + 90 * SCALE, rule_y + 4 * SCALE],
        fill=accent if style is not _diagonal else _contrast_ink(top_surface),
    )
    _draw_author(draw, authors[:2], margin, rule_y + 26 * SCALE, title_ink)
    final = image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    final.save(buffer, format="JPEG", quality=88, optimize=True)
    return buffer.getvalue()
