"""Dominant colour extraction (used to derive a book's ``spine_color`` from its cover)."""

import colorsys
import io

from PIL import Image

_SAMPLE = 64
_PALETTE_SIZE = 8
_MIN_LIGHTNESS = 0.12
_MAX_LIGHTNESS = 0.9


def _candidates(image: Image.Image) -> list[tuple[int, tuple[int, int, int]]]:
    quantised = image.quantize(colors=_PALETTE_SIZE, method=Image.Quantize.MEDIANCUT)
    palette = quantised.getpalette() or []
    counted = quantised.getcolors() or []
    return [
        (count, (palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2]))
        for count, index in counted
        if isinstance(index, int)  # a palette image counts palette indices
    ]


def _score(count: int, rgb: tuple[int, int, int]) -> float:
    _, lightness, saturation = colorsys.rgb_to_hls(*(channel / 255 for channel in rgb))
    if not _MIN_LIGHTNESS <= lightness <= _MAX_LIGHTNESS:
        return 0.0
    return count * (0.25 + saturation)


def dominant_color_hex(data: bytes) -> str:
    """Most prominent saturated colour (near-black/white are de-emphasised) as ``#rrggbb``."""
    image = Image.open(io.BytesIO(data)).convert("RGB")
    image.thumbnail((_SAMPLE, _SAMPLE))
    candidates = _candidates(image)
    best = max(candidates, key=lambda item: (_score(*item), item[0]))
    red, green, blue = best[1]
    return f"#{red:02x}{green:02x}{blue:02x}"
