"""Unity Timeline (a PlayableDirector and its TimelineAsset) as the ops of `particles.json` (docs/finishers.md).

The Battlegrounds finishers (37.2) are driven by a Timeline their FSM starts (`TimelinePlay`), not by actions of the
FSM: a ControlTrack switches a node on for the length of its clip (its particle systems play as it wakes), an
AnimationTrack plays a Mecanim clip on the prefab's Animator. Both become ops the player already runs: `active` and
`anim`. What a clip does to `m_IsActive` becomes `active` ops too, so that a system's start is known here.
"""

from __future__ import annotations

from hp_assets.scene import mecanim
from hp_assets.scene.clips import number

ACTIVATE = ("ControlTrack", "ControlRandomizedTrack")  # the game's own takes a random seed for the particles
ANIMATE = "AnimationTrack"
SHAKE = "CameraShaker2Track"


def pairs(rows) -> list[tuple]:
    """A serialized dictionary or list of pairs, as UnityPy gives it (a tuple, a list or {first, second})."""
    return [(r["first"], r["second"]) if isinstance(r, dict) else (r[0], r[1]) for r in rows or []]


def director_on(unity, root_transform, instance, path: str):
    """The PlayableDirector on the node `path` of a walked prefab, or None."""
    for path_id, node in instance.paths.items():
        if node == path:
            obj = root_transform.assets_file.objects.get(path_id)
            if obj is not None and obj.type.name == "PlayableDirector":
                return obj
    return None


def read_tracks(unity, director, paths: dict[int, str]) -> list[dict]:
    """Every unmuted track of the director's timeline, its groups opened: `{class, name, node, clips: [{t, duration,
    from, speed, name, asset, node?, clip?}]}`; a track's `node` is what it is bound to, a clip's its source."""
    tree = unity.tree(director)
    bound: dict[tuple[str, int], str] = {}
    for binding in tree.get("m_SceneBindings", []):
        track = unity.deref(director, binding["key"])
        node = paths.get((binding.get("value") or {}).get("m_PathID", 0))
        if track is not None and node is not None:
            bound[(track.assets_file.name, track.path_id)] = node
    exposed = {str(key): paths.get((value or {}).get("m_PathID", 0))
               for key, value in pairs((tree.get("m_ExposedReferences") or {}).get("m_References"))}
    asset = unity.deref(director, tree.get("m_PlayableAsset"))
    if asset is None:
        return []
    result: list[dict] = []

    def visit(owner, pointer) -> None:
        track = unity.deref(owner, pointer)
        if track is None:
            return
        data = unity.tree(track)
        if data.get("m_Muted"):
            return
        entry = {"class": unity.script_class(track), "name": data.get("m_Name", ""),
                 "node": bound.get((track.assets_file.name, track.path_id)), "clips": []}
        for clip in data.get("m_Clips", []):
            playable = unity.deref(track, clip.get("m_Asset"))
            fields = unity.tree(playable) if playable is not None else {}
            item = {"t": number(clip["m_Start"]), "duration": number(clip["m_Duration"]),
                    "from": number(clip.get("m_ClipIn", 0.0)), "speed": number(clip.get("m_TimeScale", 1.0)),
                    "name": clip.get("m_DisplayName", ""), "asset": fields}
            source = fields.get("sourceGameObject")
            if source:
                item["node"] = exposed.get(str(source.get("exposedName")))
            if fields.get("m_Clip"):
                item["clip"] = unity.deref(playable, fields["m_Clip"])
            entry["clips"].append(item)
        result.append(entry)
        for child in data.get("m_Children", []):
            visit(track, child)

    for pointer in unity.tree(asset).get("m_Tracks", []):
        visit(asset, pointer)
    return result


def switch_ops(clip: dict, node: str, start: float, speed: float) -> list[dict]:
    """`active` ops of a decoded clip's `m_IsActive` curves (a stepped curve: on from 0.5 up)."""
    ops = []
    for curve in clip.get("curves", []):
        # A curve of a node the prefab does not have (`pathHash`: renamed since) switches nothing in the game either.
        if curve.get("attr") != "m_IsActive" or "path" not in curve:
            continue
        target = f"{node}/{curve['path']}" if curve["path"] else node
        last = None
        for key in curve["keys"]:
            value = key["v"][0] >= 0.5
            if value is not last:
                ops.append({"t": number(start + key["t"] / speed), "op": "active", "node": target, "value": value,
                            "children": False})
                last = value
    return ops


def timeline_ops(tracks: list[dict], at: float, active: dict[str, bool], plays: set[str], clip_id) -> list[dict]:
    """The tracks of a timeline started at `at` as ops. `active`: each node's own flag in the prefab; `plays`: nodes
    with a ParticleSystem of their own (a control clip plays it with its children, the others wake with the node);
    `clip_id(clip object, animator path)` -> (id, decoded clip)."""
    ops: list[dict] = []
    for track in tracks:
        for clip in track["clips"]:
            start = number(at + clip["t"])
            if track["class"] in ACTIVATE and clip.get("node") in active:
                node = clip["node"]
                if clip["asset"].get("active", 1):
                    ops.append({"t": start, "op": "active", "node": node, "value": True, "children": False})
                    # PostPlaybackState: 0 active, 1 inactive, 2 as it was before the timeline
                    after = clip["asset"].get("postPlayback", 2)
                    if after == 1 or (after == 2 and not active[node]):
                        ops.append({"t": number(start + clip["duration"]), "op": "active", "node": node,
                                    "value": False, "children": False})
                if node in plays and clip["asset"].get("updateParticle", 1):
                    ops.append({"t": start, "op": "play", "node": node, "children": True})
            elif track["class"] == ANIMATE and clip.get("clip") is not None and track["node"]:
                found, data = clip_id(clip["clip"], track["node"])
                op = {"t": start, "op": "anim", "node": track["node"], "name": data.get("name", ""), "clip": found}
                if clip["speed"] != 1:
                    op["speed"] = clip["speed"]
                if clip["from"]:
                    op["from"] = clip["from"]
                ops.append(op)
                ops += switch_ops(data, track["node"], start - clip["from"] / clip["speed"], clip["speed"])
    # a node's switch comes before the play that needs it
    ops.sort(key=lambda op: (op["t"], op["op"] != "active"))
    return ops


def animator_clip(pool, obj, instance, node: str, materials: dict[int, str]) -> tuple[str, dict]:
    """A Mecanim clip decoded against the hierarchy under `node`."""
    prefix = node + "/"
    below = [t["path"][len(prefix):] for t in instance.transforms if t["path"].startswith(prefix)]
    found = pool.mecanim_clip(obj, {mecanim.crc(path): path for path in below} | {0: ""}, materials)
    return found, pool.entry("clip", found)
