"""Layout of the Battlegrounds board: game camera, light, zones and bones from the client's prefabs, and the layout
rules the client keeps in code (slot spacing, hand fan, leaderboard tiles) as constants marked "code 37.2".

Zones come from `BoardStandardGame/ZoneMgr` with the PC values of each node's `TransformOverride` (screen category 4;
1 is the phone). Numbers that only the game's code holds were read from the client assemblies' metadata and
constants (R3D, research-3d.md section 2) with the owner's permission; no code is copied, the rules are restated.
"""

from __future__ import annotations

import numpy as np

from hp_assets.model import trs_matrix
from hp_assets.scene.export import Instance, MissingObject, column_major, rounded, vector

PC_SCREEN = 4  # TransformOverride.m_screenCategory: 4 = PC, 1 = phone
SCALARS = (int, float, str, bool)

# The game's code, client 37.2.0.258741 (R3D section 2). The player recomputes these when the client changes them.
CODE_BUILD = "37.2.0.258741"
CODE = {
    "build": CODE_BUILD,
    "source": "code of the client 37.2.0.258741 (research-3d.md section 2); not in the client's data",
    "playZone": {
        "slotWidth": "world width of the zone's BoxCollider (size.x * zone world scale.x) / m_MaxSlots",
        "slotCenterX": "zone collider world centre x - n * w / 2 + w / 2 + i * w, for card i of n",
        "slotCenterYZ": "the zone collider's world centre",
        "cardScale": "the zone's world scale; rotation: the zone's rotation",
        "transitionTime": 1.0,
        "transitionEase": "easeOutExpo",
        "note": "iTween MoveTo/ScaleTo/RotateTo without an ease type: the library default easeOutExpo, time 1 s",
    },
    "hand": {
        "scale": 0.62,
        "scaleY": 0.125,
        "opponentScale": 0.682,
        "angleOfCards": 40.0,
        "animateTime": 0.35,
        "tiltZLeft": 352.5,
        "tiltZRight": 3.0,
        "mouseOverScale": 1.5,
        "driftAmount": 0.08,
        "arc": "z offset grows with the square of the distance from the middle card, divided by 6 * n",
    },
    "leaderboard": {
        "tileScale": 1.75,
        "spacing": [-1.5, -3.4],
        "offsets": [0.15, 0.2, -0.08],
        "tilePrefab": "PlayerLeaderboardTeamSolo",
        "tileActor": "leaderboard.tile",
    },
    "heroFrame": {"offset": [0.0, 0.1, 0.0], "attachTo": "the hero actor's Mesh node (CustomHeroFrameBehaviour)"},
    "spells": "keyword spells attach to the actor root, keeping their prefab-local transform (Actor.LoadSpell)",
    "attack": {
        "windfuryReminderWait": 1.2,
        "stateFallback": 1.0,
        "proposedImpactPointScalar": 0.5,
        "impactPoint": "fraction of the way to the target from m_ImpactStagingPoint and m_SourceImpactOffset",
    },
    "history": {
        "build": "37.2.2.260747",
        "tiles": {"played": "std.history.card", "attack": "std.history.attack", "trigger": "std.history.trigger",
                  "fatigue": "std.history.card", "burned": "std.history.card"},
        "scale": "bones.HistoryManager world.s, on the tile's actor; no rotation",
        "top": "the world place of the tile's root: bones.HistoryManager world.p + collider.center + (0, topY, "
               "collider.size.z / 2 / world.s.z)",
        "topY": -0.32,
        "colliders": "boards.standard colliders of the node HistoryManager: the first is the column, the second the "
                     "shorter one while an anomaly's medallion is shown",
        "tileLength": "the world z size of the tile's collider (RootObject/Mesh/Collider)",
        "gap": 0.15,
        "order": "the newest tile on top: z = top.z - d, a half tile (attack, trigger) z = top.z - d + its length / 2; "
                 "then d += its length + gap",
        "fit": "the oldest tile goes at once, without motion, while the lengths and the gaps between them are longer "
               "than collider.size.z * world.s.z",
        "enterX": -20.0,
        "moveTime": 1.0,
        "moveEase": "easeOutExpo",
        "friendlyColor": [0.6509, 0.6705, 0.9843, 1.0],
        "opponentColor": [0.7137, 0.2, 0.1333, 1.0],
        "color": "_Color of the mesh's material 0 = the side's colour * the board's m_HistoryTileColor; every other "
                 "material of the tile but the shadow = m_HistoryTileColor",
        "when": "the tile comes when its block has ended, with all its effects shown",
    },
    "signature": {
        "build": "37.2.2.260747",
        "when": "the card's PREMIUM is 3 and signature.json lists it; else a premium 3 card wears the golden actor",
        "classColor": "_Color of material m_premiumRibbon of m_cardMesh (golden cards too); two classes: "
                      "_EnableDualClass 1, _Color the first, _SecondColor the second",
        "classColors": {
            "NEUTRAL": [0.7, 0.7, 0.7], "DEATHKNIGHT": [0.0667, 0.5294, 0.5843],
            "DEMONHUNTER": [0.0902, 0.2275, 0.1961], "DRUID": [0.42, 0.29, 0.14],
            "HUNTER": [0.26, 0.54, 0.18], "MAGE": [0.44, 0.48, 0.69],
            "PALADIN": [0.71, 0.49, 0.2], "PRIEST": [1.0, 1.0, 1.0], "ROGUE": [0.23, 0.23, 0.23],
            "SHAMAN": [0.0, 0.32, 0.71], "WARLOCK": [0.33, 0.2, 0.4], "WARRIOR": [0.43, 0.14, 0.14],
        },
        "locationClassColors": {
            "NEUTRAL": [0.7, 0.7, 0.7], "DEATHKNIGHT": [0.07, 0.53, 0.58], "DEMONHUNTER": [0.1406, 0.3773, 0.3247],
            "DRUID": [0.3301, 0.2281, 0.1105], "HUNTER": [0.1492, 0.3679, 0.0885], "MAGE": [0.3037, 0.5386, 0.8584],
            "PALADIN": [0.6792, 0.4239, 0.0865], "PRIEST": [0.8207, 0.8207, 0.8207], "ROGUE": [0.1981, 0.1981, 0.1981],
            "SHAMAN": [0.0, 0.2101, 0.5377], "WARLOCK": [0.3967, 0.1721, 0.5], "WARRIOR": [0.5566, 0.1128, 0.1762],
        },
        "rarityGem": "one of m_gemMeshCommon (FREE too), Rare, Epic, Legendary; its _tint is gemTint for every rarity. "
                     "Frame 1 has one gem: the usual texture offset and tint by the rarity",
        "gemTint": [0.549, 0.549, 0.549],
        "text": "frame 1: always shown. The others, by events of the actor's FSM on RootObject: in the hand Text_Off; "
                "the hovered card Text_On, then after textDelay Text_Transition_Off; the big card and the mulligan "
                "with the text (the big card's goes after textDelay). A minion without text takes the _NoPower events",
        "textDelay": 4.0,
        "textDelayDiscover": 3.0,
    },
    "ambient": "tavern <-> combat: the skin's m_AmbientColor, after m_AmbientTransitionDelay, over "
               "m_AmbientTransitionTime",
}


def quaternion(rotation: np.ndarray) -> list[float]:
    """Unit quaternion (x, y, z, w) of a 3x3 rotation matrix."""
    m = rotation
    trace = m[0, 0] + m[1, 1] + m[2, 2]
    if trace > 0:
        s = 2 * np.sqrt(trace + 1)
        q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = 2 * np.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2])
        q = [s / 4, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s, (m[2, 1] - m[1, 2]) / s]
    elif m[1, 1] > m[2, 2]:
        s = 2 * np.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2])
        q = [(m[0, 1] + m[1, 0]) / s, s / 4, (m[1, 2] + m[2, 1]) / s, (m[0, 2] - m[2, 0]) / s]
    else:
        s = 2 * np.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1])
        q = [(m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, s / 4, (m[1, 0] - m[0, 1]) / s]
    q = np.array(q) * (1 if q[3] >= 0 else -1)
    return rounded(q / np.linalg.norm(q))


def decompose(matrix: np.ndarray) -> dict:
    """World position, rotation (x, y, z, w) and lossy scale of a TRS matrix without shear."""
    scale = np.linalg.norm(matrix[:3, :3], axis=0)
    return {"p": rounded(matrix[:3, 3]), "r": quaternion(matrix[:3, :3] / scale), "s": rounded(scale)}


def pc_overrides(instance: Instance) -> dict[str, dict]:
    """Node path -> the PC local transform its TransformOverride sets."""
    result = {}
    for behaviour in instance.behaviours:
        if behaviour["class"] != "TransformOverride":
            continue
        fields = behaviour.get("fields") or {}
        screens = fields.get("m_screenCategory", [])
        if PC_SCREEN not in screens:
            continue
        at = screens.index(PC_SCREEN)
        result[behaviour["path"]] = {
            "m_LocalPosition": fields["m_localPosition"][at],
            "m_LocalRotation": fields["m_localRotation"][at],
            "m_LocalScale": fields["m_localScale"][at],
        }
    return result


def mark_pc(instance: Instance) -> None:
    """`pc` {p, r, s} on every transform whose TransformOverride has another place for a PC than the prefab saved (some
    prefabs were saved in the phone's view: Card_Play_Weapon's gems). The saved p, r, s stay as they are."""
    overrides = pc_overrides(instance)
    for transform in instance.transforms:
        local = overrides.get(transform["path"])
        if local is None:
            continue
        place = {"p": vector(local["m_LocalPosition"]), "r": vector(local["m_LocalRotation"], "xyzw"),
                 "s": vector(local["m_LocalScale"])}
        if any(abs(a - b) > 1e-5 for key, value in place.items()
               for a, b in zip(value, transform[key], strict=True)):
            transform["pc"] = place


def world_matrices(instance: Instance, overrides: dict[str, dict]) -> list[np.ndarray]:
    """World matrix of every transform (the prefab root included), PC overrides applied."""
    result: list[np.ndarray] = []
    for transform in instance.transforms:
        local = overrides.get(transform["path"]) or {
            "m_LocalPosition": dict(zip("xyz", transform["p"], strict=True)),
            "m_LocalRotation": dict(zip("xyzw", transform["r"], strict=True)),
            "m_LocalScale": dict(zip("xyz", transform["s"], strict=True)),
        }
        matrix = trs_matrix(local)
        result.append(result[transform["parent"]] @ matrix if transform["parent"] >= 0 else matrix)
    return result


def plain_fields(fields: dict | None) -> dict:
    """Scalars, scalar lists and node references of a behaviour (the zone settings)."""
    result = {}
    for key, value in (fields or {}).items():
        if key in ("m_Enabled", "m_Name"):
            continue
        scalar_list = isinstance(value, list) and all(isinstance(v, SCALARS) for v in value)
        vector = isinstance(value, dict) and set(value) <= {"x", "y", "z", "w", "r", "g", "b", "a"}
        node = isinstance(value, dict) and "node" in value
        if isinstance(value, SCALARS) or scalar_list or vector or node:
            result[key] = value
    return result


def place(instance: Instance, worlds: list[np.ndarray], index: int, overrides: dict) -> dict:
    transform = instance.transforms[index]
    local = overrides.get(transform["path"])
    entry = {
        "path": transform["path"],
        "world": decompose(worlds[index]),
        "m": column_major(worlds[index]),
        "active": transform["active"],
    }
    if local:
        entry["local"] = {"p": rounded(local["m_LocalPosition"][a] for a in "xyz"),
                          "r": rounded(local["m_LocalRotation"][a] for a in "xyzw"),
                          "s": rounded(local["m_LocalScale"][a] for a in "xyz"), "from": "TransformOverride PC"}
    else:
        entry["local"] = {"p": transform["p"], "r": transform["r"], "s": transform["s"]}
    return entry


def zones_json(instance: Instance, root_name: str, zone_parent: str) -> tuple[dict, list[np.ndarray], dict]:
    overrides = pc_overrides(instance)
    worlds = world_matrices(instance, overrides)
    prefix = f"{root_name}/{zone_parent}/"
    behaviours: dict[str, list[dict]] = {}
    for behaviour in instance.behaviours:
        behaviours.setdefault(behaviour["path"], []).append(behaviour)
    colliders = {c["path"]: c for c in instance.colliders}
    zones = {}
    for index, transform in enumerate(instance.transforms):
        path = transform["path"]
        if not path.startswith(prefix) or "/" in path[len(prefix):]:
            continue
        entry = place(instance, worlds, index, overrides)
        zone = next((b for b in behaviours.get(path, []) if b["class"].startswith("Zone")), None)
        if zone is not None:
            entry["class"] = zone["class"]
            entry["fields"] = plain_fields(zone.get("fields"))
        if path in colliders:
            collider = colliders[path]
            centre = worlds[index] @ np.array([*collider["center"], 1.0])
            size = np.abs(np.array(collider["size"]) * np.linalg.norm(worlds[index][:3, :3], axis=0))
            entry["collider"] = {"center": collider["center"], "size": collider["size"],
                                 "worldCenter": rounded(centre[:3]), "worldSize": rounded(size)}
            if zone is not None and zone["class"] == "ZonePlay" and entry["fields"].get("m_MaxSlots"):
                entry["slotWidth"] = round(float(size[0]) / entry["fields"]["m_MaxSlots"], 6)
        zones[path[len(prefix):]] = entry
    return zones, worlds, overrides


def bones_json(instance: Instance, worlds: list[np.ndarray], overrides: dict, names: list[str]) -> dict:
    found = {}
    for index, transform in enumerate(instance.transforms):
        name = transform["path"].rsplit("/", 1)[-1]
        if name in names and name not in found:
            found[name] = place(instance, worlds, index, overrides)
    if missing := [n for n in names if n not in found]:
        raise MissingObject(f"layout bones not found: {missing}")
    return found


def camera_json(instance: Instance, node: str) -> dict:
    overrides = pc_overrides(instance)
    worlds = world_matrices(instance, overrides)
    camera = next((c for c in instance.cameras if c["path"].rsplit("/", 1)[-1] == node), None)
    if camera is None:
        raise MissingObject(f"no camera {node} in {instance.prefab}")
    index = next(i for i, t in enumerate(instance.transforms) if t["path"] == camera["path"])
    world = decompose(worlds[index])
    result = {"pos": world["p"], "quat": world["r"], "fov": camera["fov"], "near": camera["near"],
              "far": camera["far"], "gateFit": camera["gateFit"], "path": camera["path"], "source": instance.source,
              "fovAxis": "vertical", "note": "fixed vertical FOV, no aspect correction in the client: keep 16:9"}
    cameras = next((b for b in instance.behaviours if b["class"] == "BoardCameras"), None)
    if cameras:
        fields = cameras.get("fields") or {}
        result["fovDefault"] = fields.get("m_FieldOfViewDefault")
        result["fovZoomed"] = fields.get("m_FieldOfViewZoomed")
        result["zoomCurve"] = fields.get("m_ZoomCurve")
    return result


def light_json(instance: Instance) -> dict:
    light = next((x for x in instance.lights if x["type"] == 1), None)  # LightType.Directional
    if light is None:
        raise MissingObject(f"no directional light in {instance.prefab}")
    matrix = np.array(light["m"]).reshape(4, 4).T
    forward = matrix[:3, :3] @ np.array([0.0, 0.0, 1.0])
    board = next((b for b in instance.behaviours if b["class"] == "BaconBoard"), None)
    fields = (board or {}).get("fields") or {}
    return {
        "path": light["path"],
        "quat": quaternion(matrix[:3, :3] / np.linalg.norm(matrix[:3, :3], axis=0)),
        "direction": rounded(forward / np.linalg.norm(forward)),
        "color": light["color"],
        "intensity": fields.get("m_DirectionalLightIntensity", light["intensity"]),
        "shadowStrength": light["shadowStrength"],
        "ambient": fields.get("m_AmbientColor"),
        "shadowColor": fields.get("m_ShadowColor"),
        "source": instance.source,
    }


def attack_json(builder, entries: list[dict]) -> dict:
    result = {}
    for entry in entries:
        instance = builder.walk({**entry, "render": False}, board=True)
        controller = next((b for b in instance.behaviours if b.get("fields") and "m_AllyInfo" in b["fields"]), None)
        if controller is None:
            raise MissingObject(f"{entry['prefab']}: no AttackSpellController fields")
        result[entry["prefab"]] = {"class": controller["class"], "fields": controller["fields"],
                                   "source": instance.source}
    return result


def layout_json(builder, spec: dict, client_build: str, log=print) -> dict:
    """The `layout.json` document of the scene. `code` holds the client build its rules were read from; another
    client build gets `code.recheck` and a warning (the rules may have changed with the patch)."""
    board = builder.walk({**spec["board"], "render": False}, board=True)
    root_name = board.transforms[0]["path"]
    zones, worlds, overrides = zones_json(board, root_name, spec["zones"])
    cameras = builder.walk({**spec["cameras"], "render": False}, board=True)
    lights = builder.walk({**spec["light"], "render": False}, board=True)
    return {
        "version": 1,
        "space": "unity",
        "source": board.source,
        "camera": camera_json(cameras, spec["camera_node"]),
        "light": light_json(lights),
        "zones": zones,
        "bones": bones_json(board, worlds, overrides, spec["bones"]),
        "attack": attack_json(builder, spec.get("attack", [])),
        "code": code_section(client_build, log),
    }


def code_section(client_build: str, log=print) -> dict:
    if client_build == CODE_BUILD:
        return CODE
    log(f"WARNING layout.code comes from client {CODE_BUILD}; recheck the rules for {client_build} "
        "(research-3d.md section 2) and update hp_assets/scene/layout.py")
    return {**CODE, "recheck": client_build}
