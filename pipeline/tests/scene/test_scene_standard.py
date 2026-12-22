"""P2l: the standard game's additions to the scene: frame textures by class and their check."""

import tomllib

import pytest

from hp_assets.scene.build import SPEC_FILE, frame_class, part_of
from hp_assets.scene.verify import check_standard


class Check:
    def __init__(self):
        self.problems = []

    def fail(self, problem):
        self.problems.append(problem)


@pytest.mark.parametrize("name, hero_class", [
    ("Card_Inhand_Generic", "NEUTRAL"), ("Card_Inhand_Ability_Neutral", "NEUTRAL"),
    ("Card_Inhand_Minion_DK", "DEATHKNIGHT"), ("Card_InHand_Location_Deathknight", "DEATHKNIGHT"),
    ("Card_Inhand_Minion_DeathKnight_DualClass", "DEATHKNIGHT"), ("Card_Inhand_Weapon_DemonHunter", "DEMONHUNTER"),
    ("Card_Inhand_Hero_Hunter", "HUNTER"), ("GenFX_Card_Inhand_Warlock", "WARLOCK"),
    ("GenFX_Card_Inhand_Merc_Caster_Tier1", None), ("Card_Inhand_Ability_Bacon", None),
    ("Card_Inhand_Ability_Anomaly", None),
])
def test_a_frame_texture_s_class_comes_from_its_name(name, hero_class):
    assert frame_class(name) == hero_class


def test_the_golden_hero_power_is_an_actor_of_its_own_with_premium_materials():
    """P4t: a premium hero power wears Card_Play_HeroPower_Premium (the plain one, hero.power, is shared with BG)."""
    spec = tomllib.loads(SPEC_FILE.read_text(encoding="utf-8"))
    entry = spec["actors"]["std.hero.power.premium"]
    part = part_of(entry)
    assert part.prefab == "Card_Play_HeroPower_Premium" and part.premium is True
    assert spec["actors"]["hero.power"]["prefab"] == "Card_Play_HeroPower"


def scene_and_ids():
    scene = {
        "cardFrames": {"kinds": {"minion": {"classes": {"NEUTRAL": "t.neutral", "MAGE": "t.mage"},
                                            "dualClass": {"MAGE": "t.mage2"}}}},
        "actors": {"std.hand.minion": {"cardFrame": {"kind": "minion", "replaces": "t.warlock"},
                                       "nodes": [{"mats": ["m.card"]}]}},
        "cardBack": {"fields": {"m_CardBackMaterial": {"material": "m.back"},
                                "m_CardBackTexture": {"texture": "t.back"}}},
        "spellTables": {"hand.minion": [{"type": 1, "prefab": "Card_Hand_Ally_SummonOut"}]},
        "rarityGems": {"COMMON": "m.card", "LEGENDARY": "m.back"},
        "namedMaterials": {"death.portrait": "m.card"},
    }
    ids = {"texture": {"t.neutral", "t.mage", "t.mage2", "t.warlock", "t.back"}, "material": {"m.card", "m.back"},
           "materialTextures": {"m.card": {"t.warlock"}, "m.back": {"t.back"}}}
    return scene, ids


def test_the_standard_keys_pass_when_they_name_what_the_pool_holds():
    scene, ids = scene_and_ids()
    check = Check()
    check_standard(check, scene, ids)
    assert check.problems == []


@pytest.mark.parametrize("change, problem", [
    (lambda s: s["actors"]["std.hand.minion"]["cardFrame"].update(replaces="t.mage"), "which no material of it uses"),
    (lambda s: s["cardFrames"]["kinds"]["minion"]["classes"].pop("NEUTRAL"), "no NEUTRAL frame"),
    (lambda s: s["cardFrames"]["kinds"]["minion"]["classes"].update(MAGE="t.gone"), "has no file"),
    (lambda s: s["actors"]["std.hand.minion"]["cardFrame"].update(kind="weapon"), "is not in cardFrames"),
    (lambda s: s["cardBack"]["fields"].update(m_CardBackMaterial=None), "names no pool material"),
    (lambda s: s["cardBack"]["fields"].update(m_CardBackTexture={"texture": "t.gone"}), "texture 't.gone' has no file"),
    (lambda s: s["spellTables"].update({"hero": []}), "spellTables.hero: empty"),
    (lambda s: s["rarityGems"].update(EPIC="m.gone"), "rarityGems.EPIC: material 'm.gone'"),
    (lambda s: s["namedMaterials"].update(glow="m.gone"), "namedMaterials.glow: material 'm.gone'"),
])
def test_the_standard_keys_fail_on_what_the_pool_does_not_back(change, problem):
    scene, ids = scene_and_ids()
    change(scene)
    check = Check()
    check_standard(check, scene, ids)
    assert any(problem in p for p in check.problems), check.problems
