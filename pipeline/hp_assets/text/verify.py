"""verify for the text section: every string of `wanted` in both languages, each file listed, styles on the scene."""

from __future__ import annotations

from hp_assets.manifest import CLIENT_SOURCE, webp_lossy
from hp_assets.text import LOCALES, PATTERN, read_scene, wanted


def scene_uber_texts(root, scene: dict | None) -> set[tuple[str, str, str]]:
    """(section, key, node path) of every `UberText` with fields in the pack's scene.json and particles.json."""
    path = root / (scene or {}).get("file", "scene/scene.json")
    if not path.is_file():
        return set()
    document = read_scene(path)
    return {(section, key, behaviour.get("path")) for section in ("actors", "spells", "effects")
            for key, instance in document.get(section, {}).items() for behaviour in instance.get("behaviours", [])
            if behaviour.get("class") == "UberText" and behaviour.get("fields")}


def check_text(check, text: dict | None, cards: dict, scene: dict | None, current: bool = False) -> dict:
    """`current`: the live pack's own check, where a style still waiting for text.build is a problem."""
    if text is None:  # a pack built before P2f: the scene draws no text
        return {}
    if text.get("pattern") != PATTERN or text.get("locales") != LOCALES:
        check.fail(f"text pattern/locales are {text.get('pattern')!r}/{text.get('locales')!r}")
    styles, strings = text.get("styles", {}), text.get("strings", {})
    uber_texts = scene_uber_texts(check.root, scene)
    for name, style in styles.items():
        uber = style.get("uberText", {})
        if (uber.get("section"), uber.get("key"), uber.get("path")) not in uber_texts:
            check.fail(f"text style {name}: no UberText {uber} in the scene")
        fonts = style.get("font", {})
        if set(fonts) != set(LOCALES) or not all(CLIENT_SOURCE.match(str(f)) for f in fonts.values()):
            check.fail(f"text style {name}: fonts {fonts} are not a client font per language")
    # A style the section lists in `pending` (a new actor whose scene or text step has not run, review P2f m3) waits
    # within a step; one neither drawn nor pending is lost (m7).
    every = wanted(cards)
    pending = sorted({style for style, _ in every.values()} - set(styles))
    if lost := sorted(set(pending) - set(text.get("pending", []))):
        check.fail(f"text styles {lost} are neither drawn nor pending: run python -m hp_assets.text.build")
    if current and (waiting := sorted(set(pending) & set(text.get("pending", [])))):
        check.fail(f"text styles {waiting} wait for their strings: run python -m hp_assets.text.build")
    expected = {key: value for key, value in every.items() if value[0] in styles}
    if absent := sorted(set(expected) - set(strings)):
        check.fail(f"text lacks {len(absent)} strings: {absent[:5]}")
    if extra := sorted(set(strings) - set(expected)):
        check.fail(f"text holds strings no card or client text asks for: {extra[:5]}")
    counts = {}
    for key, entry in strings.items():
        if key in expected and (entry.get("style"), entry.get("source")) != expected[key]:
            check.fail(f"text {key}: style/source {entry.get('style')}/{entry.get('source')} should be {expected[key]}")
        if entry.get("style") not in styles:
            check.fail(f"text {key}: style {entry.get('style')!r} is not in text.styles")
        for lang in LOCALES:
            picture = entry.get(lang)
            if not isinstance(picture, dict):
                check.fail(f"text {key}: no {lang} picture")
                continue
            if picture.get("file") != PATTERN.format(lang=lang, key=key):
                check.fail(f"text {key} {lang}: file {picture.get('file')!r} does not follow the pattern")
            check.file(f"text {key} {lang}", picture)
            listed = picture.get("file") in check.listed  # inside the pack and present (`check.file`)
            if listed and webp_lossy((check.root / picture["file"]).read_bytes()):  # lossy is larger here (R6)
                check.fail(f"text {key} {lang}: {picture['file']} is lossy WebP, the text pictures are lossless")
            counts[lang] = counts.get(lang, 0) + 1
            style = styles.get(entry.get("style"), {})
            block = picture.get("block") or [0, 0]
            box = (style.get("box") or {}).get(lang, [0, 0]) if isinstance(style.get("box"), dict) else [0, 0]
            if style.get("fit") and (block[0] > box[0] + 1e-4 or block[1] > box[1] + 1e-4):
                check.fail(f"text {key} {lang}: the text {block} is larger than its UberText's box {box}")
    for lang in LOCALES:
        folder = check.root / "text" / lang
        files = len(list(folder.glob("*.webp"))) if folder.is_dir() else 0
        if text.get("count", {}).get(lang) != files:
            check.fail(f"text.count.{lang} is {text.get('count', {}).get(lang)}, text/{lang} holds {files} files")
    return {"text": ", ".join(f"{lang} {counts.get(lang, 0)}" for lang in LOCALES),
            "textMissingGlyphs": sum(len(chars) for chars in text.get("missingGlyphs", {}).values()),
            "textPending": pending}
