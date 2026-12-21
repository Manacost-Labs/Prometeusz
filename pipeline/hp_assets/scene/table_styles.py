"""Original play surfaces for the viewer. All detail is baked offline in the shared UV coordinates."""

import math
import random

import numpy as np
from PIL import Image, ImageDraw

from hp_assets.manifest import lossy_webp

WIDTH, HEIGHT = 1024, 512
CENTER = (507, 239)
STYLES = {
    "mariner": ("Mariner's compass", "Роза ветров"),
    "stargazer": ("Star atlas", "Звёздный атлас"),
    "orchard": ("Amber orchard", "Янтарный сад"),
}
# Edge, softly lit centre, inlay. The warmer map belongs to the tavern.
COLORS = {
    "mariner": (
        ((12, 49, 51), (75, 156, 142), (254, 228, 155)),
        ((8, 39, 51), (57, 134, 133), (250, 195, 106)),
    ),
    "stargazer": (
        ((33, 25, 68), (117, 129, 188), (255, 227, 183)),
        ((18, 19, 53), (89, 107, 165), (201, 230, 255)),
    ),
    "orchard": (
        ((97, 34, 22), (245, 188, 107), (255, 226, 148)),
        ((70, 20, 33), (213, 122, 76), (255, 207, 123)),
    ),
}


def substrate(style: str, phase: str, low: tuple, high: tuple) -> Image.Image:
    """Vignette, tiny fibres and highlights. No input texture or client image is opened."""
    seed = tuple(STYLES).index(style) * 2 + (phase == "combat")
    rng = np.random.default_rng(seed)
    y, x = np.indices((HEIGHT, WIDTH), dtype=np.float32)
    u, v = (x - CENTER[0]) / 510, (y - CENTER[1]) / 256
    broad = np.cos(7 * u - 5 * v) * np.sin(3 * v + 1.7 * u)
    light = 1 - .63 * u**2 - .51 * v**2 + .05 * broad + .07 * np.cos(2.4 * u + 2.8 * v)
    light -= .27 * np.exp(-((np.abs(v) - .92 + .28 * u**2) / .13) ** 2)
    if style == "orchard":
        growth = y * .21 + u * 6 + np.sin(u * 7 + .25 * v) * 1.5 + broad + 2.7 * np.sin(v * 12)
        light += .035 * np.sin(growth) + .014 * np.sin(growth * 3.2)
        light -= .043 * np.clip(np.cos(growth * .66), 0, 1) ** 12
    elif style == "stargazer":
        light += .11 * np.sin(7 * u + 8 * v + broad) * np.cos(3 * u - 5 * v)
    else:
        light += .013 * np.sin((x + y) * 1.8) * np.cos((x - y) * 1.8)
    shade = np.clip(light, 0, 1)[:, :, None]
    color = np.asarray(low, dtype=np.float32) * (1 - shade) + np.asarray(high, dtype=np.float32) * shade
    color += rng.normal(0, 2.3, (HEIGHT, WIDTH, 1)).astype(np.float32)
    return Image.fromarray(np.clip(color, 0, 255).astype(np.uint8))


def polar(center: tuple, angle: float, length: float) -> tuple[float, float]:
    return center[0] + math.cos(angle) * length, center[1] + math.sin(angle) * length


def ring(pen: ImageDraw.ImageDraw, center: tuple, radius: float, ink: tuple, opacity: int):
    x, y = center
    pen.ellipse((x - radius, y - radius, x + radius, y + radius), outline=(*ink, opacity))


def compass(pen: ImageDraw.ImageDraw, center: tuple, size: int, ink: tuple):
    for radius in (.53, .58, .77, .80):
        ring(pen, center, size * radius, ink, 61)
    for i in range(64):
        angle = math.tau * i / 64
        start = .60 if i % 4 == 0 else .69 if i % 2 == 0 else .74
        pen.line((polar(center, angle, start * size), polar(center, angle, .77 * size)), (*ink, 75))
    for i in range(8):
        angle = math.tau * i / 8
        tip = polar(center, angle, size * (.64 if i % 2 else 1))
        for sign, color in ((1, (*ink, 73)), (-1, (4, 33, 44, 58))):
            shoulder = polar(center, angle + sign * .38, .20 * size)
            pen.polygon((center, tip, shoulder), color)
            pen.line((tip, shoulder), (*ink, 91))
    for r in (3, 10, 12):
        ring(pen, center, r, ink, 115)


def mariner(pen: ImageDraw.ImageDraw, ink: tuple):
    x, y = CENTER
    for side in (-1, 1):
        for i in range(4):
            radius = 265 + 13 * i
            start = 149 if side < 0 else -31
            pen.arc((x - radius, y - radius, x + radius, y + radius), start, start + 62, (*ink, 39))
        for dy in (-142, -137, 137, 142):
            pen.line((x + side * 345, y + dy, x + side * 225, y + dy), (*ink, 69))
        for dx in (330, 383, 440):
            p = x + side * dx
            pen.line((p - 6, y, p, y - 6, p + 6, y, p, y + 6, p - 6, y), (*ink, 115))
        for a, b in ((100, 318), (340, 373), (393, 430)):
            pen.line((x + side * a, y, x + side * b, y), (*ink, 85))
        for i in range(3):
            points = [(x + side * t, y + 21 + i * 5 + 2.7 * math.sin(t / 7)) for t in range(330, 456)]
            pen.line(points, (*ink, 61))
    compass(pen, CENTER, 119, ink)


def stargazer(pen: ImageDraw.ImageDraw, ink: tuple):
    rng = random.Random(463)
    for _ in range(410):
        x, y = rng.randrange(WIDTH), rng.randrange(HEIGHT)
        if rng.random() < .08:
            for d in (1, 2, 3):
                pen.line((x, y - d, x, y + d), (*ink, 55))
                pen.line((x - d, y, x + d, y), (*ink, 38))
        pen.point((x, y), (*ink, rng.randrange(90, 225)))
    for radius in (36, 41, 58, 147, 151):
        ring(pen, CENTER, radius, ink, 55)
    for i in range(72):
        angle = math.tau * i / 72
        pen.line((polar(CENTER, angle, 132 if i % 6 == 0 else 142), polar(CENTER, angle, 147)), (*ink, 91))
    for i in range(12):
        start = polar(CENTER, math.tau * i / 12, 147)
        end = polar(CENTER, math.tau * (i + 5) / 12, 147)
        pen.line((start, end), (*ink, 28))
        ring(pen, start, 3, ink, 150)
    for i in range(4):
        angle = math.tau * i / 4
        pen.polygon([polar(CENTER, angle - .78, 8), polar(CENTER, angle, 31),
                     polar(CENTER, angle + .78, 8), CENTER], (*ink, 134))
    for side in (-1, 1):
        cluster = [(CENTER[0] + side * x, CENTER[1] + side * y)
                   for x, y in ((202, 71), (262, 1), (317, 39), (358, -15), (337, -81), (415, -35), (409, 51))]
        pen.line([*cluster, cluster[3]], (*ink, 83))
        for x, y in cluster:
            ring(pen, (x, y), 5, ink, 106)
            pen.ellipse((x - 2, y - 2, x + 2, y + 2), fill=(*ink, 231))


def orchard(pen: ImageDraw.ImageDraw, ink: tuple):
    rng = random.Random(53)
    x, y = CENTER
    for radius in (48, 52, 59, 115):
        ring(pen, CENTER, radius, ink, 63)
    for i in range(8):
        angle = math.tau * i / 8
        petal = [polar(CENTER, angle + delta, length) for delta, length in
                 ((-.07, 8), (-.34, 30), (0, 46), (.34, 30), (.07, 8))]
        pen.polygon(petal, (109, 26, 22, 43), (*ink, 98))
    for side in (-1, 1):
        for i in range(2):
            trunk = [(x + side * t, y + side * (i * 43 - 21 + 9 * math.cos(t * .038)))
                     for t in range(258, 479)]
            pen.line(trunk, (78, 19, 13, 69), 3)
            for k in range(14, 220, 23):
                stem = trunk[k]
                angle = rng.uniform(.7, 2.4) * rng.choice([-1, 1])
                end = polar(stem, angle, rng.uniform(19, 68))
                pen.line((stem, end), (85, 23, 18, 111), 2)
                for j in range(5):
                    leaf = polar(end, math.tau * j / 5 + angle, 7)
                    pen.ellipse((leaf[0] - 5, leaf[1] - 5, leaf[0] + 5, leaf[1] + 5), (255, 207, 156, 121))
                pen.ellipse((end[0] - 3, end[1] - 3, end[0] + 3, end[1] + 3), (*ink, 192))
        pen.line((x + side * 60, y, x + side * 273, y), (92, 23, 11, 126), 2)
        pen.line((x + side * 60, y - 1, x + side * 273, y - 1), (*ink, 129))


def table_bytes(style: str, phase: str) -> bytes:
    low, high, ink = COLORS[style][phase == "combat"]
    table = substrate(style, phase, low, high)
    draw = ImageDraw.Draw(table, "RGBA")
    {"mariner": mariner, "stargazer": stargazer, "orchard": orchard}[style](draw, ink)
    return lossy_webp(table, 90)
