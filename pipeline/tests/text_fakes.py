"""A scene with the UberTexts of the text section, client strings and a font chain from Pillow's own font (Aileron,
OFL): no client file is read."""

from __future__ import annotations

import copy

from PIL import ImageFont

from hp_assets.text import MINION_TYPE_TAGS, STYLES, Chain, Face

FONT = "essential_base_global-content-0.unity3d:Belwe_Outline"


def uber_fields(**changes) -> dict:
    fields = {"m_Text": "", "m_Width": 1.6, "m_Height": 0.5, "m_LineSpacing": 1.0, "m_Font": {"ref": FONT},
              "m_FontSize": 40, "m_CharacterSize": 4.73, "m_TextColor": {"r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0},
              "m_WordWrap": 1, "m_ResizeToFit": 1, "m_Alignment": 1, "m_Anchor": 1, "m_Outline": 1,
              "m_OutlineSize": 3.0, "m_OutlineColor": {"r": 0.0, "g": 0.0, "b": 0.0, "a": 1.0}, "m_Shadow": 0,
              "m_ShadowOffset": 1.0, "m_ShadowColor": {"r": 0.1, "g": 0.1, "b": 0.1, "a": 0.5}, "m_ShadowBlur": 0.5,
              "m_LocalizedSettings": {"m_LocaleAdjustments": []}}
    fields.update(changes)
    return fields


def text_scene() -> dict:
    """actors/spells holding one UberText per style, as the scene section exports them."""
    scene: dict = {"actors": {}, "spells": {}}
    for section, key, path, _ in STYLES.values():
        instance = scene.setdefault(section, {}).setdefault(key, {"behaviours": []})
        instance["behaviours"].append({"path": path, "class": "UberText", "fields": uber_fields()})
    return copy.deepcopy(scene)


def face(source: str = FONT, chars: str | None = None) -> Face:
    """Aileron as a client font; `chars` limits the code points it maps."""
    result = Face(source, ImageFont.load_default(10).font_bytes, 1.215, 0.978)
    if chars is not None:
        result.chars = frozenset(ord(c) for c in chars)
    return result


def fonts(ref: str, locale: str) -> Chain:
    return Chain([face(ref.replace("Belwe_Outline", "BNT85_Outline") if locale == "ruRU" else ref)])


STRINGS = {"GAMEPLAY_BACON_MULLIGAN_CHOOSE_HERO_BANNER": "Choose a Hero", "GLUE_BACON_REROLL": "Reroll",
           "GLOBAL_CONFIRM": "Confirm", **{f"GAMEPLAY_END_OF_GAME_PLACE_{n}": f"{n}th Place" for n in range(1, 9)},
           "GAMEPLAY_BACON_SHOP_PHASE_NAME": "Recruit", "GAMEPLAY_BACON_COMBAT_PHASE_NAME": "Combat",
           "GAMEPLAY_CHOOSE_ONE": "Choose One", "GLOBAL_HIDE": "Hide", "GLOBAL_SHOW": "Show",
           "GAMEPLAY_SECRET_BANNER_TITLE": "Secret!",
           "GAMEPLAY_BACON_SHOP_END_TURN_BUTTON_TEXT": "Recruit",
           "GAMEPLAY_BACON_COMBAT_END_TURN_BUTTON_TEXT": "Combat",
           "GAMEPLAY_END_TURN": "END TURN", "GAMEPLAY_ENEMY_TURN": "ENEMY TURN", "GAMEPLAY_YOUR_TURN": "Your Turn",
           "GAMEPLAY_END_OF_GAME_VICTORY": "Victory!", "GAMEPLAY_END_OF_GAME_DEFEAT": "Defeat!",
           "GAMEPLAY_FATIGUE_TITLE": "Fatigue", "GAMEPLAY_FATIGUE_TEXT": "Out of cards! Take {0} damage.",
           "GAMEPLAY_MULLIGAN_STARTING_HAND": "Starting Hand", "GAMEPLAY_MULLIGAN_SUBTITLE": "Keep or Replace Cards",
           **{tag: race.title() + "s" for race, tag in MINION_TYPE_TAGS.items()}}


def strings(locale: str, tags: set[str]) -> dict[str, str]:
    return {tag: STRINGS[tag] for tag in tags if tag in STRINGS}


CARDS = {
    "BG20_HERO_100": {"type": "HERO", "name": {"en": "Rokara", "ru": "Rokara"}},
    "TB_BaconShop_HERO_56": {"type": "HERO", "name": {"en": "Death Speaker Blackthorn", "ru": "Blackthorn"}},
    "BG22_HERO_007_SKIN_At": {"type": "HERO", "parent": "TB_BaconShop_HERO_56",
                              "name": {"en": "Midsummer Naga Queen", "ru": "Naga"}},
    "BG19_010": {"type": "MINION", "name": {"en": "Sewer Rat", "ru": "Rat"}},
}
