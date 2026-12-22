"""shaders.json (P2j): a shader's parsed form as data, the digests of its DX11 programs from a synthetic blob, a
formula only beside the programs it was read from, and verify of the file; the formulas the scene asked for."""

import hashlib
import json
import re
import struct
from types import SimpleNamespace

import lz4.block
import pytest

from hp_assets.scene import shaders
from hp_assets.scene.verify import check_shaders
from hp_assets.verify import Check


def state(value: float, prop: str = "<noninit>") -> dict:
    return {"val": value, "name": prop}


def dxbc(body: bytes) -> bytes:
    """A DXBC container: magic, 16 bytes of checksum, version, total size, then the body."""
    size = 32 + len(body)
    return b"DXBC" + bytes(16) + struct.pack("<II", 1, size) + bytes(4) + body


def blob(programs: list[bytes]) -> tuple[bytes, int]:
    """One platform's programs as the client stores them: an entry table (offset, length, segment) and each program
    behind a header of its own, LZ4 compressed; returns (compressed, decompressed size)."""
    head = 4 + 12 * len(programs)
    chunks, rows, at = [], [], head
    for program in programs:
        chunk = b"\x00" * 6 + program + b"\xff" * 3  # the sub program's own header and trailer around the container
        rows.append((at, len(chunk), 0))
        chunks.append(chunk)
        at += len(chunk)
    raw = struct.pack("<i", len(programs)) + b"".join(struct.pack("<iii", *r) for r in rows) + b"".join(chunks)
    return lz4.block.compress(raw, store_size=False), len(raw)


VERTEX, FRAGMENT, FRAGMENT_LAYER = dxbc(b"vertex"), dxbc(b"fragment"), dxbc(b"fragment with _LAYER1")


def tree(name: str = "Test/Glow", fragment: bytes = FRAGMENT) -> dict:
    compressed, size = blob([b"params", VERTEX, b"params", fragment, FRAGMENT_LAYER])
    rt = {"srcBlend": state(1.0), "destBlend": state(10.0), "srcBlendAlpha": state(5.0, "_SrcAlpha"),
          "destBlendAlpha": state(10.0), "blendOp": state(0.0), "blendOpAlpha": state(0.0), "colMask": state(15.0)}
    drawn = {"m_Type": 0, "m_State": {"m_Name": "", "rtBlend0": rt, "zWrite": state(0.0), "zTest": state(4.0),
                                      "culling": state(0.0), "m_Tags": {"tags": [["LightMode", "SRPDefaultUnlit"]]}},
             "progVertex": {"m_PlayerSubPrograms": [[], [{"m_BlobIndex": 1, "m_KeywordIndices": []}]]},
             "progFragment": {"m_PlayerSubPrograms": [[], [{"m_BlobIndex": 3, "m_KeywordIndices": []},
                                                           {"m_BlobIndex": 4, "m_KeywordIndices": [0]}]]}}
    shadow = {"m_Type": 0, "m_State": {"m_Name": "SHADOW", "rtBlend0": rt, "zWrite": state(1.0), "zTest": state(4.0),
                                       "culling": state(2.0), "m_Tags": {"tags": [["LightMode", "ShadowCaster"]]}},
              "progVertex": {}, "progFragment": {}}
    props = [
        {"m_Name": "_Color", "m_Type": 0, **{f"m_DefValue[{i}]": v for i, v in enumerate((1.0, 0.5, 0.25, 1.0))}},
        {"m_Name": "_MainTex", "m_Type": 4, "m_DefTexture": {"m_DefaultName": "white", "m_TexDim": 2}},
        {"m_Name": "_Strength", "m_Type": 3, **{f"m_DefValue[{i}]": v for i, v in enumerate((0.5, 0.0, 16.0, 0.0))}},
        {"m_Name": "_Intensity", "m_Type": 2, "m_DefValue[0]": 1.0},
    ]
    return {"m_ParsedForm": {"m_Name": name, "m_PropInfo": {"m_Props": props}, "m_KeywordNames": ["_LAYER1"],
                             "m_SubShaders": [{"m_Tags": {"tags": [["QUEUE", "Transparent"], ["Highlight", "true"]]},
                                               "m_Passes": [shadow, drawn]}]},
            "platforms": [4], "offsets": [[0]], "compressedLengths": [[len(compressed)]],
            "decompressedLengths": [[size]], "compressedBlob": compressed}


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


FORMULA = {"used": "a test", "keywords": [], "vertex": ["uv = uv0"], "fragment": ["out = tex(_MainTex, uv)"],
           "programs": {"vertex": digest(VERTEX), "fragment": digest(FRAGMENT)}}


class FakeShaders:
    def __init__(self, trees: dict[str, dict]) -> None:
        self.trees = trees
        self.objects = {name: SimpleNamespace(name=name) for name in trees}

    def tree(self, obj):
        return self.trees[obj.name]

    def bundle_of(self, obj):
        return "essential_base_global-shader-0.unity3d"


def test_the_parsed_form_is_data_the_scene_reads():
    form = shaders.form_json(tree())
    assert form["properties"] == [
        {"name": "_Color", "type": "color", "default": [1.0, 0.5, 0.25, 1.0]},
        {"name": "_MainTex", "type": "texture", "default": "white", "dim": 2},
        {"name": "_Strength", "type": "range", "default": 0.5, "range": [0.0, 16.0]},
        {"name": "_Intensity", "type": "float", "default": 1.0},
    ]
    assert form["tags"] == {"QUEUE": "Transparent", "Highlight": "true"}
    assert form["drawn"] == 1  # the shadow caster draws no colour
    assert form["passes"][1] == {
        "name": "", "lightMode": "SRPDefaultUnlit",
        "blend": {"src": "One", "dst": "OneMinusSrcAlpha", "srcA": {"prop": "_SrcAlpha", "else": "SrcAlpha"},
                  "dstA": "OneMinusSrcAlpha", "op": "Add", "opA": "Add"},
        "colorMask": 15, "zWrite": False, "zTest": "LessEqual", "cull": "Off"}


def test_the_programs_of_a_variant_are_told_by_the_digest_of_their_dxbc():
    assert shaders.programs_of(tree(), 1, []) == {"vertex": digest(VERTEX), "fragment": digest(FRAGMENT)}
    assert shaders.programs_of(tree(), 1, ["_LAYER1"]) == {"vertex": None, "fragment": digest(FRAGMENT_LAYER)}
    assert shaders.programs_of({**tree(), "platforms": [9]}, 1, []) is None  # no DX11 programs


def test_a_formula_goes_out_only_beside_the_programs_it_was_read_from():
    lines: list[str] = []
    same = shaders.shader_entry(tree(), "b:Test/Glow", FORMULA, lines.append)
    assert same["formula"]["fragment"] == ["out = tex(_MainTex, uv)"] and "stale" not in same
    assert same["programs"] == FORMULA["programs"] and lines == []
    changed = shaders.shader_entry(tree(fragment=dxbc(b"patched")), "b:Test/Glow", FORMULA, lines.append)
    assert "formula" not in changed
    assert changed["stale"] == {"why": "the programs are not the ones the formula was read from",
                                "read": FORMULA["programs"]}
    assert len(lines) == 1 and "read the programs again" in lines[0]


def test_the_file_lists_every_material_shader_and_the_code_s_and_says_what_was_read():
    trees = {"Test/Glow": tree(), "Test/Code": tree("Test/Code"), "Test/Plain": tree("Test/Plain")}
    fake = FakeShaders(trees)
    formulas = {"Test/Glow": FORMULA, "Test/Code": {**FORMULA, "code": "the blur", "programs": {
        "vertex": digest(VERTEX), "fragment": "0" * 64}}, "Test/Lost": {**FORMULA, "code": "gone"},
        "Test/Unused": FORMULA}
    found = shaders.shaders_json(fake, {"Test/Glow": fake.objects["Test/Glow"], "Test/Plain": fake.objects[
        "Test/Plain"]}, lambda name: fake.objects.get(name), formulas, log=lambda line: None)
    assert sorted(found["shaders"]) == ["Test/Code", "Test/Glow", "Test/Plain"]
    assert (found["read"], found["stale"], found["missing"], found["unused"]) == (
        ["Test/Glow"], ["Test/Code"], ["Test/Lost"], ["Test/Unused"])
    assert found["shaders"]["Test/Code"]["code"] == "the blur"
    assert found["shaders"]["Test/Glow"]["source"] == "essential_base_global-shader-0.unity3d:Test/Glow"
    assert found["clock"]["perSecond"] == 0.05
    assert [s.get("draw") or s.get("blit") for s in found["silhouette"]["steps"]][-1] == \
        "Custom/Selection/HighlightMaskBlend"


def pack(tmp_path, document: dict) -> tuple[Check, dict]:
    data = json.dumps(document).encode("utf-8")
    (tmp_path / "scene").mkdir(exist_ok=True)
    (tmp_path / "scene" / "shaders.json").write_bytes(data)
    return Check(tmp_path), {"file": "scene/shaders.json", "sha256": digest(data)}


def good() -> dict:
    entry = shaders.shader_entry(tree(), "b:Test/Glow", FORMULA, lambda line: None)
    return {"version": 1, "read": ["Test/Glow"], "stale": [], "missing": [], "shaders": {"Test/Glow": entry}}


def test_verify_passes_a_good_file_and_counts_it(tmp_path):
    check, entry = pack(tmp_path, good())
    summary = check_shaders(check, entry, [{"shader": "Test/Glow"}, {"shader": None}])
    assert check.problems == [] and summary["shaders"] == 1 and summary["shaderFormulas"] == 1


@pytest.mark.parametrize(("edit", "problem"), [
    (lambda d, m: m.append({"shader": "Test/Other"}), "have no entry"),
    (lambda d, m: d["shaders"]["Test/Glow"].pop("programs"), "without the digests"),
    (lambda d, m: d["shaders"]["Test/Glow"].update(drawn=5), "the pass drawn"),
    (lambda d, m: d.update(read=[]), "`read` does not list"),
    (lambda d, m: d["shaders"]["Test/Glow"].update(stale={"read": {}}), "both a formula and a stale one"),
    (lambda d, m: d.update(version=0), "shaders version"),
])
def test_verify_fails_a_file_that_disagrees_with_itself_or_the_pool(tmp_path, edit, problem):
    document, materials = good(), [{"shader": "Test/Glow"}]
    edit(document, materials)
    check, entry = pack(tmp_path, document)
    check_shaders(check, entry, materials)
    assert any(problem in p for p in check.problems), check.problems


def test_the_formulas_the_scene_asked_for_are_read_with_their_programs():
    """Handover P4i §7: the frost ring (AddMultiply), the cracks (AdditivePower) and the outline (Highlight), plus
    freeze's wipe and the silhouette's shaders; each with the digests of the 37.2 programs it was read from."""
    formulas = shaders.load_formulas()
    asked = {"Hero/AddMultiply/AddMultiply", "Hero/Additive/AdditivePower", "Custom/Selection/Highlight"}
    assert asked <= set(formulas)
    for name, formula in formulas.items():
        assert all(re.fullmatch(r"[0-9a-f]{64}", formula["programs"][s]) for s in ("vertex", "fragment")), name
        assert formula.get("used") or formula.get("code"), name
    steps = {s.get("draw") or s.get("blit") for s in shaders.SILHOUETTE["steps"]}
    assert steps <= set(formulas)  # every shader of the silhouette has its formula
    assert "_Strength" in " ".join(formulas["Hero/Additive/AdditivePower"]["fragment"])
    assert "2 * _Intensity" in " ".join(formulas["Hero/AddMultiply/AddMultiply"]["vertex"])
    assert "_FlareTex" in " ".join(formulas["Custom/Selection/Highlight"]["fragment"])


def test_a_formula_entry_with_an_unknown_field_or_no_programs_stops_the_build(tmp_path):
    path = tmp_path / "shaders.toml"
    path.write_text('[shaders."A"]\nused = "x"\nprogram = {}\nfragment = ["out = 1"]\n', encoding="utf-8")
    with pytest.raises(ValueError, match="unknown fields"):
        shaders.load_formulas(path)
    path.write_text('[shaders."A"]\nused = "x"\nfragment = ["out = 1"]\n', encoding="utf-8")
    with pytest.raises(ValueError, match="programs"):
        shaders.load_formulas(path)


def test_a_shadow_caster_without_a_light_mode_is_not_the_pass_drawn():
    """The card frames' (Custom/Card/UnlitTexture): the first pass writes no colour and has no tag."""
    data = tree()
    shadow, _ = data["m_ParsedForm"]["m_SubShaders"][0]["m_Passes"]
    shadow["m_State"]["m_Tags"] = {"tags": []}
    shadow["m_State"]["rtBlend0"] = {**shadow["m_State"]["rtBlend0"], "colMask": state(0.0)}
    assert shaders.form_json(data)["drawn"] == 1
