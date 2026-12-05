"""Orthographic rendering of a textured client mesh into a flat RGBA image.

Rasteriser of Zulut30/buildbgframe (`scripts/compose.py`, `render_mesh_wind`): the mesh comes in as UnityPy's OBJ
export, each triangle is filled by barycentric weights and samples the texture at its UV (nearest texel). Added here:
a depth buffer on the axis the camera looks along, the cut under a covering mesh (the portrait over the frame) and a
2x render averaged down for smooth edges.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image

AXES = {"x": 0, "y": 1, "z": 2}
SUPERSAMPLE = 2
COPLANAR = 1e-4  # the frame's inner disk lies in the portrait's plane (Card_InPlay_Ally_mesh, 37.2)


def parse_obj(text: str) -> tuple[np.ndarray, np.ndarray, list[list[tuple[int, int]]]]:
    vertices, uvs, faces = [], [], []
    for line in text.splitlines():
        if line.startswith("v "):
            vertices.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("vt "):
            uvs.append([float(x) for x in line.split()[1:3]])
        elif line.startswith("f "):
            corners = [tuple(int(i) - 1 for i in corner.split("/")[:2]) for corner in line.split()[1:]]
            faces += [[corners[0], corners[i], corners[i + 1]] for i in range(1, len(corners) - 1)]
    return np.asarray(vertices, dtype=np.float64), np.asarray(uvs, dtype=np.float64), faces


@dataclass(frozen=True)
class View:
    """Plane `axes` seen from the remaining axis; `flip` puts the second axis's minimum at the top of the image.

    The client's in-play meshes need `axes="xz", flip=True`: a card portrait then reads upright and unmirrored.
    """

    axes: str
    flip: bool
    bounds: tuple[float, float, float, float]  # min a, min b, max a, max b in mesh units
    ppu: float  # pixels per mesh unit

    @property
    def size(self) -> tuple[int, int]:
        left, top, right, bottom = self.bounds
        return round((right - left) * self.ppu), round((bottom - top) * self.ppu)

    def project(self, vertices: np.ndarray, scale: float = 1) -> tuple[np.ndarray, np.ndarray]:
        """(pixel positions, depth) of vertices; depth grows toward the viewer."""
        first, second = AXES[self.axes[0]], AXES[self.axes[1]]
        depth_axis = 3 - first - second
        left, top, _, bottom = self.bounds
        a = (vertices[:, first] - left) * self.ppu * scale
        b = (vertices[:, second] - top if self.flip else bottom - vertices[:, second]) * self.ppu * scale
        return np.stack((a, b), axis=1), vertices[:, depth_axis]


def mesh_bounds(vertices: np.ndarray, axes: str) -> tuple[float, float, float, float]:
    first, second = AXES[axes[0]], AXES[axes[1]]
    low, high = vertices.min(axis=0), vertices.max(axis=0)
    return float(low[first]), float(low[second]), float(high[first]), float(high[second])


def rasterise(vertices, uvs, faces, texture: Image.Image | None, view: View, scale: int = 1):
    """(RGBA pixels, depth, covered) at `scale` x the view size; nearer fragments win (depth buffer)."""
    width, height = view.size[0] * scale, view.size[1] * scale
    points, depths = view.project(vertices, scale)
    pixels = np.asarray(texture.convert("RGBA")) if texture is not None else None
    layer = np.zeros((height, width, 4), dtype=np.uint8)
    depth = np.full((height, width), -np.inf)
    for face in faces:
        corners = [corner[0] for corner in face]
        triangle, heights = points[corners], depths[corners]
        left, top = np.maximum(0, np.floor(triangle.min(axis=0)).astype(int))
        right, bottom = np.minimum((width, height), np.ceil(triangle.max(axis=0)).astype(int) + 1)
        if left >= right or top >= bottom:
            continue
        basis = (triangle[1:] - triangle[0]).T
        if abs(np.linalg.det(basis)) < 1e-9:
            continue
        y, x = np.mgrid[top:bottom, left:right]
        relative = np.stack((x + 0.5 - triangle[0, 0], y + 0.5 - triangle[0, 1]), axis=-1)
        weights = relative @ np.linalg.inv(basis).T
        inside = (weights >= 0).all(axis=-1) & (weights.sum(axis=-1) <= 1)
        fragment = heights[0] + weights @ (heights[1:] - heights[0])
        patch_depth = depth[top:bottom, left:right]
        nearer = inside & (fragment > patch_depth)
        patch_depth[nearer] = fragment[nearer]
        if pixels is None:
            continue
        uv = uvs[[corner[1] for corner in face]]
        sample = uv[0] + weights @ (uv[1:] - uv[0])
        u = np.where((sample[..., 0] < 0) | (sample[..., 0] > 1), sample[..., 0] % 1, sample[..., 0])
        tex_h, tex_w = pixels.shape[:2]
        sx = np.minimum((u * tex_w).astype(int), tex_w - 1)
        sy = np.minimum(((1 - np.clip(sample[..., 1], 0, 1)) * tex_h).astype(int), tex_h - 1)
        layer[top:bottom, left:right][nearer] = pixels[sy[nearer], sx[nearer]]
    return layer, depth, np.isfinite(depth)


def render(vertices, uvs, faces, texture: Image.Image, view: View, cover: tuple | None = None) -> Image.Image:
    """The mesh as the game's camera sees it; `cover` (vertices, faces) hides what lies under that mesh."""
    layer, depth, _ = rasterise(vertices, uvs, faces, texture, view, SUPERSAMPLE)
    if cover is not None:
        cover_vertices, cover_faces = cover
        _, cover_depth, covered = rasterise(cover_vertices, None, cover_faces, None, view, SUPERSAMPLE)
        layer[covered & (depth < cover_depth + COPLANAR)] = 0
    image = Image.fromarray(layer, "RGBA").convert("RGBa").reduce(SUPERSAMPLE)
    return image.convert("RGBA")
