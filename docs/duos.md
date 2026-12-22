# Battlegrounds Duos replays

The site player and the app share one HPR reader, one scene and the same Duos controls in Russian and English.
This page updates the description of friendly rows in [scene.md](scene.md) and adds two moves to [hpr.md](hpr.md).

## What can be shown

| What the player receives | What the viewer can show |
| --- | --- |
| A Battlegrounds HPR4 with no Duos marker | The usual local view. No team controls. |
| An older upload with `summary.mode = "Duos"` or `summary.gameType = "GT_BATTLEGROUNDS_DUO"` and no partner events | The local view and a short notice that the file has no partner board. |
| A Duos HPR5 with `E id P PLAY pos card MINION …` in a fight | The recorded partner minions, including their slot order, stats, keywords, damage and deaths. Local minions occupy a separate row. |
| A Duos HPR5 with an explicit pass or receipt in the tavern | The direction, the card when visible in our hand, and the recorded hand and gold changes. This also works in a file with no partner combat view. |

The Companion recorder identifies the partner in combat by the friendly hero change and the Duos team. The
recorded partner row belongs to that fight. The replay has no partner tavern, hand, hero power or list of
actions away from the table; the partner's hero is known by its card id alone ("The end of the game" below). The local hero, hand and trinkets remain local when inspecting the other row.
The opponent is the one shown in the file. The viewer never constructs a second opponent from the lobby.

Older versions of Companion's `ReplayUpload.WithoutPartner` removed side P, changes to its entities and moves
involving them before writing HPR4. An upload with that information removed stays local-only. The site needs
to supply the sanitized HPR5 text in the usual replay response to show the partner board and transfers.
No additional API request or private log is required.

## The end of the game

`R place` is the team's place (1-4). The end screen is the client's Duos frame of it: the two crowns for 1st, the
laurels for 2nd, the bitten bagels for 3rd and 4th, with the pack's words of the place («2-е место!», "2nd Place!!").
Since 2026-12-21 Companion writes the line for the Duos games whose log has no `PLAYSTATE` too, after the `f` of the
last combat; a file without it ends on its last step, as before.

Our hero stands on the right of the frame, the partner's on the left: the header's `summary.partnerHeroCardId`, the card
id of the partner's leaderboard row. Its picture is loaded ahead with the step's others; it is no card under the cursor.
A file without the field, or with one that is no card id, shows the partner glyph in its place. No name or BattleTag is
read or shown.

## The leaderboard

The client has one tile for the two heroes of a team, `PlayerLeaderboardTeamDuo` (`actors."leaderboard.team"`, in packs from
2026-12-22): both portraits in one frame, one health and armor bar between them, one place icon (two crowns for the first), one
skull. `packages/scene/src/duo-teams.ts` draws it as two objects, `team:<slot>`, each on its own portrait, so a hero is pointed
at and previewed as before; the upper one draws what the two share. The swords stand by the hero who fights.

The file has a line for each hero and no word of the teams. Two heroes are a team when they stand on the same place in most of
the frames that show both, more often than either does with anyone else; our own partner is the header's `partnerHeroCardId`.
If one hero stays without a partner, or the pack has no team tile, every hero has a tile of their own, as before.

| What | From where |
| --- | --- |
| The parts, the frame's colours, the 0.196 the next opponents' tile stands out by in 0.25 s | the prefab and its FSM |
| The turquoise light over a tile that comes, 1.9 s, once | clip `Bacon_TilePlayer_Spawn_glow`; the Animator is on in the prefab. Not when a replay opens on a later step or is sought |
| The ring round the next opponents' tile while it stands out | `leaderboard.team.next` |
| The step from tile to tile: two solo steps, so four teams fill the column of eight heroes | допущение: the client's code places them |
| Which hero of a team is the upper one: the lower slot | допущение: the client's code |
| The frame round one hero of the two (`m_innerFrameMesh`), the grey over a portrait (`m_portraitOverlay`) | not drawn: both are off in the prefab and only the client's code shows them |

## Card transfers

Two optional moves extend HPR5 during the shop phase. They use the same positive HPR entity numbers as other
moves. The recording must confirm the transfer itself. A buy, a disappearing card, a gold change or a newly
shown card alone provides no evidence of a transfer.

```text
M PASS 3
X 3
V L RESOURCES_USED 4
M RECEIVE 7
E 7 L HAND 1 BGS_061 MINION ATK=3 HEALTH=1
```

* `Pass` takes the outgoing card from our visible hand immediately before the move. The very next line removes it with `X`.
* `Receive` requires a matching `E` for a new card in our hand on the very next line. The partner's hand is never read.
* `M PASS -` and `M RECEIVE -` carry a confirmed direction without a known card. A missing or unsuitable
  entity also gives a direction-only caption. There is no invented picture, name, animation, price or hand slot.
* Each accepted move is a single replay step. Ordinary changes still determine the cards and gold at the end of
  the step. Older files keep their step numbers. No pass is inferred from old events.

The arrows in the strip and the small team badge on the right indicate direction and destination. The card goes through
the portal (below); with a pack that has none it flies to the badge or from it, a playback cue. It is the actual hand card
that entered or left, and is skipped during a seek or with reduced motion. The strip stays readable in those cases. A tap or click on a known transfer pauses playback and
opens the pack's localized card, using the same golden render and live stat overlays as the hand preview where
available. Tap again or press Escape to close. Moving to a different step or playing also closes the card.
If a render is missing, the caption still works.

### The portal

`BaconFX_Duos_DeckPortal` (`spells."duo.portal"`, in packs from 2026-12-22) stands in the tavern with the partner's hero in it
(`partnerHeroCardId`; the prefab's plasma without the field). `render/duo-portal.ts` draws it, `duos.ts` moves the card.

| What | From where |
| --- | --- |
| Its place, `Zone_Friendly_Deck` | the zone is the client's; that the prefab keeps its own size there is a допущение (its rim fits the socket of the board) |
| Blue at rest, green in 0.2 s, 1.1 of its size in 0.4 s (`easeOutCirc`), the cone and its motes | the FSM's states `BlueState`, `GreenState`, `VacuumOn`, `VacuumOff` |
| A card goes in: straight to the portal's point and to scale 0, 1 s, `EaseOutQuad` | FSM `Card_Hand_Ally_PortalEnter` (253); the step is 150 ms longer for it |
| The portal is green, with its cone, from the start of the pass until the card is in | допущение: in the client that is while the player holds the card, which the file does not say |
| A card comes out: the wave, the flash and the motes of `ReuseFX_Generic_SpawnToHand_FromBGPortal_Super` (258) | the prefab and its clip; that they lie on the portal's face is a допущение |
| Its flight to the hand: the way in, backwards, within the step (850 ms) | допущение: the client's code moves it |

Not drawn, as the client's code turns them on and the file does not say when: the partner's health and armor by the portal, the
price of a pass, the hourglasses, `GrowPortal` and `ShrinkPortal`. In a combat there is no portal (not checked against a
recording).

## Board focus and seeking

The HPR reader indexes both rows for each combat step. A visible friendly minion acting or being targeted
selects its row. A friendly death, then the previous focus in the same fight, give the fallback. The first
appearance of P starts on the partner unless the action identifies a local minion. At combat start, batched
deaths on a departing board give priority to the surviving row. An absent P row restores the local view.
A last recorded death can show an empty row for that step. A new tavern, fight or end clears any remaining
partner entities even if the file lacks a cleanup `X`.

When the partner fights first, the recorder often removes our row until we join the fight. If our last tavern
of this turn has a visible board, the **Before fight** button shows that exact earlier snapshot, including Bob.
It never places those minions opposite the current opponent or uses them for animation, damage or targeting.
The timeline remains on the selected combat step. Once our combat row appears the earlier view is retired,
including after a confirmed last death. When neither view is available the local button is disabled with a dash.

The crossed swords mark the board playback follows. The highlighted button marks the row currently on the
table. Selecting a board pauses on this step and settles any running animation. The caption identifies the
inspected board until you select **Back to fight**, press Escape or select the board with the swords to return.
Play, forward, back, scrubbing and the host's `hp-replay-goto` use the recorded focus again. The previous
state for a hit is taken from the same row as its defender, so health changes at impact. Changing rows does
not create summons or deaths.

The strip reserves the same space throughout a Duos replay. At narrow widths the two buttons keep their
names and counts, while the miniature portraits are hidden. Both buttons work with touch, Enter and Space.
The canvas and timeline announce the selected board. A manual switch leaves the step and turn unchanged
and sends no duplicate `hp-replay-step`. Card inspection reports `side: "partner"` or `"friendly"` through
the existing `hp-replay-card` message. See [player.md](player.md) for the host interface.

## Verification

The C# parity fixture `duos-partner.web.hpr` covers an older HPR5. The hand-written `synthetic-duos.hpr`
adds transfers in both directions, a focus change on attack, defence and trigger, a new tavern and two
direction-only steps.

On 21 December, Companion `2f1d38f4` imported four separate anonymized partial game logs through the replay
check. The HPR5 files contain 2,107 steps and 43 combats. The local hero is present at all 43 starts. Partner
minions occur on 620 steps in 37 fights. Both rows have survivors on eight steps. The viewer can show the
previous tavern on all 365 steps that lack a local combat row. A controller change during combat does not
reveal a private hand card. A public summon can be shown without granting access to the hand it came from.

The tracker matched the outcome and damage in all 39 completed combats, including 11 wins by the partner.
The remaining four have no closing event. The logs have no final match result or explicit transfer marker.
Transfer playback in both directions is verified with the synthetic file. See the [beta checks](beta-checks.md).

For a manual check, use the existing pack via `HP_ASSETS_DIR` and the [player dev server](player.md).

* Open `/?src=/fixtures/synthetic-duos.hpr&lang=ru` and step through indices 2–5 for buy, pass, receipt and play.
* Open `/app.html?src=/fixtures/synthetic-duos.hpr&lang=en&embed=app&step=9`. Inspect the partner, seek to 9
  again, then visit step 14 and rewind to 7. The tavern has no partner row. Step 7 follows the partner.
* The suite `packages/player/e2e/duos.spec.ts` runs in Chromium with the local pack and a same-origin fixture
  for the site's API. It checks mobile touch, reduced motion, localization, both seven-slot rows, the host bridge,
  playback to the end and legacy files. It blocks external requests. Set `SHOTS_DIR` for optional local screenshots
  of the fixtures. Set `HP_DUOS_DIR` to an external directory of Companion Duos exports to run the additional
  capture check. The test serves those files from memory, without adding them to the project. With the same
  variable, `packages/scene/test/duos.test.ts` also checks every recorded slot and hit target at 320 and 1600 px.

From `packages/player` on the shared Windows machine, run just this suite through the project check queue.

```powershell
$env:HP_ASSETS_DIR = 'D:\Hearthpulse\hs-assets'
powershell -NoProfile -ExecutionPolicy Bypass -File ../scene/scripts/run-locked.ps1 node ../../node_modules/@playwright/test/cli.js test e2e/duos.spec.ts --workers=1
```
