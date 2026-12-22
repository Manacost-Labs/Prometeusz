"""Signature cards of the standard game (`scene/signature.json`, `signature/<card>.webp`): which cards have a signature
look, the actors that wear it and the card's own picture in it.

The client picks a premium 3 card's look by its CARD record: `m_signatureFrameId` names a row of SIGNATURE_FRAME, the
hand and play actor prefabs (`actors."std.hand.*.signature*"`, `actors."std.*.signature*"`). The picture is the
CardDef's `m_SignaturePortraitTexturePath`, worn through the material `m_SignaturePortraitMaterialPath` names. Kept of
the material: the `_MainTex` scale and offset, the shadow atlas over the second UV set and, for `Unlit_Portrait`, its
tint. The animated layers of `Uber/UberGoldenCard` (clouds, sparks, flow maps; other textures for each card) are not.
Drawing: docs/assets.md "Signature cards".
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

from hp_assets.art import art_webp, asset_guid, carddefs, portrait_name
from hp_assets.manifest import remove_unlisted, write_if_changed
from hp_assets.model import material_properties
from hp_assets.scene.export import MissingObject
from hp_assets.scene.portraits import read_json
from hp_assets.scene.verify import SCENE_VERSION, SIGNATURE_VERSION
from hp_assets.standard import CARDS_FILE

FOLDER = "signature"
PATTERN = FOLDER + "/{cardId}.webp"
SIZE = [512, 512]  # `sizes` lists the pictures of another
DBF_BUNDLE = "dbf.unity3d"
ACTORS = {"hand": "m_handActorPrefab", "play": "m_playActorPrefab"}
SHADOWS = {"Uber/UberGoldenCard": "_ShadowTex", "Custom/Card/Unlit_Portrait": "_SecondTex"}
IDENTITY = [1.0, 1.0, 0.0, 0.0]


def tables(client, unity, names: set[str]) -> dict[str, list[dict]]:
    """The records of the client's DBF tables `names`."""
    found = {obj.peek_name(): unity.tree(obj)["Records"] for obj in client.load(client.bundles_dir / DBF_BUNDLE).objects
             if obj.type.name == "MonoBehaviour" and obj.peek_name() in names}
    if missing := sorted(names - found.keys()):
        raise MissingObject(f"no {missing} in {DBF_BUNDLE}")
    return found


def frame_actors(rows: list[dict], actors: dict[str, dict]) -> dict[int, dict[str, str]]:
    """SIGNATURE_FRAME id -> {hand, play: the pack's actor of that prefab} (`play` is absent for spells)."""
    keys = {entry["prefab"]: key for key, entry in actors.items()}
    return {row["m_ID"]: {part: keys[name] for part, field in ACTORS.items()
                          if (name := portrait_name(row.get(field) or "")) in keys} for row in rows}


def read_material(builder, obj) -> dict:
    """What the picture needs of a signature portrait's material: {shader, texture, st, shadow, tint, blend}."""
    tree = builder.unity.tree(obj)
    shader = builder.unity.deref(obj, tree["m_Shader"])
    name = builder.shader_name(shader) if shader is not None else None
    if name not in SHADOWS:
        raise MissingObject(f"signature: a portrait material of shader {name!r}: read its formula first")
    slots = {slot: builder.unity.deref(obj, env["m_Texture"])
             for slot, env in tree["m_SavedProperties"].get("m_TexEnvs", [])}
    properties = material_properties(tree)
    main = properties["textures"].get("_MainTex", {})
    result = {"shader": name, "texture": slots.get("_MainTex"), "shadow": slots.get(SHADOWS[name]),
              "st": [round(float(v), 4) + 0.0 for v in (*main.get("scale", IDENTITY[:2]),
                                                       *main.get("offset", IDENTITY[2:]))]}
    if SHADOWS[name] == "_SecondTex":
        result["tint"] = [round(float(v), 4) for v in properties["colors"]["_SecondTint"]]
        result["blend"] = round(float(properties["floats"]["_BlendIntensity"]), 4)
    return result


def signature_json(builder, client, root: Path, asset, cache: Path | None = None) -> dict:
    """The `signature.json` document for the standard cards of the pack, their pictures written; `asset` finds an
    object by its reference (`SoundReader.asset`)."""
    cards = read_json(root / CARDS_FILE)
    if not cards:
        raise MissingObject(f"{root / CARDS_FILE} is missing: build the whole pack (python -m hp_assets.build)")
    every = carddefs(client, cache, builder.guard)
    data = tables(client, builder.unity, {"CARD", "SIGNATURE_FRAME"})
    actors = frame_actors(data["SIGNATURE_FRAME"], builder.spec["actors"])
    frame_of = {row["m_noteMiniGuid"]: row["m_signatureFrameId"] for row in data["CARD"]
                if row.get("m_signatureFrameId")}
    entries: dict[str, dict] = {}
    looks: dict[int, list[dict]] = {}
    owner: dict[str, str] = {}
    sizes: dict[str, list[int]] = {}
    without = []
    for card in sorted(cards):
        fields = every.get(card, {})
        reference = fields.get("m_SignaturePortraitTexturePath")
        if not reference:
            continue
        frame, material = frame_of.get(card), fields.get("m_SignaturePortraitMaterialPath")
        found = asset(material) if material else None
        if frame is None or found is None:
            without.append(card)
            continue
        if "hand" not in actors.get(frame, {}):
            raise MissingObject(f"signature: {card} wears frame {frame}, whose hand actor the spec does not have")
        builder.guard()
        look = read_material(builder, found)
        # the material is what the portrait wears: its own texture first, the CardDef's where it names none
        texture = look.pop("texture") or asset(reference)
        if texture is None:
            raise MissingObject(f"signature: the picture {reference} of {card} is not in the client")
        guid = builder.unity.guid_of(texture) or asset_guid(reference)
        if guid not in owner:
            owner[guid] = card
            image = texture.read().image
            if [image.width, image.height] != SIZE:
                sizes[card] = [image.width, image.height]
            write_if_changed(root / PATTERN.format(cardId=card), art_webp(image))
        shadow = look.pop("shadow")
        look["shadow"] = builder.pool.texture(shadow)["id"] if shadow is not None else None
        st = look.pop("st")
        entries[card] = {"frame": frame, **({"art": owner[guid]} if owner[guid] != card else {}),
                         **({"st": st} if st != IDENTITY else {})}
        looks.setdefault(frame, []).append({"card": card, **look})
    remove_unlisted(root / FOLDER, {f"{card}.webp" for card in owner.values()})
    frames = {}
    for frame, worn in sorted(looks.items()):
        kinds = Counter(item["shadow"] for item in worn)
        usual = min(kinds, key=lambda shadow: (-kinds[shadow], shadow or ""))
        common = next({k: v for k, v in item.items() if k != "card"} for item in worn if item["shadow"] == usual)
        for item in worn:
            own = {k: v for k, v in item.items() if k != "card" and v != common.get(k)}
            entries[item["card"]].update(own)
        frames[str(frame)] = {**actors[frame], **common}
    builder.log(f"  signature: {len(entries)} standard cards, {len(owner)} pictures, frames "
                f"{ {frame: len(worn) for frame, worn in sorted(looks.items())} }; {len(without)} cards have a picture "
                "and no frame or material (the client shows them golden)")
    return {"version": SIGNATURE_VERSION, "sceneVersion": SCENE_VERSION, "pattern": PATTERN, "size": SIZE,
            "sizes": sizes, "count": len(owner), "frames": frames, "cards": entries}
