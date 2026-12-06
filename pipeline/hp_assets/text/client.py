"""The client's fonts and strings for the text section, read-only and into memory.

A `UberText` names a global font (`essential_base_global-content-0.unity3d:Belwe_Outline`). A language whose bundle
`essential_base_<locale>-content-0.unity3d` has a `FontDefinition` of that name draws with its font and modifiers
instead (ruRU: `BNT85_Outline`, Benguiat with Cyrillic); a font's `m_FallbackFonts` draw what it lacks.
"""

from __future__ import annotations

from pathlib import Path

from hp_assets.text import Chain, Face, TextError

DEFINITION_CLASS = "FontDefinition"


def locale_bundle(locale: str) -> str:
    return f"essential_base_{locale.lower()}-content-0.unity3d"


def fallback_chain(font, bundle: str, read=lambda o: o.read()) -> list[Face]:
    """`font` and its fallbacks (depth first, each once) as faces; references stay in the font's own file."""
    faces: list[Face] = []
    seen: set[int] = set()

    def walk(obj) -> None:
        if obj.path_id in seen:
            return
        seen.add(obj.path_id)
        data = read(obj)
        size = float(data.m_FontSize) or 1.0
        font_bytes = bytes(data.m_FontData)
        if font_bytes:
            faces.append(Face(f"{bundle}:{data.m_Name}", font_bytes, float(data.m_LineSpacing) / size,
                              float(data.m_Ascent) / size))
        for pointer in data.m_FallbackFonts or []:
            if getattr(pointer, "m_FileID", 0) == 0 and pointer.m_PathID in obj.assets_file.objects:
                walk(obj.assets_file.objects[pointer.m_PathID])

    walk(font)
    if not faces:
        raise TextError(f"{bundle}:{read(font).m_Name} has no font data")
    return faces


class ClientFonts:
    """`fonts(ref, locale)` for `build_text`: the chain the client draws the font `ref` with in `locale`."""

    def __init__(self, unity) -> None:
        self.unity = unity
        self.chains: dict[tuple[str, str], Chain] = {}

    def font(self, bundle: str, name: str):
        for obj in self.unity.objects(bundle).values():
            if obj.type.name == "Font" and obj.peek_name() == name:
                return obj
        raise TextError(f"no Font {name} in {bundle}")

    def definition(self, locale: str, name: str) -> dict | None:
        bundle = locale_bundle(locale)
        if not (self.unity.env.client.bundles_dir / bundle).is_file():
            return None
        for obj in self.unity.objects(bundle).values():
            if obj.type.name == "MonoBehaviour" and obj.peek_name() == name \
                    and self.unity.script_class(obj) == DEFINITION_CLASS:
                tree = self.unity.tree(obj)
                font = self.unity.deref(obj, tree.get("m_Font"))
                if font is None:
                    raise TextError(f"{bundle}:{name} names no font")
                return {"font": font, "bundle": bundle, **{k: float(tree.get(k, 1.0)) for k in (
                    "m_FontSizeModifier", "m_CharacterSizeModifier", "m_LineSpaceModifier", "m_OutlineModifier")}}
        return None

    def __call__(self, ref: str, locale: str) -> Chain:
        if (ref, locale) not in self.chains:
            bundle, name = ref.split(":", 1)
            found = self.definition(locale, name)
            if found is None:
                chain = Chain(fallback_chain(self.font(bundle, name), bundle))
            else:
                chain = Chain(fallback_chain(found["font"], found["bundle"]),
                              size=found["m_FontSizeModifier"] * found["m_CharacterSizeModifier"],
                              line=found["m_LineSpaceModifier"], outline=found["m_OutlineModifier"])
            self.chains[(ref, locale)] = chain
        return self.chains[(ref, locale)]


def client_strings(game: Path):
    """`strings(locale, tags)` for `build_text`, from the client's `Strings/<locale>/*.txt`."""
    from hp_assets.text import read_strings

    def strings(locale: str, tags: set[str]) -> dict[str, str]:
        folder = game / "Strings" / locale
        if not folder.is_dir():
            raise TextError(f"{folder} is missing: the client has no {locale} strings")
        return read_strings(folder, tags)

    return strings


def client_sources(client, cache: Path, guard=lambda force=False: None, log=print):
    """(fonts, strings) of the installed client: the font chains (`ClientFonts`, through the managed assemblies'
    typetrees) and `Strings/<locale>`."""
    from hp_assets.scene.build import client_unity

    guard()
    return ClientFonts(client_unity(client, cache, log, guard)), client_strings(client.game)
