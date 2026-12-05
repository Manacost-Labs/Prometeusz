"""Portrait mask from the transparent aperture of a minion frame.

Technique of Zulut30/buildbgframe (`scripts/compose.mjs` `frameAperture`, `scripts/compose.py` `portrait_mask`): fill
from the centre over pixels whose alpha is at most 145, then grow the hole two pixels so the art runs under the frame's
antialiased rim.
"""

from __future__ import annotations

from PIL import Image, ImageDraw, ImageFilter

ALPHA_THRESHOLD = 145
GROW = 2


class ApertureError(ValueError):
    pass


def portrait_mask(frame: Image.Image, seed: tuple[int, int] | None = None, grow: int = GROW) -> Image.Image:
    """White RGBA image whose alpha is 255 inside the aperture (grown by `grow` px) and 0 elsewhere."""
    alpha = frame.convert("RGBA").getchannel("A")
    seed = seed or (frame.width // 2, frame.height // 2)
    if alpha.getpixel(seed) > ALPHA_THRESHOLD:
        raise ApertureError(f"the frame is opaque at the seed {seed}")
    solid = alpha.point(lambda value: 255 if value > ALPHA_THRESHOLD else 0)
    ImageDraw.floodfill(solid, seed, 128)
    hole = solid.point(lambda value: 255 if value == 128 else 0)
    left, top, right, bottom = hole.getbbox()
    if left == 0 or top == 0 or right == frame.width or bottom == frame.height:
        raise ApertureError("the aperture reaches the image edge: the frame does not enclose the portrait")
    if grow:
        hole = hole.filter(ImageFilter.MaxFilter(2 * grow + 1))
    mask = Image.new("RGBA", frame.size, (255, 255, 255, 0))
    mask.putalpha(hole)
    return mask
