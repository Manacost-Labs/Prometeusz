"""Particle effects of the scene (`scene/particles.json`): the ParticleSystems, their renderers and the TrailRenderers
of the prefabs `scene.toml` lists under `[effects]`, when the effect's FSM plays, stops, shows and moves them, and the
blend state of each particle material from its shader's serialized ShaderLab state.

Prototype: R5 in the task folder (`particles/scripts/ps_convert.py`, `shader_state.py`, `proto_prep.py`) and its
deterministic runtime `particles/proto/ps.js`, which reads systems in this form. Only asset data is read: typetrees of
Unity's built-in components, material properties and the shader's `m_ParsedForm` state (Blend, ZWrite, property
names); no shader program and no game code. Positions stay in Unity space, relative to the effect root (the player
places the root), like actors in `scene.json`.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import fields as dataclass_fields

import numpy as np
from PIL import Image

from hp_assets.manifest import lossy_webp
from hp_assets.scene import fsm as fsm_source
from hp_assets.scene.clips import number
from hp_assets.scene.export import MissingObject, Part, matches
from hp_assets.scene.layout import mark_pc
from hp_assets.scene.verify import PARTICLES_VERSION, SCENE_VERSION

QUALITY = 90  # lossy WebP of particle textures (R5: 59 textures 4.4 MB in the client, 0.74 MB at q90)
PART_FIELDS = {f.name for f in dataclass_fields(Part)}
EFFECT_FIELDS = PART_FIELDS | {"play", "stop", "setup", "branch", "variants", "fsm", "hold", "finish", "code",
                               "timeline"}
POSE_OPS = ("scale", "position", "move")

BLEND_FACTORS = ("Zero", "One", "DstColor", "SrcColor", "OneMinusDstColor", "SrcAlpha", "OneMinusSrcColor", "DstAlpha",
                 "OneMinusDstAlpha", "SrcAlphaSaturate", "OneMinusSrcAlpha")
# Passes that draw no colour; the first other pass of the first subshader is the one the PC client draws with.
NO_COLOR_PASSES = {"ShadowCaster", "DepthOnly", "DepthNormals", "DepthNormalsOnly", "Meta", "MotionVectors"}
# Module flags of the serialized ParticleSystem -> short name in `modules` (the R5 tables use the same names).
MODULES = {
    "ShapeModule": "shape", "EmissionModule": "emis", "SizeModule": "sizeOL", "RotationModule": "rotOL",
    "ColorModule": "colOL", "UVModule": "sheet", "VelocityModule": "velOL", "InheritVelocityModule": "inherit",
    "LifetimeByEmitterSpeedModule": "lifeBySpeed", "ForceModule": "forceOL", "ExternalForcesModule": "extForce",
    "ClampVelocityModule": "limitVel", "NoiseModule": "noise", "SizeBySpeedModule": "sizeBySpeed",
    "RotationBySpeedModule": "rotBySpeed", "ColorBySpeedModule": "colBySpeed", "CollisionModule": "collision",
    "TriggerModule": "trigger", "SubModule": "sub", "LightsModule": "lights", "TrailModule": "trails",
    "CustomDataModule": "custom",
}
NOT_EXPORTED = ("extForce", "trigger", "lights", "custom")  # none in 37.2's effects; listed in `ignored` if on
COLOR_PROPS = ("_BaseColor", "_TintColor", "_Color")  # URP particles (they keep a legacy _Color), legacy, Hero
MAIN_TEXTURES = ("_MainTex", "_BaseMap")  # URP's particle shaders name the main texture _BaseMap
# Behaviours on a particle node whose fields the system keeps (speed set at run time, render queue, played by events)
SCRIPTS = ("ParticlePlaybackSpeed", "PlayNewParticles", "SetRenderQue")


def particle_webp(image: Image.Image) -> bytes:
    """Particle textures as lossy WebP q90, the colour under transparent pixels kept (review P2h m3: with `One One`
    the shader adds it to the screen). The coding of the pool's pictures (`export.texture_webp`): a texture a particle
    shares with a mesh is one file whichever is walked first."""
    return lossy_webp(image, QUALITY)


particle_webp.quality = QUALITY  # type: ignore[attr-defined]


def vec(value: dict, axes: str = "xyz") -> list:
    return [number(value[a]) for a in axes]


def curve(value: dict | None) -> list[list]:
    """AnimationCurve keys as `[t, v, in, out]` (a weighted key adds `wm, win, wout`); normalized time 0..1."""
    keys = []
    for key in (value or {}).get("m_Curve", []):
        row = [number(key["time"]), number(key["value"]), number(key["inSlope"]), number(key["outSlope"])]
        if key.get("weightedMode"):
            row += [key["weightedMode"], number(key.get("inWeight", 0)), number(key.get("outWeight", 0))]
        keys.append(row)
    return keys


def min_max_curve(value: dict | None) -> dict | None:
    """MinMaxCurve `{m: 0 const | 1 curve | 2 two curves | 3 two consts, s: scalar, n: minScalar, c: max curve,
    d: min curve}`."""
    if value is None:
        return None
    mode = value["minMaxState"]
    result = {"m": mode, "s": number(value["scalar"]), "n": number(value.get("minScalar", 0.0))}
    if mode in (1, 2):
        result["c"] = curve(value.get("maxCurve"))
    if mode == 2:
        result["d"] = curve(value.get("minCurve"))
    return result


def color(value: dict) -> list:
    return [number(value[c]) for c in "rgba"]


def gradient(value: dict) -> dict:
    """Gradient `{c: [[t, r, g, b]], a: [[t, a]], f: 1 fixed | 0 blend}`; times 0..1 (stored as 0..65535)."""
    colors = [[number(value[f"ctime{i}"] / 65535), *color(value[f"key{i}"])[:3]]
              for i in range(value["m_NumColorKeys"])]
    alphas = [[number(value[f"atime{i}"] / 65535), number(value[f"key{i}"]["a"])]
              for i in range(value["m_NumAlphaKeys"])]
    return {"c": colors, "a": alphas, "f": 1 if value.get("m_Mode") == 1 else 0}


def min_max_gradient(value: dict) -> dict:
    """MinMaxGradient `{m: 0 color | 1 gradient | 2 two colors | 3 two gradients | 4 random color, a, b, ga, gb}`."""
    mode = value["minMaxState"]
    result = {"m": mode, "a": color(value["maxColor"]), "b": color(value["minColor"])}
    if mode in (1, 3, 4):
        result["ga"] = gradient(value["maxGradient"])
    if mode == 3:
        result["gb"] = gradient(value["minGradient"])
    return result


def largest(value: dict | None) -> float:
    """The largest value a MinMaxCurve can take (lifetimes, delays: how long an effect can last)."""
    if value is None:
        return 0.0
    if value["m"] in (1, 2):
        keys = [k[1] for k in value.get("c", [])] + [k[1] for k in value.get("d", [])]
        return float(value["s"]) * max([float(k) for k in keys if isinstance(k, int | float)] or [1.0])
    if value["m"] == 0:
        return float(value["s"])
    return max(float(value["s"]), float(value["n"]))


def _state_value(entry: dict) -> dict:
    """A SerializedShaderFloatValue: its value and, when the state reads a property (`Blend [_SrcBlend]`), its name."""
    name = entry.get("name") or ""
    return {"val": entry.get("val"), "prop": name if name and not name.startswith("<") else ""}


def shader_state(tree: dict) -> dict | None:
    """Blend, ZWrite, ZTest and Cull of the pass the client draws with, and the shader's property names, from
    `Shader.m_ParsedForm` (asset data: the ShaderLab state, not the programs). None without a parsed form."""
    form = tree.get("m_ParsedForm") or {}
    subshaders = form.get("m_SubShaders") or []
    if not subshaders:
        return None
    passes = subshaders[0].get("m_Passes", [])

    def light_mode(item: dict) -> str:
        tags = (item.get("m_State", {}).get("m_Tags") or {}).get("tags", [])
        return dict((t[0], t[1]) for t in tags).get("LightMode", "")

    drawn = next((p for p in passes if light_mode(p) not in NO_COLOR_PASSES), passes[0] if passes else None)
    if drawn is None:
        return None
    state = drawn["m_State"]
    target = state["rtBlend0"] if "rtBlend0" in state else state["rtBlend"][0]
    props = form.get("m_PropInfo", {}).get("m_Props", [])
    return {
        "shader": form.get("m_Name", ""),
        "props": [p["m_Name"] for p in props],
        # what Unity takes for a property the material does not set (a state bound to `[_SrcBlend]`)
        "defaults": {p["m_Name"]: p["m_DefValue[0]"] for p in props if "m_DefValue[0]" in p},
        "pass": state.get("m_Name", ""),
        "src": _state_value(target["srcBlend"]), "dst": _state_value(target["destBlend"]),
        "srcA": _state_value(target["srcBlendAlpha"]), "dstA": _state_value(target["destBlendAlpha"]),
        "op": _state_value(target["blendOp"]),
        "zWrite": _state_value(state["zWrite"]), "zTest": _state_value(state["zTest"]),
        "cull": _state_value(state["culling"]),
    }


def resolved(value: dict, floats: dict, defaults: dict | None = None) -> float | None:
    """A state value; one the shader reads from a material property takes the material's float, else the
    property's default in the shader."""
    if value["prop"]:
        if value["prop"] in floats:
            return floats[value["prop"]]
        if defaults and value["prop"] in defaults:
            return defaults[value["prop"]]
    return value["val"]


def factor(value: dict, floats: dict, defaults: dict | None = None) -> str | None:
    number_ = resolved(value, floats, defaults)
    if number_ is None:
        return None
    index = int(number_)
    return BLEND_FACTORS[index] if 0 <= index < len(BLEND_FACTORS) else None


def material_number(value: float | str) -> float | str:
    """A material value of the pool: a number, or "Infinity"/"NaN" as the pool writes a non-finite one."""
    return number(value) if isinstance(value, int | float) else value


def particle_material(material: dict, state: dict | None, textures: dict[str, dict]) -> dict:
    """What the particle runtime draws a material with: blend factors (the material's floats where the shader reads
    them: `Particles_Transparent` `_RgbSrcBlend`/`_RgbDstBlend`, `FX/CommonFX`), colour property and multiplier, the
    main texture (`_MainTex`, URP `_BaseMap`). The multiplier is the one R5 matched to the video (`mulFrom`):
    `_Intensity` where the shader has it, x2 for a legacy `_TintColor` on a blended shader, else x1 (`_Color`:
    `Hero/Particle/Particle Additive`; an opaque shader such as `Hero/Diffuse/Diffuse` is not a particle blend)."""
    floats, colors = material.get("floats", {}), material.get("colors", {})
    props = state["props"] if state else []
    defaults = state.get("defaults", {}) if state else {}
    color_prop = next((p for p in COLOR_PROPS if p in props and p in colors), None)
    if color_prop is None:
        color_prop = next((p for p in COLOR_PROPS if p in colors), None)
    opaque = state is not None and (factor(state["src"], floats, defaults),
                                    factor(state["dst"], floats, defaults)) == ("One", "Zero")
    if "_Intensity" in props and "_Intensity" in floats:
        multiplier, source = floats["_Intensity"], "intensity"
    elif color_prop == "_TintColor" and not opaque:
        multiplier, source = 2.0, "tintColor"
    else:
        multiplier, source = 1.0, "none"
    slots = material.get("tex", {})
    main = next((slots[slot] for slot in MAIN_TEXTURES if slot in slots), None)
    result = {
        "id": material["id"],
        "name": material["name"],
        "shader": material.get("shader"),
        "keywords": material.get("keywords", []),
        "queue": material.get("queue", -1),
        "colorProp": color_prop,
        "tint": [material_number(c) for c in colors.get(color_prop, [1.0] * 4)] if color_prop else [1.0] * 4,
        "mul": material_number(multiplier),
        "mulFrom": source,
        "tex": main["tex"] if main and "file" in textures.get(main["tex"], {}) else None,
        "texST": [number(v) for v in (*main["scale"], *main["offset"])] if main else [1.0, 1.0, 0.0, 0.0],
    }
    if not main and set(MAIN_TEXTURES) & set(material.get("emptyTex", [])):
        result["white"] = True  # the client leaves the main slot empty: Unity samples its white texture (P2i)
    if state is None:
        result["state"] = None
        return result
    result.update({
        "src": factor(state["src"], floats, defaults), "dst": factor(state["dst"], floats, defaults),
        "srcA": factor(state["srcA"], floats, defaults), "dstA": factor(state["dstA"], floats, defaults),
        "op": resolved(state["op"], floats, defaults), "zWrite": bool(resolved(state["zWrite"], floats, defaults)),
        "zTest": resolved(state["zTest"], floats, defaults), "cull": resolved(state["cull"], floats, defaults),
    })
    result["vertexColor"] = not opaque
    unset = sorted({v["prop"] for k, v in state.items() if isinstance(v, dict) and v.get("prop")
                    and v["prop"] not in floats})
    if unset:  # the shader's defaults stood in (none in 37.2)
        result["shaderDefaults"] = unset
    return result


def quat_matrix(r: list) -> np.ndarray:
    x, y, z, w = r
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def trs(p: list, r: list, s: list) -> np.ndarray:
    matrix = np.eye(4)
    matrix[:3, :3] = quat_matrix(r) * np.array(s, dtype=float)
    matrix[:3, 3] = p
    return matrix


def matrices(transforms: list[dict]) -> list[np.ndarray]:
    """Each transform relative to the effect root (the root's own transform is the player's: identity)."""
    result: list[np.ndarray] = []
    for transform in transforms:
        parent = transform["parent"]
        if parent < 0:
            result.append(np.eye(4))
        else:
            result.append(result[parent] @ trs(transform["p"], transform["r"], transform["s"]))
    return result


def matrix_quat(rotation: np.ndarray) -> list[float]:
    trace = rotation[0, 0] + rotation[1, 1] + rotation[2, 2]
    if trace > 0:
        k = 0.5 / math.sqrt(trace + 1.0)
        q = [(rotation[2, 1] - rotation[1, 2]) * k, (rotation[0, 2] - rotation[2, 0]) * k,
             (rotation[1, 0] - rotation[0, 1]) * k, 0.25 / k]
    elif rotation[0, 0] > rotation[1, 1] and rotation[0, 0] > rotation[2, 2]:
        k = 2.0 * math.sqrt(1.0 + rotation[0, 0] - rotation[1, 1] - rotation[2, 2])
        q = [0.25 * k, (rotation[0, 1] + rotation[1, 0]) / k, (rotation[0, 2] + rotation[2, 0]) / k,
             (rotation[2, 1] - rotation[1, 2]) / k]
    elif rotation[1, 1] > rotation[2, 2]:
        k = 2.0 * math.sqrt(1.0 + rotation[1, 1] - rotation[0, 0] - rotation[2, 2])
        q = [(rotation[0, 1] + rotation[1, 0]) / k, 0.25 * k, (rotation[1, 2] + rotation[2, 1]) / k,
             (rotation[0, 2] - rotation[2, 0]) / k]
    else:
        k = 2.0 * math.sqrt(1.0 + rotation[2, 2] - rotation[0, 0] - rotation[1, 1])
        q = [(rotation[0, 2] + rotation[2, 0]) / k, (rotation[1, 2] + rotation[2, 1]) / k, 0.25 * k,
             (rotation[1, 0] - rotation[0, 1]) / k]
    return q


def decompose(matrix: np.ndarray) -> dict:
    """`{p, q, s}` of a TRS matrix (a negative determinant goes to the X scale)."""
    basis = matrix[:3, :3]
    scale = np.linalg.norm(basis, axis=0)
    if np.linalg.det(basis) < 0:
        scale[0] = -scale[0]
    safe = np.where(np.abs(scale) > 1e-12, scale, 1.0)
    rotation = np.eye(3) if np.all(np.abs(scale) <= 1e-12) else basis / safe
    return {"p": [number(v) + 0.0 for v in matrix[:3, 3]], "q": [number(v) + 0.0 for v in matrix_quat(rotation)],
            "s": [number(v) + 0.0 for v in scale]}


def covers(op: dict, path: str) -> bool:
    """Whether an op on `op["node"]` reaches the node `path` (itself, or a descendant when it takes children)."""
    node = op.get("node")
    return node is not None and (node == path or (bool(op.get("children")) and path.startswith(node + "/")))


def apply_ops(transforms: list[dict], ops: list[dict]) -> list[dict]:
    """Transforms after `ops` have run to their end values: SetScale/iTweenScaleTo, local SetPosition/iTweenMoveTo,
    ActivateGameObject (R5: the shield's root is scale 0 in the prefab, 1 after its birth states)."""
    by_path = {t["path"]: i for i, t in enumerate(transforms)}
    result = [dict(t) for t in transforms]
    for op in ops:
        index = by_path.get(op.get("node", ""))
        if index is None:
            continue
        target = result[index]
        to = op.get("to")
        if op["op"] == "scale" and isinstance(to, list):
            target["s"] = [v if v is not None else old for v, old in zip(to, target["s"], strict=True)]
        elif op["op"] in ("position", "move") and isinstance(to, list) and op.get("space", 1) == 1:
            target["p"] = [v if v is not None else old for v, old in zip(to, target["p"], strict=True)]
        elif op["op"] == "active":
            target["active"] = op["value"]
    return result


def pose_at(transforms: list[dict], ops: list[dict], t: float) -> list[dict]:
    """The transforms at `t` of a run: its scale and local moves that ended by then, at their end values. A tween
    still running at `t` is not applied (in 37.2 none runs when a system starts)."""
    return apply_ops(transforms, [op for op in ops if op["op"] in POSE_OPS
                                  and op["t"] + op.get("time", 0.0) <= t + 1e-9])


class Activity:
    """Which nodes are active in the hierarchy at a time: the prefab's flags after setup, then the timeline's
    ActivateGameObject ops."""

    def __init__(self, transforms: list[dict], ops: list[dict]) -> None:
        self.parents = {t["path"]: (transforms[t["parent"]]["path"] if t["parent"] >= 0 else None)
                        for t in transforms}
        self.own = {t["path"]: bool(t.get("active", True)) for t in transforms}
        self.ops = [op for op in ops if op["op"] == "active" and "node" in op]

    def at(self, path: str, t: float) -> bool:
        own = dict(self.own)
        for op in self.ops:
            if op["t"] > t + 1e-9:
                break
            for node in own:
                if node == op["node"] or (op["children"] and node.startswith(op["node"] + "/")):
                    own[node] = op["value"]
        node: str | None = path
        while node is not None:
            if not own.get(node, True):
                return False
            node = self.parents.get(node)
        return True

    def first_active(self, path: str) -> float | None:
        """When the node is first active: 0, or the first ActivateGameObject that makes it so."""
        for t in [0.0, *(op["t"] for op in self.ops)]:
            if self.at(path, t):
                return t
        return None


class EffectReader:
    """Systems, materials and trails of one walked effect prefab."""

    def __init__(self, unity, pool, instance, shader_state_of: Callable[[object], dict | None]) -> None:
        self.unity, self.pool, self.instance = unity, pool, instance
        self.state_of = shader_state_of
        self.materials: list[dict] = []
        self._material_index: dict[str, int] = {}

    def material(self, owner, pointer) -> int:
        """Index into the effect's `materials` of a renderer's material (-1 for none); the material and its textures
        go into the scene pool, the main texture as lossy WebP (ramps and second textures stay lossless)."""
        target = self.unity.deref(owner, pointer)
        if target is None:
            return -1
        material_id = self.pool.material(target, particle_webp, MAIN_TEXTURES)
        if material_id not in self._material_index:
            entry = self.pool.entry("material", material_id)
            shader = self.unity.deref(target, self.unity.tree(target)["m_Shader"])
            state = self.state_of(shader) if shader is not None else None
            textures = {t["id"]: t for t in self.pool.textures.values()}
            self._material_index[material_id] = len(self.materials)
            self.materials.append(particle_material(entry, state, textures))
        return self._material_index[material_id]

    def mesh(self, owner, pointer) -> str | None:
        target = self.unity.deref(owner, pointer)
        return self.pool.mesh(target) if target is not None and target.type.name == "Mesh" else None

    def renderer_mesh(self, owner, pointer) -> tuple[str | None, str | None]:
        """(mesh id, node path) of a MeshRenderer or SkinnedMeshRenderer a shape emits from."""
        renderer = self.unity.deref(owner, pointer)
        if renderer is None:
            return None, None
        tree = self.unity.tree(renderer)
        node = self.instance.paths.get(renderer.path_id)
        if renderer.type.name == "SkinnedMeshRenderer":
            return self.mesh(renderer, tree.get("m_Mesh")), node
        owner_go = self.unity.deref(renderer, tree.get("m_GameObject"))
        for entry in (self.unity.tree(owner_go).get("m_Component", []) if owner_go is not None else []):
            component = self.unity.deref(owner_go, entry["component"])
            if component is not None and component.type.name == "MeshFilter":
                return self.mesh(component, self.unity.tree(component).get("m_Mesh")), node
        return None, node

    def shape(self, ps, module: dict) -> dict | None:
        if module["type"] == 6 and not (module.get("m_Mesh") or {}).get("m_PathID"):
            return None  # a mesh shape without a mesh (the glow of the next opponent's tile): emits from its origin
        radius, arc = module["radius"], module["arc"]
        result = {
            "type": module["type"], "radius": number(radius["value"]), "radiusMode": radius.get("mode", 0),
            "radiusSpread": number(radius.get("spread", 0.0)), "thick": number(module.get("radiusThickness", 1.0)),
            "arc": number(arc["value"]), "arcMode": arc.get("mode", 0), "arcSpread": number(arc.get("spread", 0.0)),
            "arcSpeed": min_max_curve(arc.get("speed")), "angle": number(module.get("angle", 25.0)),
            "length": number(module.get("length", 5.0)), "donut": number(module.get("donutRadius", 0.2)),
            "boxThickness": vec(module.get("boxThickness", {"x": 0, "y": 0, "z": 0})),
            "pos": vec(module["m_Position"]), "rot": vec(module["m_Rotation"]), "scale": vec(module["m_Scale"]),
            "randDir": number(module.get("randomDirectionAmount", 0.0)),
            "sphDir": number(module.get("sphericalDirectionAmount", 0.0)),
            "randPos": number(module.get("randomPositionAmount", 0.0)),
            "align": bool(module.get("alignToDirection", False)),
        }
        if module["type"] in (6, 13, 14):  # mesh, mesh renderer, skinned mesh renderer
            if module["type"] == 6:
                mesh, node = self.mesh(ps, module.get("m_Mesh")), None
            else:
                key = "m_MeshRenderer" if module["type"] == 13 else "m_SkinnedMeshRenderer"
                mesh, node = self.renderer_mesh(ps, module.get(key))
            result.update({"mesh": mesh, "placement": module.get("placementMode", 0),
                           "normalOffset": number(module.get("m_MeshNormalOffset", 0.0)),
                           "meshColors": bool(module.get("m_UseMeshColors", True))})
            if node is not None:
                result["meshNode"] = node
            if module.get("m_UseMeshMaterialIndex"):
                result["meshMaterial"] = module.get("m_MeshMaterialIndex", 0)
        return result

    def system(self, fx: dict, matrix: np.ndarray, ps_index: dict[int, int], planes: Callable[[dict], list]) -> dict:
        ps = self.unity.tree(fx["ps"])
        initial = ps["InitialModule"]
        on = [short for name, short in MODULES.items() if (ps.get(name) or {}).get("enabled")]
        result: dict = {
            "path": fx["path"],
            "t": fx["t"],
            "xf": decompose(matrix),
            "space": ps["moveWithTransform"],
            "scaling": ps["scalingMode"],
            "seed": None if ps["autoRandomSeed"] else ps["randomSeed"],
            "main": {
                "duration": number(ps["lengthInSec"]), "loop": bool(ps["looping"]), "prewarm": bool(ps["prewarm"]),
                "playOnAwake": bool(ps["playOnAwake"]), "simSpeed": number(ps["simulationSpeed"]),
                "stopAction": ps.get("stopAction", 0), "emitterVelocity": ps.get("emitterVelocityMode", 0),
                "delay": min_max_curve(ps["startDelay"]),
                "lifetime": min_max_curve(initial["startLifetime"]), "speed": min_max_curve(initial["startSpeed"]),
                "size": [min_max_curve(initial["startSize"]), min_max_curve(initial["startSizeY"]),
                         min_max_curve(initial["startSizeZ"])],
                "size3": bool(initial.get("size3D")),
                "rot": [min_max_curve(initial["startRotationX"]), min_max_curve(initial["startRotationY"]),
                        min_max_curve(initial["startRotation"])],
                "rot3": bool(initial.get("rotation3D")),
                "flip": number(initial.get("randomizeRotationDirection", 0.0)),
                "color": min_max_gradient(initial["startColor"]),
                "gravity": min_max_curve(initial["gravityModifier"]), "max": initial["maxNumParticles"],
            },
            "modules": on,
        }
        if ps.get("moveWithCustomTransform", {}) and (ps["moveWithCustomTransform"] or {}).get("m_PathID"):
            result["customSpace"] = self.instance.paths.get(ps["moveWithCustomTransform"]["m_PathID"])
        if ignored := [name for name in NOT_EXPORTED if name in on]:
            result["ignored"] = ignored
        result["emission"] = self.emission(ps["EmissionModule"]) if "emis" in on else None
        result["shape"] = self.shape(fx["ps"], ps["ShapeModule"]) if "shape" in on else None
        self.modules(ps, on, result, ps_index, planes)
        result["render"] = self.render(fx)
        return result

    def emission(self, module: dict) -> dict:
        result = {"rate": min_max_curve(module["rateOverTime"]), "bursts": [
            {"t": number(b["time"]), "count": min_max_curve(b["countCurve"]), "cycles": b.get("cycleCount", 1),
             "interval": number(b.get("repeatInterval", 0.01)), "p": number(b.get("probability", 1.0))}
            for b in module.get("m_Bursts", [])[: module.get("m_BurstCount", len(module.get("m_Bursts", [])))]]}
        distance = module.get("rateOverDistance")
        if distance and (distance["scalar"] or distance["minMaxState"] in (1, 2)):
            result["rateOverDistance"] = min_max_curve(distance)
        return result

    def modules(self, ps: dict, on: list[str], result: dict, ps_index: dict[int, int], planes) -> None:
        if "colOL" in on:
            result["colol"] = min_max_gradient(ps["ColorModule"]["gradient"])
        if "sizeOL" in on:
            module = ps["SizeModule"]
            separate = bool(module.get("separateAxes"))
            result["sizeol"] = {"x": min_max_curve(module["curve"]), "y": min_max_curve(module["y"]) if separate
                                else None, "z": min_max_curve(module["z"]) if separate else None, "sep": separate}
        if "rotOL" in on:
            module = ps["RotationModule"]
            separate = bool(module.get("separateAxes"))
            result["rotol"] = {"x": min_max_curve(module["x"]) if separate else None,
                               "y": min_max_curve(module["y"]) if separate else None,
                               "z": min_max_curve(module["curve"]), "sep": separate}
        if "velOL" in on:
            module = ps["VelocityModule"]
            result["vol"] = {
                "x": min_max_curve(module["x"]), "y": min_max_curve(module["y"]), "z": min_max_curve(module["z"]),
                "world": bool(module.get("inWorldSpace")), "radial": min_max_curve(module.get("radial")),
                "orbital": [min_max_curve(module.get(f"orbital{a}")) for a in "XYZ"],
                "offset": [min_max_curve(module.get(f"orbitalOffset{a}")) for a in "XYZ"],
                "speedMod": min_max_curve(module.get("speedModifier"))}
        if "forceOL" in on:
            module = ps["ForceModule"]
            result["force"] = {"x": min_max_curve(module["x"]), "y": min_max_curve(module["y"]),
                               "z": min_max_curve(module["z"]), "world": bool(module.get("inWorldSpace")),
                               "perFrame": bool(module.get("randomizePerFrame"))}
        if "limitVel" in on:
            module = ps["ClampVelocityModule"]
            separate = bool(module.get("separateAxis"))
            result["limit"] = {
                "mag": min_max_curve(module["magnitude"]), "dampen": number(module.get("dampen", 1.0)),
                "drag": min_max_curve(module.get("drag")), "sep": separate, "world": bool(module.get("inWorldSpace")),
                "dragBySize": bool(module.get("multiplyDragByParticleSize")),
                "dragByVelocity": bool(module.get("multiplyDragByParticleVelocity"))}
            if separate:
                result["limit"].update({a: min_max_curve(module[a]) for a in "xyz"})
        if "sheet" in on:
            module = ps["UVModule"]
            result["uv"] = {
                "tx": module["tilesX"], "ty": module["tilesY"], "anim": module["animationType"],
                "row": module.get("rowIndex", 0) if module.get("rowMode", 1) == 0 else -1,
                "rowMode": module.get("rowMode", 1), "frame": min_max_curve(module["frameOverTime"]),
                "start": min_max_curve(module["startFrame"]), "cycles": number(module.get("cycles", 1.0)),
                "mode": module.get("mode", 0), "timeMode": module.get("timeMode", 0),
                "fps": number(module.get("fps", 30.0)), "flipU": number(module.get("flipU", 0.0)),
                "flipV": number(module.get("flipV", 0.0))}
        if "noise" in on:
            module = ps["NoiseModule"]
            result["noise"] = {
                "strength": min_max_curve(module["strength"]), "strengthY": min_max_curve(module.get("strengthY")),
                "strengthZ": min_max_curve(module.get("strengthZ")), "sep": bool(module.get("separateAxes")),
                "freq": number(module["frequency"]), "scroll": min_max_curve(module["scrollSpeed"]),
                "damping": bool(module.get("damping")), "octaves": module.get("octaves", 1),
                "octaveMul": number(module.get("octaveMultiplier", 0.5)),
                "octaveScale": number(module.get("octaveScale", 2.0)), "quality": module.get("quality", 2),
                "position": min_max_curve(module.get("positionAmount")),
                "rotation": min_max_curve(module.get("rotationAmount")),
                "size": min_max_curve(module.get("sizeAmount"))}
        if "collision" in on:
            module = ps["CollisionModule"]
            result["collision"] = {
                "type": module["type"], "mode": module.get("collisionMode", 0), "planes": planes(module),
                "dampen": min_max_curve(module["m_Dampen"]), "bounce": min_max_curve(module["m_Bounce"]),
                "lifetimeLoss": min_max_curve(module["m_EnergyLossOnCollision"]),
                "minKill": number(module.get("minKillSpeed", 0.0)), "maxKill": number(module.get("maxKillSpeed", 1e4)),
                "radiusScale": number(module.get("radiusScale", 1.0)), "quality": module.get("quality", 0)}
        if "sub" in on:
            subs = []
            for sub in ps["SubModule"].get("subEmitters", []):
                pointer = sub.get("emitter") or {}
                if not pointer.get("m_PathID"):
                    continue  # an empty slot: Unity emits nothing for it
                target = ps_index.get(pointer.get("m_PathID", 0), -1)
                entry = {"sys": target, "type": sub.get("type", 0), "props": sub.get("properties", 0),
                         "p": number(sub.get("emitProbability", 1.0))}
                if target < 0:
                    entry["path"] = self.instance.paths.get(pointer.get("m_PathID", 0))
                subs.append(entry)
            result["subs"] = subs
        if "trails" in on:
            module = ps["TrailModule"]
            result["trails"] = {
                "mode": module.get("mode", 0), "ratio": number(module.get("ratio", 1.0)),
                "lifetime": min_max_curve(module.get("lifetime")),
                "minVertexDistance": number(module.get("minVertexDistance", 0.2)),
                "textureMode": module.get("textureMode", 0), "ribbons": module.get("ribbonCount", 1),
                "world": bool(module.get("worldSpace")), "dieWithParticles": bool(module.get("dieWithParticles", True)),
                "sizeAffectsWidth": bool(module.get("sizeAffectsWidth", True)),
                "sizeAffectsLifetime": bool(module.get("sizeAffectsLifetime")),
                "inheritColor": bool(module.get("inheritParticleColor", True)),
                "colorOverLifetime": min_max_gradient(module["colorOverLifetime"]),
                "width": min_max_curve(module.get("widthOverTrail")),
                "colorOverTrail": min_max_gradient(module["colorOverTrail"])}
        if "inherit" in on:
            module = ps["InheritVelocityModule"]
            result["inherit"] = {"mode": module.get("m_Mode", 0), "curve": min_max_curve(module.get("m_Curve"))}
        if "rotBySpeed" in on:
            module = ps["RotationBySpeedModule"]
            result["rotBySpeed"] = {"x": min_max_curve(module.get("x")), "y": min_max_curve(module.get("y")),
                                    "z": min_max_curve(module["curve"]), "sep": bool(module.get("separateAxes")),
                                    "range": vec(module.get("range", {"x": 0, "y": 1}), "xy")}
        if "sizeBySpeed" in on:
            module = ps["SizeBySpeedModule"]
            result["sizeBySpeed"] = {"x": min_max_curve(module["curve"]), "y": min_max_curve(module.get("y")),
                                     "z": min_max_curve(module.get("z")), "sep": bool(module.get("separateAxes")),
                                     "range": vec(module.get("range", {"x": 0, "y": 1}), "xy")}
        if "colBySpeed" in on:
            module = ps["ColorBySpeedModule"]
            result["colBySpeed"] = {"gradient": min_max_gradient(module["gradient"]),
                                    "range": vec(module.get("range", {"x": 0, "y": 1}), "xy")}
        if "lifeBySpeed" in on:
            module = ps["LifetimeByEmitterSpeedModule"]
            result["lifeBySpeed"] = {"curve": min_max_curve(module.get("m_Curve")),
                                     "range": vec(module.get("m_Range", {"x": 0, "y": 1}), "xy")}

    def render(self, fx: dict) -> dict:
        renderer = fx.get("renderer")
        if renderer is None:
            return {"mode": 5, "mat": -1, "enabled": False}
        tree = self.unity.tree(renderer)
        mode = tree.get("m_RenderMode", 0)
        pointers = tree.get("m_Materials", [])
        result = {
            "mode": mode, "mat": self.material(renderer, pointers[0]) if pointers else -1,
            "trailMat": self.material(renderer, pointers[1]) if len(pointers) > 1 else -1,
            "enabled": bool(tree.get("m_Enabled", 1)),
            "lengthScale": number(tree.get("m_LengthScale", 2.0)),
            "velocityScale": number(tree.get("m_VelocityScale", 0.0)),
            "cameraVelocityScale": number(tree.get("m_CameraVelocityScale", 0.0)),
            "sortMode": tree.get("m_SortMode", 0), "fudge": number(tree.get("m_SortingFudge", 0.0)),
            "order": tree.get("m_SortingOrder", 0), "layer": tree.get("m_SortingLayerID", 0),
            "align": tree.get("m_RenderAlignment", 0), "minSize": number(tree.get("m_MinParticleSize", 0.0)),
            "maxSize": number(tree.get("m_MaxParticleSize", 0.5)), "normal": number(tree.get("m_NormalDirection", 1.0)),
            "pivot": vec(tree["m_Pivot"]) if "m_Pivot" in tree else [0.0, 0.0, 0.0],
            "flip": vec(tree["m_Flip"]) if "m_Flip" in tree else [0.0, 0.0, 0.0],
            "allowRoll": bool(tree.get("m_AllowRoll", True)),
        }
        if mode == 4:
            meshes = [self.mesh(renderer, tree.get(name)) for name in ("m_Mesh", "m_Mesh1", "m_Mesh2", "m_Mesh3")]
            result["mesh"] = meshes[0]
            if any(meshes[1:]):
                result["meshes"] = [m for m in meshes if m]
                result["meshWeights"] = [number(tree.get(f"m_MeshWeighting{s}", 1.0)) for s in ("", "1", "2", "3")]
        return result

    def trail_renderer(self, fx: dict) -> dict:
        tree = self.unity.tree(fx["trail"])
        parameters = tree.get("m_Parameters", {})
        return {
            "path": fx["path"], "t": fx["t"], "shown": fx["shown"],
            "mats": [self.material(fx["trail"], m) for m in tree.get("m_Materials", [])],
            "enabled": bool(tree.get("m_Enabled", 1)), "time": number(tree.get("m_Time", 5.0)),
            "minVertexDistance": number(tree.get("m_MinVertexDistance", 0.1)),
            "emitting": bool(tree.get("m_Emitting", 1)), "autodestruct": bool(tree.get("m_Autodestruct", 0)),
            "width": curve(parameters.get("widthCurve")),
            "widthMultiplier": number(parameters.get("widthMultiplier", 1.0)),
            "color": gradient(parameters["colorGradient"]) if "colorGradient" in parameters else None,
            "alignment": parameters.get("alignment", 0), "textureMode": parameters.get("textureMode", 0),
            "cornerVertices": parameters.get("numCornerVertices", 0),
            "capVertices": parameters.get("numCapVertices", 0),
        }


def system_span(system: dict) -> float:
    """Seconds from the system's play to its last particle's death: start delay, emission, lifetime."""
    main = system["main"]
    emission = system.get("emission") or {}
    rate = emission.get("rate")
    emits = (rate is not None and largest(rate) > 0) or "rateOverDistance" in emission
    bursts = [b["t"] + max(0, (b["cycles"] or 1) - 1) * b["interval"] for b in emission.get("bursts", [])]
    emitting = float(main["duration"]) if emits else max(bursts or [0.0])
    return (largest(main["delay"]) + emitting + largest(main["lifetime"])) / speed(system)


def speed(system: dict) -> float:
    return float(system["main"]["simSpeed"]) or 1.0


def lifetime(system: dict) -> float:
    """How long a particle born last can live, in the effect's seconds."""
    return largest(system["main"]["lifetime"]) / speed(system)


def finish_times(systems: list[dict]) -> None:
    """`end` of each system that plays: when its last particle can die. A looping one emits until `stopAt`, a hidden
    one ends at `hideAt`; a sub-emitter's particles die at most one span after its parent's end."""
    for system in systems:
        start = system["playAt"]
        if start is None or system.get("subOnly"):
            system["end"] = None
            continue
        stop, hide = system.get("stopAt"), system.get("hideAt")
        if system["main"]["loop"]:
            end = None if stop is None else stop + lifetime(system)
        else:
            end = start + system_span(system)
            if stop is not None:
                end = min(end, stop + lifetime(system))
        if hide is not None:
            end = hide if end is None else min(end, hide)
        system["end"] = None if end is None else number(end)
    for _ in range(len(systems)):  # chains of sub-emitters, at most one level per pass
        for system in systems:
            if system["end"] is None:
                continue
            for sub in system.get("subs", []):
                child = systems[sub["sys"]] if 0 <= sub["sys"] < len(systems) else None
                if child is not None and child.get("subOnly"):
                    end = number(system["end"] + system_span(child))
                    if child["end"] is None or child["end"] < end:
                        child["end"] = end


TIMING = ("playAt", "stopAt", "hideAt", "playOn", "stopOn", "stopFrom", "end")


def run_timing(system: dict, run: dict, stop: dict | None, activity: Activity, entry: dict) -> dict:
    """When a system plays in one run of the FSM: `playAt`/`stopAt`/`hideAt` (seconds from the effect's start),
    `playOn`/`stopOn` (`{event, t}`: t from the stop event), whether its renderer is shown when it plays. With
    `finish`, a looping system nothing stops ends where the run does when the run ends at a state without transitions
    (the spell is done: end of round, capped damage); not when it waits for the game's event or comes back to a state
    it ran (review K3a m7: the FSM goes on)."""
    path = system["path"]
    start = None
    for t in [op["t"] for op in run["ops"] if op["op"] == "play" and covers(op, path)]:
        if activity.at(path, t):
            start = t
            break
    if start is None and system["main"]["playOnAwake"]:
        start = activity.first_active(path)
    if system.get("subOnly"):  # plays where and when its parent's particles are born or die
        start = None
    result: dict = {"playAt": start}
    stops = [op["t"] for op in run["ops"] if op["op"] == "stop" and covers(op, path)
             and start is not None and op["t"] >= start]
    result["stopAt"] = min(stops) if stops else None
    # hiding a playing system's renderer ends what it draws (end of round: Impact hides Missile_Root and the
    # looping motes of its stars)
    hides = [op["t"] for op in run["ops"] if op["op"] == "show" and not op["visible"] and covers(op, path)
             and start is not None and op["t"] > start]
    if hides:
        result["hideAt"] = min(hides)
    if stop is not None:
        event = entry["stop"]
        stop_plays = [op["t"] for op in stop["ops"] if op["op"] == "play" and covers(op, path)]
        stop_stops = [op["t"] for op in stop["ops"] if op["op"] == "stop" and covers(op, path)]
        if stop_plays and start is None:
            result["playOn"] = {"event": event, "t": min(stop_plays)}
        if stop_stops:
            result["stopOn"] = {"event": event, "t": min(stop_stops)}
    if (entry.get("finish") and system["main"]["loop"] and start is not None and result["stopAt"] is None
            and "hideAt" not in result and "stopOn" not in result and run["until"] == "none"):
        result["stopAt"], result["stopFrom"] = run["end"], "end"
    when = start if start is not None else 0.0
    shows = [op for op in run["ops"] if op["op"] == "show" and covers(op, path) and op["t"] <= when + 1e-9]
    render = system["render"]
    result["visible"] = bool(render["mode"] != 5 and render["mat"] >= 0 and (not shows or shows[-1]["visible"]))
    return result


def with_clip_ids(ops: list[dict], find: Callable[[str, dict | None], str | None]) -> list[dict]:
    """`anim` ops name the clip they play; its id goes with the op, so the clip lands in the effect's file of
    `scene/clips/` (an actor clip the effect plays on the minion: the sale, the swap). A name an earlier `addClip`
    gave a clip on the same target is that clip (the tavern refresh adds Bacon_MinionSwap_SpawnIn as SpawnAnim). An op
    whose clip the pool has not got keeps its name only."""
    added: dict[tuple, str] = {}
    for op in ops:
        target = ("node", op["node"]) if "node" in op else ("var", op.get("var"))
        if op["op"] == "addClip" and op.get("name") and op.get("clip"):
            added[(target, op["name"])] = op["clip"]
        elif op["op"] == "anim" and op.get("name"):
            clip_id = added.get((target, op["name"])) or find(op["name"], dict([target]))
            if clip_id is not None:
                op["clip"] = clip_id
    return ops


def code_plays(key: str, names: list[str], transforms: list[dict]) -> list[dict]:
    """A play op at t = 0 (`by: code`) on each node named in an effect's `code`, with its children."""
    ops = []
    for name in names:
        paths = [t["path"] for t in transforms if t["path"].rsplit("/", 1)[-1] == name]
        if not paths:
            raise MissingObject(f"effects.{key}: no node {name!r} to play by code")
        ops += [{"t": 0.0, "op": "play", "node": path, "children": True, "state": None, "by": "code"} for path in paths]
    return ops


def effect_spec(key: str, entry: dict) -> dict:
    if unknown := set(entry) - EFFECT_FIELDS - {"why"}:
        raise ValueError(f"scene.toml: unknown fields {sorted(unknown)} in effects.{key}")
    return entry


class EffectBuilder:
    """Builds `particles.json` from the `[effects]` of `scene.toml` on a SceneBuilder (its walker, pool, FSMs);
    `named` maps the clip names `scene.toml` lists to their ids (the actor's clips an FSM plays by name)."""

    def __init__(self, builder, named: dict[str, str] | None = None) -> None:
        self.builder = builder
        self.unity, self.pool = builder.unity, builder.pool
        self.named = named or {}
        self._states: dict[tuple, dict | None] = {}

    def shader_state(self, shader) -> dict | None:
        key = (shader.assets_file.name, shader.path_id)
        if key not in self._states:
            try:
                self._states[key] = shader_state(self.unity.tree(shader))
            except (KeyError, IndexError, TypeError):
                self._states[key] = None
        return self._states[key]

    def clip_finder(self, key: str, instance) -> Callable[..., str | None]:
        """The id of the clip an AnimationPlaythroughAction plays: among the clips of the node it plays on, or for
        the actor (`{var}`) the named clip; by name anywhere in the pool only as a last resort, logged once (FBX clips
        share names such as `Take 001`)."""
        on_node = {a["path"]: [c for c in [*a.get("clips", []), a.get("default")] if c] for a in instance.animations}
        logged: set[str] = set()

        def find(name: str, target: dict | None, by_name: bool = True) -> str | None:
            """`by_name` off: no last-resort search, the id goes into the op (review P2g m3)."""
            if target and "clip" in target:  # a clip an AddAnimationClip gave the target under this name
                return target["clip"]
            if target and "node" in target:
                ids = on_node.get(target["node"], [])
            else:
                ids = [self.named[name]] if name in self.named else []
            for clip_id in ids:
                clip = self.pool.entry("clip", clip_id)
                if clip is not None and clip.get("name") == name:
                    return clip_id
            found = next((c for c in self.pool.clips.values() if c.get("name") == name), None) if by_name else None
            if found is None:
                return None
            if name not in logged:
                logged.add(name)
                self.builder.log(f"  effect {key}: clip {name} found by name only ({found['length']} s)")
            return found["id"]

        return find

    def clip_lengths(self, find: Callable[..., str | None]) -> Callable[[str, dict | None], float | None]:
        """The length of the clip `find` names for an AnimationPlaythroughAction."""

        def length(name: str, target: dict | None) -> float | None:
            clip_id = find(name, target)
            return float(self.pool.entry("clip", clip_id)["length"]) if clip_id else None

        return length

    def effects(self) -> dict:
        result = {}
        for key, entry in self.builder.spec.get("effects", {}).items():
            result[key] = self.effect(key, effect_spec(key, entry))
            effect = result[key]
            plays = sum(1 for s in effect["systems"] if s["playAt"] is not None or s.get("playOn"))
            self.builder.log(f"  effect {key}: {len(effect['systems'])} systems ({plays} play), "
                             f"{len(effect['materials'])} materials, length {effect['length']} s")
        return result

    def fsm_of(self, key: str, entry: dict, instance, keys: list[str]) -> tuple[dict | None, str]:
        """The FSM that drives the effect: the one on `fsm` (a node path), else the root's, else the only one."""
        wanted = entry.get("fsm") or None
        root = instance.transforms[0]["path"]
        chosen = None
        for item_key in keys:
            path = item_key.split("|", 1)[1]
            if path == (wanted or root):
                chosen = item_key
        if chosen is None and wanted is None and len(keys) == 1:
            chosen = keys[0]
        if wanted is not None and chosen is None:
            raise MissingObject(f"effects.{key}: no FSM on {wanted}")
        if chosen is None:
            return None, ""
        return self.builder.fsms[chosen], chosen.split("|", 1)[1]

    def extend(self, key: str, entry: dict, instance, owner: str, fsm: dict, run: dict) -> dict:
        """A run with the Timelines its FSM starts (`timeline = true`; the finishers read theirs in `finishers`)."""
        if entry.get("timeline"):
            ops, _ = self.timelines(key, entry, instance, owner, fsm, run)
            return {**run, "ops": ops}
        return run

    def timelines(self, key: str, entry: dict, instance, owner: str, fsm: dict, run: dict) -> tuple[list, list]:
        """The run's ops with those of every Timeline a `TimelinePlay` starts, and (director object, its tracks, the
        time) of each."""
        from hp_assets.scene import director
        from hp_assets.scene.build import find_root, part_of

        root = find_root(self.unity, self.builder.index, part_of({k: entry[k] for k in ("prefab", "bundle")
                                                                  if k in entry}))
        states = {state["name"]: state for state in fsm["states"]}
        materials = self.builder.material_names(instance)
        active = {t["path"]: t["active"] for t in instance.transforms}
        plays = {fx["path"] for fx in instance.fx if fx["ps"] is not None}
        ops, played = list(run["ops"]), []
        for name, t in run["states"]:
            for action in states[name]["actions"]:
                if not action.get("enabled", True) or action["action"] != "TimelinePlay":
                    continue
                target = action["params"].get("gameObject")
                node = target["node"] if isinstance(target, dict) and "node" in target else owner
                playable = director.director_on(self.unity, root, instance, node)
                if playable is None:
                    raise MissingObject(f"effects.{key}: no PlayableDirector on {node}")
                tracks = director.read_tracks(self.unity, playable, instance.paths)
                ops += director.timeline_ops(
                    tracks, t, active, plays,
                    lambda clip, at: director.animator_clip(self.pool, clip, instance, at, materials))
                played.append((playable, tracks, t))
                lost = [clip["name"] for track in tracks for clip in track["clips"]
                        if track["class"] in director.ACTIVATE and clip.get("node") not in active]
                if lost:
                    self.builder.log(f"  effect {key}: control clips on nodes outside the prefab: {lost}")
        ops.sort(key=lambda op: (op["t"], op["op"] != "active"))
        # A node's renderer is as the prefab has it; the rig works out from the ops whether the node is on.
        for item in instance.nodes:
            item["visible"] = item["enabled"]
        return ops, played

    def effect(self, key: str, entry: dict) -> dict:
        from hp_assets.scene.build import find_root, part_of  # build imports this module

        # the whole prefab is walked: its FSM sits on the root, outside the subtrees `only` keeps. Animators are not
        # decoded: an effect's own (the sell coins reuse a card's controller whose curves bind nothing there) does
        # not drive particles, and the reborn spell's is in scene.json
        self.builder.guard()
        part = part_of({"root_identity": True, **{k: v for k, v in entry.items() if k in PART_FIELDS and k != "only"}})
        instance = self.builder.walker.walk(find_root(self.unity, self.builder.index, part), part)
        mark_pc(instance)
        only = tuple(entry.get("only", ()))

        def kept(path: str) -> bool:
            return not only or any(matches(name, only) for name in path.split("/"))

        # `fsm = ""`: the FSMs of the prefab are not the effect's (one system of a whole board)
        fsm_keys = [] if entry.get("fsm") == "" else self.builder.add_fsms(f"effect:{key}", instance)
        fsm, owner = self.fsm_of(key, entry, instance, fsm_keys)
        root = instance.transforms[0]["path"]
        find_clip = self.clip_finder(key, instance)
        clip_length = self.clip_lengths(find_clip)

        def exact_clip(name: str, target: dict | None) -> str | None:
            return find_clip(name, target, False)
        setup_ops: list[dict] = []
        runs: dict[str | None, tuple[dict, dict | None]] = {}
        if fsm is not None:
            states = {s["name"]: s for s in fsm["states"]}
            for name in entry.get("setup", []):
                if name not in states:
                    raise MissingObject(f"effects.{key}: FSM {fsm['name']!r} has no state {name!r}")
                setup_ops += with_clip_ids([{k: v for k, v in op.items() if k != "delay"}
                                            for op in fsm_source.state_ops(states[name], owner)], exact_clip)
            branches = {None: entry.get("branch", {})}
            branches.update({name: {**entry.get("branch", {}), **overrides}
                             for name, overrides in entry.get("variants", {}).items()})
            try:
                for name, branch in branches.items():
                    play = fsm_source.timeline(fsm, entry.get("play"), owner, branch, clip_length)
                    stop = (fsm_source.timeline(fsm, entry["stop"], owner, branch, clip_length)
                            if "stop" in entry else None)
                    for run in (play, stop):
                        with_clip_ids(run["ops"] if run else [], exact_clip)
                    play = self.extend(key, entry, instance, owner, fsm, play)
                    runs[name] = (play, stop)
            except KeyError as error:
                raise MissingObject(f"effects.{key}: {error.args[0]}") from error
        else:
            if any(field in entry for field in ("play", "stop", "setup", "variants")):
                raise MissingObject(f"effects.{key}: {entry['prefab']} has no FSM to play from")
            # no FSM: the Spell plays every system when the game starts it (impacts: R5, all at the hit)
            runs[None] = ({"ops": [{"t": 0.0, "op": "play", "node": root, "children": True, "state": None}],
                           "states": [], "end": 0.0, "waits": None, "until": "none"}, None)
        # `code`: nodes the game's code plays as the effect starts, not its FSM (QuestController plays FX_Quest_Trigger
        # with each progress): a play op at 0 with their children, in every run
        code_ops = code_plays(key, entry.get("code", []), instance.transforms)
        if code_ops:
            runs = {name: ({**run, "ops": code_ops + run["ops"]}, run_stop) for name, (run, run_stop) in runs.items()}
        # include_inactive: nodes off in the prefab that the game's code switches on before the effect starts (P2k: the
        # hero choice's Battlegrounds banner, Banner.m_bannerBaconAnomaly): an `active` op each, first in `setup`
        setup_ops = [{"op": "active", "node": t["path"], "value": True, "children": False, "by": "code"}
                     for t in instance.transforms
                     if not t["active"] and matches(t["path"].rsplit("/", 1)[-1], part.include_inactive)] + setup_ops
        transforms = apply_ops(instance.transforms, setup_ops)  # the pose at t = 0
        world = matrices(transforms)
        reader = EffectReader(self.unity, self.pool, instance, self.shader_state)
        particle_fx = [fx for fx in instance.fx if fx["ps"] is not None and kept(fx["path"])]
        ps_index = {fx["ps"].path_id: i for i, fx in enumerate(particle_fx)}
        index = {t["path"]: i for i, t in enumerate(transforms)}
        play, stop = runs[None]

        def planes(module: dict) -> list[dict]:
            found = []
            for pointer in module.get("m_Planes", []):
                path_id = (pointer or {}).get("m_PathID")
                if not path_id:
                    continue  # Unity keeps six plane slots, most empty
                path = instance.paths.get(path_id)
                if path not in index:
                    found.append({"path": None, "missing": path_id})
                    continue
                found.append(self.plane(path, index[path], transforms, world, play["ops"]))
            return found

        systems = [reader.system(fx, world[fx["t"]], ps_index, planes) for fx in particle_fx]
        scripts: dict[str, dict] = {}
        for behaviour in instance.behaviours:
            if behaviour["class"] in SCRIPTS and "fields" in behaviour:
                scripts.setdefault(behaviour["path"], {})[behaviour["class"]] = {
                    k: v for k, v in behaviour["fields"].items() if k not in ("m_Enabled", "m_Name")}
        for system in systems:
            if system["path"] in scripts:
                system["scripts"] = scripts[system["path"]]
        for system in systems:
            for sub in system.get("subs", []):
                if 0 <= sub["sys"] < len(systems):
                    systems[sub["sys"]]["subOnly"] = True
                    if sub["props"] & 1:  # SubEmitterProperties.InheritColor
                        systems[sub["sys"]]["inheritColor"] = True
        trails = [reader.trail_renderer(fx) for fx in instance.fx if fx["trail"] is not None and kept(fx["path"])]
        trail_time = max([t["time"] for t in trails] or [0.0])
        timed = {name: self.time_run(systems, run, run_stop, transforms, world, entry, trail_time)
                 for name, (run, run_stop) in runs.items()}
        main = timed.pop(None)
        for system, timing in zip(systems, main["systems"], strict=True):
            visible, planes = timing.pop("visible"), timing.pop("planes", None)
            system.update(timing)
            system["render"]["visible"] = visible
            if planes is not None:
                system["collision"]["planes"] = planes
        result = {
            "prefab": entry["prefab"], "source": instance.source, "why": entry.get("why", ""), "root": root,
            "fsm": fsm_keys, "drivenBy": owner or None, "play": play["states"][0][0] if play["states"] else None,
            "ops": play["ops"], "states": play["states"], "fsmEnd": play["end"], "waits": play["waits"],
            "runLength": main["length"],
            "length": number(max([main["length"], *(v["length"] for v in timed.values())])),
            "span": number(max([main["span"], *(v["span"] for v in timed.values())])),
            "transforms": transforms, "systems": systems, "materials": reader.materials,
        }
        if setup_ops:
            result["setup"] = setup_ops
        if stop is not None:
            result.update(stopEvent=entry["stop"], stopOps=stop["ops"], stopStates=stop["states"], tail=main["tail"])
        for flag in ("hold", "finish"):
            if entry.get(flag):
                result[flag] = True
        if timed:
            # other branches of the same FSM (the end-of-round stars by the tested tag, capped damage): their ops and
            # each system's timing in that run; `xf` only where the pose at its playAt differs
            result["variants"] = {}
            for name, variant in timed.items():
                run, _ = runs[name]
                entries = []
                for system, timing in zip(systems, variant["systems"], strict=True):
                    item = {k: v for k, v in timing.items() if v is not None or k in ("playAt", "end")}
                    planes = (system.get("collision") or {}).get("planes")
                    for field, same in (("xf", system["xf"]), ("planes", planes)):
                        if item.get(field) == same:
                            item.pop(field, None)
                    entries.append(item)
                result["variants"][name] = {"ops": run["ops"], "states": run["states"], "end": run["end"],
                                            "waits": run["waits"], "length": variant["length"],
                                            "span": variant["span"], "systems": entries}
                if variant.get("tail") is not None:
                    result["variants"][name]["tail"] = variant["tail"]
        if trails:
            result["trailRenderers"] = trails
        data = instance.json()
        for name in ("nodes", "sprites", "animations", "behaviours", "lights"):
            # behaviours: those whose fields are kept (Spell, SpellState: the clips a state plays; particle scripts)
            items = [item for item in data.get(name, []) if kept(item["path"])
                     and (name != "behaviours" or "fields" in item)]
            if items:
                result[name] = items
        return result

    def time_run(self, systems: list[dict], run: dict, stop: dict | None, transforms: list[dict],
                 world: list[np.ndarray], entry: dict, trail_time: float) -> dict:
        """Every system's timing in one run, with `end`, and its pose at its `playAt` (`xf`, collision planes): the
        run's scale and local moves that ended by then at their end values (the shield's container is back at 1 when
        its shards play). The run's `length` (last particle), `span` (meshes, clips and trails: the FSM's end plus
        the longest trail) and `tail` (after the stop event)."""
        activity = Activity(transforms, run["ops"])
        timings = [run_timing(system, run, stop, activity, entry) for system in systems]
        copies = [{**{k: v for k, v in system.items() if k not in TIMING}, **timing}
                  for system, timing in zip(systems, timings, strict=True)]
        finish_times(copies)
        poses: dict[float, tuple[list[dict], list[np.ndarray]]] = {}
        for system, timing, copy in zip(systems, timings, copies, strict=True):
            timing["end"] = copy["end"]
            start = timing["playAt"]
            if start is None:
                timing["xf"] = system["xf"]
                if system.get("collision"):
                    timing["planes"] = system["collision"]["planes"]
                continue
            if start not in poses:
                posed = pose_at(transforms, run["ops"], start)
                poses[start] = (posed, matrices(posed))
            posed, posed_world = poses[start]
            timing["xf"] = decompose(posed_world[system["t"]])
            if system.get("collision"):
                timing["planes"] = [self.plane(p["path"], p["t"], posed, posed_world, run["ops"])
                                    if p.get("path") else p for p in system["collision"]["planes"]]
        ends = [t["end"] for t in timings if t["end"] is not None]
        length = number(max(ends or [0.0]))
        result = {"systems": timings, "length": length,
                  "span": number(max(length, run["end"] + (trail_time if trail_time else 0.0)))}
        if stop is not None:
            tails = [t["playOn"]["t"] + system_span(s) for s, t in zip(systems, timings, strict=True)
                     if t.get("playOn")]
            tails += [t["stopOn"]["t"] + lifetime(s) for s, t in zip(systems, timings, strict=True)
                      if t.get("stopOn") and not t.get("playOn")]
            result["tail"] = number(max(tails or [0.0]))
        if entry.get("timeline"):
            self.timed_by_nodes(systems, result, run, activity)
        return result

    def timed_by_nodes(self, systems: list[dict], result: dict, run: dict, activity: Activity) -> None:
        """Under a Timeline a system goes with its node: `hideAt` where an `active` op switches the node or a parent
        off. The run then spans its systems and clips, not the wait of its FSM."""
        times = sorted({op["t"] for op in activity.ops})
        for system, timing in zip(systems, result["systems"], strict=True):
            start = timing["playAt"]
            if start is None:
                continue
            off = next((t for t in times if t > start and not activity.at(system["path"], t)), None)
            if off is not None and (timing.get("hideAt") is None or off < timing["hideAt"]):
                timing["hideAt"] = off
                timing["end"] = off if timing["end"] is None else min(timing["end"], off)
        ends = [timing["end"] for timing in result["systems"] if timing["end"] is not None]
        clips = [op["t"] + self.pool.entry("clip", op["clip"])["length"] / op.get("speed", 1)
                 for op in run["ops"] if op["op"] == "anim" and op.get("clip")]
        result["length"] = number(max(ends or [0.0]))
        result["span"] = number(max([result["length"], *clips]))

    def plane(self, path: str, t: int, transforms: list[dict], world: list[np.ndarray], ops: list[dict]) -> dict:
        """A collision plane: position and normal (its transform's Y) in effect space, and the FSM move that carries
        it (R5: the death's plane goes to local (0, -1, 0) over 1.5 s after 1.5 s): `dy`, `delay`, `dt` as ps.js
        reads them."""
        matrix = world[t]
        normal = matrix[:3, 1] / (np.linalg.norm(matrix[:3, 1]) or 1.0)
        position = [number(v) + 0.0 for v in matrix[:3, 3]]
        result = {"path": path, "t": t, "p": position, "n": [number(v) + 0.0 for v in normal], "y": position[1]}
        move = next((op for op in ops if op["op"] == "move" and op.get("node") == path), None)
        if move is not None:
            result["move"] = {k: move[k] for k in ("t", "to", "space", "time", "ease") if k in move}
            if isinstance(move.get("to"), list) and None not in move["to"]:
                parent = transforms[t]["parent"]
                base = world[parent] if parent >= 0 else np.eye(4)
                target = (base @ np.array([*move["to"], 1.0]))[:3] if move.get("space", 1) == 1 \
                    else np.array(move["to"], dtype=float)
                result.update(dy=number(float(target[1]) - position[1]) + 0.0, delay=move["t"],
                              dt=move.get("time", 0.0))
        return result


def link_instances(groups: list[dict], effects: dict) -> None:
    """`particles` of boards, actors and spells: each ParticleSystem path as `{path}`, with `{effect, system}` when an
    effect of `particles.json` exports it (same prefab, same path)."""
    exported: dict[tuple[str, str], tuple[str, int]] = {}
    for key, effect in effects.items():
        for index, system in enumerate(effect["systems"]):
            exported.setdefault((effect["prefab"], system["path"]), (key, index))
    for group in groups:
        for instance in group.values():
            if not instance.get("particles"):
                continue
            prefabs = instance["prefab"].split("+")
            linked = []
            for path in instance["particles"]:
                entry: dict = {"path": path}
                found = next((exported[(p, path)] for p in prefabs if (p, path) in exported), None)
                if found is not None:
                    entry.update(effect=found[0], system=found[1])
                linked.append(entry)
            instance["particles"] = linked


SUPER_CLASSES = ("SuperSpell", "OverrideCustomSpawnSpell")
SUPER_FIELDS = {"prefab", "cards", "why"}
# SuperSpell info blocks -> the key in `supers`: where the spell puts which prefab, and when
SUPER_PARTS = {"start": "m_StartInfo", "missile": "m_MissileInfo", "impact": "m_ImpactInfo",
               "friendlyArea": "m_FriendlyAreaEffectInfo", "opponentArea": "m_OpponentAreaEffectInfo"}


def prefab_label(value) -> str | None:
    """The prefab name of a field `fields` turned into `{ref: "<bundle>:<name>"}`."""
    if isinstance(value, dict) and isinstance(value.get("ref"), str):
        return value["ref"].split(":", 1)[-1]
    return None


def span(info: dict, low: str, high: str) -> list[float] | None:
    """[min, max] of two number fields, or None when both are 0 or missing."""
    values = [info.get(low), info.get(high)]
    if not all(isinstance(v, int | float) for v in values) or not any(values):
        return None
    return [number(float(v)) for v in values]


def super_json(entry: dict, behaviour: dict, source: str, effects: dict) -> dict:
    """A SuperSpell (the spell a tavern action's CardDef names, `m_SubSpellEffectDefs`): the prefab each part spawns,
    as an effect key of particles.json where one exports it, and the part's delays. `location` is the client's
    SpellLocation enum by number (its names are code)."""
    by_prefab: dict[str, str] = {}
    for effect_key, effect in sorted(effects.items()):
        by_prefab.setdefault(effect["prefab"], effect_key)
    fields = behaviour["fields"]
    result: dict = {"prefab": entry["prefab"], "source": source, "class": behaviour["class"],
                    "cards": list(entry.get("cards", [])), "why": entry.get("why", "")}
    for name, field in SUPER_PARTS.items():
        info = fields.get(field) or {}
        prefab = prefab_label(info.get("m_Prefab"))
        if not info.get("m_Enabled") and prefab is None:
            continue
        part: dict = {"enabled": bool(info.get("m_Enabled")), "prefab": prefab,
                      "effect": by_prefab.get(prefab) if prefab else None}
        for out, field_name in (("location", "m_Location"), ("parentToLocation", "m_SetParentToLocation"),
                                ("useSuperSpellLocation", "m_UseSuperSpellLocation"),
                                ("deathAfterAllMissiles", "m_DeathAfterAllMissilesFire"),
                                ("ease", "m_PathEaseType"), ("targetHeightOffset", "m_TargetHeightOffset")):
            if field_name in info:
                value = info[field_name]
                part[out] = bool(value) if out in ("parentToLocation", "useSuperSpellLocation",
                                                  "deathAfterAllMissiles") else value
        for out, (low, high) in (("spawnDelay", ("m_SpawnDelaySecMin", "m_SpawnDelaySecMax")),
                                 ("gameDelay", ("m_GameDelaySecMin", "m_GameDelaySecMax")),
                                 ("pathDuration", ("m_PathDurationMin", "m_PathDurationMax")),
                                 ("centerHeight", ("m_CenterPointHeightMin", "m_CenterPointHeightMax"))):
            if (value := span(info, low, high)) is not None:
                part[out] = value
        result[name] = part
    action = fields.get("m_ActionInfo") or {}
    if (delay := span(action, "m_StartDelayMin", "m_StartDelayMax")) is not None:
        result["startDelay"] = delay
    if (spawn := prefab_label(fields.get("m_CustomSpawnSpell"))) is not None:
        result["customSpawn"] = {"prefab": spawn, "effect": by_prefab.get(spawn)}
    return result


def supers_json(builder, effects: dict) -> dict:
    """`supers` of particles.json: the `[supers]` of scene.toml, each read from its SuperSpell behaviour."""
    from hp_assets.scene.build import find_root, part_of  # build imports this module

    result = {}
    for key, entry in builder.spec.get("supers", {}).items():
        if unknown := set(entry) - SUPER_FIELDS:
            raise ValueError(f"scene.toml: unknown fields {sorted(unknown)} in supers.{key}")
        builder.guard()
        part = part_of({"root_identity": True, "render": False, "prefab": entry["prefab"]})
        instance = builder.walker.walk(find_root(builder.unity, builder.index, part), part)
        behaviour = next((b for b in instance.behaviours if b["class"] in SUPER_CLASSES and "fields" in b), None)
        if behaviour is None:
            raise MissingObject(f"supers.{key}: {entry['prefab']} has no {' or '.join(SUPER_CLASSES)}")
        result[key] = super_json(entry, behaviour, instance.source, effects)
        builder.log(f"  super {key}: " + ", ".join(f"{name} {part.get('effect') or part.get('prefab')}"
                                                   for name, part in result[key].items()
                                                   if isinstance(part, dict) and part.get("prefab")))
    return result


def particles_json(builder, named: dict[str, str] | None = None) -> dict:
    """The `particles.json` document of a SceneBuilder whose boards, actors, spells and named clips are read."""
    effects = EffectBuilder(builder, named).effects()
    return {"version": PARTICLES_VERSION, "sceneVersion": SCENE_VERSION, "space": "unity", "effects": effects,
            "supers": supers_json(builder, effects)}
