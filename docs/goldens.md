# Goldens: what a change did to the picture

One command shoots 158 scenes of the player and shows the ones that look different from their goldens:

```
npm run -w @hearthpulse/player goldens -- check
```

A run takes about three and a half minutes on the Mac mini (M4), two scenes at a time. Unit tests cannot see a shader that does not compile
or a frame that is not drawn; this can.

| Command | What it does | Exit code |
|---|---|---|
| `goldens -- check` | Shoots the scenes, compares them, writes the page of the changed ones | 0 no change, 1 a changed or broken scene |
| `goldens -- update` | Shoots the scenes and makes them the goldens. With an error in any scene it writes nothing | 0 written, 1 an error in a scene |
| `… --only <text>` | The same for the scenes with this text in their name | |

Exit code 2 means nothing was compared, and the message says why.

## Before the first run

- `HP_ASSETS_DIR`: the asset pack (docs/assets.md). Without a pack, as in CI, the run is skipped with a message and
  exit code 0.
- `HP_GOLDENS_DIR`: the folder of the goldens. They hold the game's art, so it must be outside the repository; the
  command refuses a folder inside it.
- `npx playwright install chromium`, once.

Sessions on one machine may share the folder. Then run `update` there only from `main`. To see what a branch of yours
changed, take goldens into a folder of your own at the commit it starts from, then run `check` on the branch. The
output names the commit the goldens were taken at (`+` after it: with uncommitted changes).

## The page

`packages/player/shots/goldens/index.html` (ignored by git, replaced by each failed `check`): the errors first, each
once with the scenes it was in, then "было / стало / разница" of the changed scenes alone. In the third picture the
changed pixels are red.

These fail a scene even if its picture is the same:

- a shader program that did not link. The run asks this of every program the page made; three.js only asks when it
  first draws with one, so a broken shader that no step has drawn yet is found too;
- an error WebGL holds, any error in the console, a warning about WebGL or three.js there, an exception;
- a response of 400 or more;
- the player's error screen, another step than the scene's, a step that ended before the scene's moment.

## Why two runs give the same picture

The run opens the player's own page (`app.html`) and needs no entry point in the scene or the player. Before the page's
scripts, `goldens/page.ts` replaces `performance.now()` and `requestAnimationFrame`:

- the clock stands until the run moves it, 1/60 s a frame and the last frame exactly at the scene's `t`;
- the particles are a function of a seed (step, card, effect) and that time (docs/scene.md), so they repeat;
- frames still run while the clock stands, so a picture that arrives late is drawn at the same moment;
- the scene plays without particles, finishers or pictures that take 0.6 to 2.5 s to load; here these waits are ten times
  as long, so that a busy machine does not change the picture;
- each draw is finished on the GPU before the next one (`installSteadyDraws`): with the clock standing the scene sends the
  same commands frame after frame, but the GPU joins the blends of neighbouring draws as it likes, and single pixels of
  the particles moved by up to 10 of 255 between two frames (`bg-shield-break`, `bg-reborn`, `bg-tiles-come`,
  `std-marks-aura` were the ones seen); draw by draw at most 1 is left, under the threshold;
- the screenshot is taken when the network and the image workers are quiet and two in a row are the same bytes.

Every scene gets a browser context and a clock of its own, so the two shot at a time do not touch each other: the bytes
are the same as one by one.

The card CDN and the card API are never asked. By default a stand-in answers that the scene refuses, and the cards are
the pack's or the scene's own. On the site a player sees the card site's renders, whose sizes differ; a scene with
`cardPictures` gets flat coloured cards of those sizes (`goldens/card-stand-in.ts`), so the glows, the costs and the
places that depend on them show. The card site draws in Russian alone: in an English scene a coloured card means that
the player asked it for the picture.

## The threshold

A scene has changed when one pixel or more has a channel that moved by more than 2 of 255.

Two full runs on one machine gave the same bytes in every scene, so there is no noise to leave room for, and one
pixel is enough. The step of 2 is the rounding of a blend: another order of two equal layers may give it and no eye
sees it. A larger tolerance would hide a faint glow or shadow that is gone.

Between machines the pictures do differ. `goldens.json` holds the renderer (as WebGL names it), the browser's version
and the pack's build, and `check` refuses with exit code 2 if one of them is another. A browser that draws without the
GPU (SwiftShader) is refused too: the scene drops its particles there.

## The scenes and the replays

`goldens/scenes.ts` lists the scenes: replay, step, `t` (ms into the step; without it the step at rest), screen. A step
opened by itself starts from a table at rest; with `from` the steps from that one on are played one after another, so the
scene shows what they left running.
`retina` is a desktop at two pixels a point, where the canvas has no MSAA; the phones have three.

| Mode | Scenes | Replays |
|---|---|---|
| Battlegrounds | 53: a new gold coin's comets and flash; an Avenge and a Rally that trigger as well; Avenge's and Rally's badges; hero choice on a wide screen and a phone, a late turn with numbers like 145/212 (stealth, divine shields), Discover with the card site's sizes and in English, keywords, triple, golden card, Discover, upgrade, freeze, combat, shield, reborn, deathrattle, hero's hit, three finishers (start, blow, end), a card out of the hand, the hero power turning over and back, two golden ones face up and one of them used, the new tier's badge swinging, the leaderboard's tiles come without a light, a taunt breaking, the ice breaking, a spell, a legendary spell in the tavern, places 1–8, low quality, reduced motion, phone both ways | `replays/battlegrounds.ts`, `replays/battlegrounds-late.ts`, `replays/battlegrounds-finishers.ts`, `replays/battlegrounds-changes.ts`, `replays/battlegrounds-rest.ts`, `replays/battlegrounds-marks.ts`, `battlegrounds-steps.web.hpr` |
| Duos | 9: tavern, the leaderboard's teams coming with their light, a pass into the portal, a card out of it, the partner's combat, places 1–4 | `replays/duos.ts` |
| Standard | 84: our spell's glow and burst, a hero freezing; a frozen minion and hero in their mist, their ice breaking; a hero's armor coming, standing beside a weapon and an attack gem (a phone too), breaking; signature cards of every frame in the hand and on the table, one out of the hand, taunts of each in stealth, a large one coming and standing; one badge at a place under minions with two keywords, a weapon and a hero power, and its star; an Inspire's badge and the flash of an aura; a taunt in stealth, plain and golden; motes of spell damage and a silenced minion without them; a hand of ten with changed costs (at two pixels a point, on a phone, in English; with the pack's own cards on a wide screen and on a phone both ways) over silenced and stealthed minions, the rope at the end of a turn with a quarter burnt and the smoke as its time is out, the aim of a spell and a hero power, Fatigue twice, mulligan, quest, weapon, golden and dormant, a secret going off, frozen and immune, fatigue, Discover, defeat, victory, phone upright; 22 moments of the events of a game (the heroes' fall, cards out of and into the hands, a healing, a buff, our secret waiting for the opponent's card and its banner after it, the smoke of fatigue, a crystal's birth, a weapon's glow, deaths, the hero power's flips); a golden hero power of each side as it turns over and face down in the other's turn; cards of two classes in the hand, crystals going out, a crystal's lock at the step's end and shutting in the next step, the end turn button green and half-way over, a location ajar, the glow of an empty deck; the bolt under a minion that triggers, a secret set off by a hero power, a large blow on a hero by the standard game's thresholds, the minions thrown up by a mega one; the column of played cards with a secret face down, after it went off, full, on a phone upright | `replays/standard.ts`, `replays/standard-hand.ts`, `replays/standard-events.ts`, `replays/standard-ice.ts`, `replays/standard-objects.ts`, `replays/standard-rest.ts`, `replays/standard-rope.ts`, `replays/standard-golden.ts`, `replays/standard-history.ts`, `replays/standard-marks.ts`, `replays/standard-signature.ts`, `replays/standard-armor.ts`, `replays/standard-badges.ts`, `synthetic-constructed.hpr` |
| Wild | 8: a golden location open and closed, secret in its sheath and locked, the "?" of both sides' secrets, location played, its doors, both sides | `packages/scene/test/locks-game.ts` |
| Arena | 4: spell, victory and defeat with the run's score, phone upright | `replays/arena.ts` |

The replays in `replays/` are written by hand. Never put a player's game, name or BattleTag there.

To add a scene: add a line to `scenes.ts` (and events to a replay if none has the thing), run
`update --only <its name>`, look at the picture. `kind` is the kind of the step; `test/goldens.test.ts` checks it in
CI, so a replay whose steps moved fails there. After an edit of a scene or its replay `check` asks for its golden
again.

A scene of step 0 with a `t` presses Play instead of the arrow: only a Constructed game plays its first step.

## Not covered

- The game itself: a golden is what the player drew before, not what Hearthstone draws.
- What a frame costs: docs/frame-cost.md.
- Motion between the moments shot, sound, and anything a click opens (menus, settings, card preview).
- Firefox and Safari; the card site's real pictures.
- CI: it has no pack, so it checks the list, the replays and the comparison, not the pictures.
