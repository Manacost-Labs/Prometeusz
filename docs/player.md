# Player (`@hearthpulse/player`)

The shell around the board: loads a replay and the asset pack, shows every loading and error state, and plays the
replay on the scene (`@hearthpulse/scene`) with the panel, the timeline and the keyboard. Design:
`reference/tasks/TASK-2026-12-05-web-replay-player/design.md` (§Р3, §Э2, §П2–§П7, «Состояния», «Тексты»).

Coliseum and Joust are ideas only: their code was not read.

## Run it locally

```
npm install
npm run dev                       # http://localhost:5173/
```

| Variable | Default | What |
|---|---|---|
| `HP_ASSETS_DIR` | `D:\Hearthpulse\hs-assets` | the folder with `current.json` and `<build>/` (the pack is never in git) |
| `HP_SCENE_DIR` | `…\TASK-2026-12-05-web-replay-player\research-3d\out\scenes` | the R3D scene export, until the pack has its `scene` section (as `packages/scene` serves it) |

The dev server (`packages/player/vite.config.ts`) serves:

| Path | From | Caching |
|---|---|---|
| `/replay-assets/…` | `HP_ASSETS_DIR` | `current.json` no-cache, the rest an hour |
| `/scene-data/…` | `HP_SCENE_DIR` | no-cache |
| `/fixtures/…` | `packages/hpr/test/fixtures/` | no-cache |
| `/api/…` | proxy to `https://hearthpulse.net` | as the site answers |

`dev/serve-folder.ts` serves GET and HEAD only (a read error ends that response, a dropped request closes its file),
nothing outside the folder and no path with a part starting with
a dot (the pack's `.cache`, `.staging`).

The dev page (`index.html`, `src/main.ts`) opens a replay by its button, by a file dropped anywhere on the window,
by `?src=<path on this host>` (another host is ignored) or by `?id=<10 base62>` (the site's replay through the proxy).
`?lang=en` switches the language; the choice is kept. A new file or language replaces the player, paused; a language
switch keeps the step.
A host can serve missing card pictures itself by setting `?cdn=<path on this host/>` or the
`cardImageBase` option of `mountReplayPlayer`. Cards in the pack still load locally. For missing
pictures the scene requests `<base><cardId>/thumb.webp`, including during preload, and the hover
preview requests `<base><cardId>/full.webp`. The custom host replaces the default CDN and the
Manacost fallback. The query accepts only paths on the same origin. A square image supplies
portrait art and does not appear as a full card.

## Embedding: `mountReplayPlayer`

```ts
import { mountReplayPlayer } from '@hearthpulse/player';

const player = mountReplayPlayer(element, {
  source: { kind: 'site', id: 'Ab3dE6gH9k' },   // or { kind: 'url', url } / { kind: 'text', text }
  assetsBase: '/replay-assets/',                  // default
  cardImageBase: 'https://cdn.hearthpulse.net/api/card-image/', // default
  lang: 'ru',                                     // default
  autoplay: false,                                // default
});
player.seek(10);   // a step index from 0, as frame.index
```

The player fills `element` when it has a height (the board is the largest 16:9 box above the panel and the footer);
an element without a height gets a 16:9 board at its width. The panel's gear holds the viewer's picture quality and
animation (see "Controls"). The layout follows the player's own width: `wide`
(≥ 1280 on the web, ≥ 1024 in the app), `compact` (640 up to that breakpoint), `narrow` (< 640).
The web player keeps the caption on a separate row until the full toolbar and action fit.
In the narrow layout that row always has room for three lines (54 px): the action is whole («Вы выбрали: … · вместо: …»)
and a step with a shorter one moves neither the panel nor the board. The app's embed has the same three lines when it is
narrow, and two in its bar when it is wide. An action longer than its place still ends in an ellipsis, and then the line
is a button: a click or Enter opens the whole text over the board, Esc or a click elsewhere closes it (`Panel.checkCaption`).
Short labels keep the current turn visible, with the full description on hover and for screen readers.

`{ kind: 'site', id }` reads `GET /api/v1/replays/<id>` on the same host (`{ id, kind, createdAt, header, text,
cardNames }`). Card names for captions: the pack's `cards.json` in the interface language, then the site's
`cardNames` (Russian), then «Неизвестная карта».

## In the Hearthpulse app: `app.html`

`npm run build -w @hearthpulse/player` builds one page, `packages/player/dist/app.html`, with relative addresses
(`base: './'`), so it works under any path a server gives it. The Hearthpulse app copies `dist/` next to itself,
serves it on 127.0.0.1 together with the pack and the replay, and opens the page in its own window (WebView2 in WPF,
`NativeWebView` in Avalonia) or in the system browser. The whole window is the player.

| Query | Meaning | Default |
|---|---|---|
| `src` | the replay (`.hpr`, text or gzip) | none: the "no replay" state (a tab of its own: the start screen) |
| `id` | a replay shared on the site (10 base62 characters): `/api/v1/replays/<id>` of this host; `src` wins | none |
| `assets` | the pack's folder (with `current.json`) | `replay-assets/` beside the page |
| `lang` | `ru` / `en` | `ru` (a tab of its own: the viewer's last choice, else the browser's language) |
| `step` | the step to open on, from 0 | 0 |
| `turn` | without `step`: the first step of this turn (`0`: the start, the hero choice or the mulligan); a turn the game lacks is ignored | none |
| `autoplay` | `1` plays at once | off |
| `share` | `1` offers the link to the moment in the gear, `0` never | a tab of its own, not on a loopback host |
| `cdn` | a folder that serves the card pictures | the CDN |
| `turnlist` | `0` hides the panel's line of the turn and its list of turns (a host that lists the turns itself); the turn's arrows and keys stay | `1`: shown |

Every address must be of the page's own host; an address of another origin, or a folder with `..`, is ignored
(`src/app-query.ts`), so a link cannot make the page load from elsewhere.

On every new step shown (once per step, and the first one after a load), app.html tells its host
`{ type: 'hp-replay-step', step, turn }`: `step` from 0, `turn` the game's turn of that step's segment (0 for the
start and the mulligan). So the app's Replay tab follows the board (`tellHost`, `src/app-query.ts`). The first bridge
there is used:

| Host | Bridge | The app reads |
|---|---|---|
| Avalonia `NativeWebView` (every system) | `window.external.invokeCSharpAction(json)` | `WebMessageReceived`: a JSON string |
| WebView2 (WPF) | `window.chrome.webview.postMessage(object)` | `CoreWebView2.WebMessageReceived`: `WebMessageAsJson` |
| A frame of the page's own origin (the site) | `parent.postMessage(object, origin)` | `message` event |

A browser tab has none of them and sends nothing. A host that throws does not stop the player.

### A page of its own

Opened in a browser tab of its own (`isStandalone`, `src/app-query.ts`: not `embed=app`, not in a frame, no WebView2
or Avalonia bridge), app.html is a player of its own (`src/shell/`). Everywhere else nothing of this applies: the
app's window and the site's frame keep the player's own "no replay" card, their address and their language.

- **Start screen** without a replay (`src/shell/start.ts`): drop an `.hpr` anywhere on the window or choose it (read in
  the page, never uploaded), or paste a link: a site code (10 base62 characters), a site page `…/replay/<code>`, any
  address with `?id=<code>`, a player's address with `?src=` of this host (opened on its `step` or `turn`), or an
  `.hpr` of this host. Anything else says «Это не ссылка на реплей Hearthpulse». RU/EN at the top; the choice is kept
  (`hp-replay:lang`) and written to the address.
- **Files later**: a file dropped on the window replaces the replay; an error card of a wrong or missing replay offers
  another file; the gear's «Открыть другой реплей» shows the start screen over the replay (paused, out of focus) with
  «Вернуться к реплею» (Esc).
- **The address follows the step** 0.6 s after it settles (`history.replaceState`, no history entries): `step=<n>`,
  `turn` goes; a reload opens there. A dropped file leaves no `src`.
- **Link to the moment** (the gear, «Скопировать ссылку на момент»): this page's address with `step`, without `turn`,
  `autoplay`, `embed`, `turnlist` and `share` (`momentUrl`). The clipboard first; a page that may not write there gets
  the link selected in a field to copy by hand. Offered only for a replay with an address (not a file) and only where
  `share` allows: by default a tab of its own on a host others reach (a loopback host such as the app's own server is
  no use to anyone else). The site's `/replay/<id>` has no step of its own, so the link is the player's page; a host
  that frames app.html may pass `share=1`.

### Embed and the host's theme

`?embed=app` is the player inside the app's own page (its Replay tab): one compact bar under the board, 32 px square
controls in the order previous turn, step back, play/pause, step forward, next turn, then ×1/×2/×4, sound and volume,
shortcuts, full screen; a thin timeline (hover names the turn, a click goes there); the step's action on up to two lines (a
longer one opens whole by a click or Enter); the rights line in one small line (its whole text in its tooltip). Sizes are fixed, so
nothing moves while it plays. Keys: ←/→ a step, Shift+←/→ or ↑/↓ a turn, Space, Home/End, 1/2/4, F, ?.

The line of the turn (it opens the list of turns) fits the room the bar leaves it: the whole line («Ход 5 · Ход
соперника»), with less room the turn alone («Ход 5», or «Муллиган», «Конец игры»), with almost none no box at all.
Under 760 px wide the speed is one button that cycles ×1 → ×2 → ×4 and the volume slider goes (the sound's toggle
stays), so a 670 px board (the app's 1000 px window) still shows «Ход 5». `?turnlist=0` hides the line and the list.

The host's theme colours everything outside the board (the board stays the game's art); a token not given is
Graphite, the app's own. In the address (`#` as `%23`, or a bare hex):

| Query | CSS | Graphite |
|---|---|---|
| `bg` | the stage around the board | `#0d0f12` |
| `surface` | the bar, popovers | `#15181d` |
| `border` | lines, outlines | `#2b313b` |
| `text` | text, icons | `#e7e9ec` |
| `muted` | secondary text | `#9aa2ad` |
| `accent` | play, position, focus, the current turn | `#4c8dff` |
| `accentText` | text and icons on the accent | `#0b1730` |
| `radius` | corner radius in px, 0..16 | `0` |

A colour is `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` or `rgb()`/`rgba()` of numbers; anything else is dropped. The host
may send, through WebView2 (`PostWebMessageAsJson` or `PostWebMessageAsString`), a parent frame of the page's own
origin (`postMessage`), or a script it runs (`window.hpReplay.message(objectOrJson)`, for Avalonia's `NativeWebView`):

- `{ type: 'hp-replay-theme', tokens: { bg, surface, border, text, muted, accent, accentText, radius } }`: the whole
  new theme (send it again on every theme switch; a token left out goes back to Graphite);
- `{ type: 'hp-replay-goto', step }`: show that step (from 0); sent before the replay is up, it is the step to open on.

### What the host hears

Every message goes by the same bridge as `hp-replay-step` (the table above): Avalonia gets a JSON string, WebView2
and a parent frame an object. A message the host does not know it may ignore; a host that throws does not stop the
player. In order:

| Message | When | Fields |
|---|---|---|
| `{type:'hp-replay-progress', loaded, total}` | as the load starts (`loaded: 0`) and as each part is done | `total` is 5: the replay, the pack's manifest, the card names, the Constructed texts, the scene; `loaded` only grows |
| `{type:'hp-replay-ready', mode, steps, turns}` | once the board is up, before the first `hp-replay-step` | below |
| `{type:'hp-replay-step', step, turn}` | every new step shown | as above, unchanged |
| `{type:'hp-replay-card', cardId, zone, side}` | the pointer rests on a card, or a tap on it | below |
| `{type:'hp-replay-card', cardId:null}` | the pointer leaves the card or the board, or the board goes | |
| `{type:'hp-replay-error', code, detail}` | the player stops on an error card | below |

`hp-replay-ready`:

- `mode`: `'battlegrounds'` or `'constructed'` (Standard, Wild, Arena);
- `steps`: the number of steps (`step` runs 0..steps−1);
- `turns`: `[{turn, firstStep, lastStep, kind, side, combatStep?, result?}]`, in order, covering every step once. `kind`: `'start'`
  (the hero choice, the mulligan), `'turn'`, `'end'`. Battlegrounds: one entry per tavern with its combat, `side`
  null, `combatStep` the first recorded combat step when present, `result` the combat's `'WIN'`/`'LOSS'`/`'TIE'` (none for a combat cut off). Constructed: one entry per side's
  turn, `side` `'friendly'` or `'opposing'` (so turn 1 has two entries), null for start and end.

```json
{"type":"hp-replay-ready","mode":"battlegrounds","steps":412,"turns":[
  {"turn":0,"firstStep":0,"lastStep":2,"kind":"start","side":null},
  {"turn":1,"firstStep":3,"lastStep":21,"combatStep":14,"kind":"turn","side":null,"result":"WIN"}]}
```

`hp-replay-card`, for the app's own card tooltip: told once the pointer has rested 150 ms, at most four times a
second, and only when the card changes. `cardId`: the game's card id (`BG_FLOOD_123`). `zone`: `hand`, `play` (a minion
or a location on the board), `hero`, `hero-power`, `weapon`, `secret`, `tavern` (Bob's offer and a tavern spell),
`choice` (a discover, the hero choice), `leaderboard`, `trinket`, `other`. `side`: `friendly`, `opposing`, `bob`,
`partner` (Duos), or null (a choice, the leaderboard).

```json
{"type":"hp-replay-card","cardId":"BG_FLOOD_123","zone":"play","side":"friendly"}
```

`hp-replay-error`: `code` is one of

| `code` | When | The card the player shows |
|---|---|---|
| `pack-missing` | `current.json` or the manifest cannot be fetched (404, no file) | «Нет пакета графики» (app: no word of the connection) |
| `pack-broken` | a pack file that is not what it should be: bad JSON, a bad build name, a manifest without images, a scene file that does not load | «Пакет графики повреждён» |
| `pack-version` | the manifest's `schema` is a number other than this player's (1) | «Пакет графики другой версии» |
| `replay-unsupported` | the file is no replay, a replay of a kind or version this player does not read, no steps, too large | the replay's own card |
| `webgl` | no WebGL, or its context lost | WebGL card |
| `other` | not found, the network, anything else | its card |

`detail` is for the log, not for the user: `assets:<what>` for the pack (`assets:manifest.json: <reason>`,
`assets:schema 2`, `assets:scene`), else the error card's kind (`not-replay`, `network`, …). In `?embed=app` the error
card is compact (at most 360 px wide) in the host's theme, so the host may keep it or lay its own over it.

```json
{"type":"hp-replay-error","code":"pack-broken","detail":"assets:manifest.json: not JSON"}
```

Battlegrounds is the player's first mode: hero choice, taverns, every combat (attacks, deaths, triggers, the damage)
and the end are played from the `.hpr` frames (`e2e/shots.spec.ts`); there is no `replay-unsupported` for a
Battlegrounds game the app records.

### Preload: `files.json`

The app may download the pack ahead, so that a replay opens without waiting and without the network. The contract
(the pipeline writes it, `python -m hp_assets.files <assets>/<build>`; the app does the download):

1. `GET <assets>/current.json` → `{"build": "37.2.2.260747"}`. The build name matches `^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$`; anything else is a
   broken pack.
2. `GET <assets>/<build>/files.json` →
   `{schema: 1, build, manifestSha256, count, bytes, files: [{path, size, sha256, group}], compressed: [{path, size, sha256}]}`.
   `path` is relative to `<build>/`, with `/`, never `..` (reject one that is not). `group`: `core` (what the board
   needs to open: the root JSONs, `scene/`, `text/`, `fonts/`, `materials/`, `models/`, `textures/`, `ui/`, about
   75 MB) or `cards` (card art, renders, sounds, Constructed cards, fetched as a card comes). `compressed` lists the
   `.br`/`.gz` copies beside some files: the player never needs them; the app's server may serve them.
3. For each file the local copy lacks or whose SHA-256 differs: `GET <assets>/<build>/<path>`, check `size` and
   `sha256`, write to a temporary name, then rename. `core` first lets the app open a replay sooner, but the player
   expects the whole `files` list: switch only when every file is checked.
4. Check `manifest.json` against `manifestSha256`, then write the local `current.json` last: that is the switch to
   the new build. Keep the old build until the switch; remove it after.

A new game client is a new `<build>` folder; a rebuild of the same build may change some of its files, and
`files.json` is written again with them (by every step that rebuilds a part of the pack; `verify` fails a pack whose
index is of other files), so compare by `sha256`, not by name or date. The built pack of 37.2.2.260747 is 61,428 files, 1.6 GB; `files.json` itself is 9 MB, with `files.json.br` (2.3 MB)
and `files.json.gz` beside it as for every JSON of the pack.

## On the site: `/replay/<id>`

hearthpulse.net serves the same `dist/` at `/replay-player/` and the pack at `/replay-assets/` (both folders on the
site's server, never in a repository; the site's `docs/specs/web-replays.md`, "3D player"). Its page `/replay/<id>`
frames `/replay-player/app.html?id=<id>&assets=/replay-assets/&lang=ru`.

During playback in a site iframe, `hearthpulse-replay:layout` reports `panelHeight` in whole CSS pixels when
the controls, Duo strip or notice change height. The parent reserves this space below the 16:9 board. No height
is sent to a top-level window, in full screen or with `embed=app`.

In a frame of its own origin, app.html posts `{ type: 'hearthpulse-replay:state', state, error }` to the parent on
every state change (`state`: `loading`, `ready`, `error`; `error`: the `data-error` kind of the table below, else
`null`), with the page's own origin as `targetOrigin` (`tellFrame`, `src/app-query.ts`). The site hides the frame on
every error card except `network` and `webgl-lost` (they offer Try again) and keeps its 2D timeline. A top-level page (the app's window, a browser
tab) sends nothing.

## Loading and states

Sizes come first: a picked file by its size, an answer by its `Content-Length` and then by the bytes read so far (the
rest is not read). Every request has 10 s until its headers and then 10 s without a byte of the body: a slow body
that keeps coming is not cut. On the built `app.html`, a small entry module (`src/load/boot.ts`) checks for a source and WebGL 2
before the rest of the player finishes downloading. The first mount takes its pending requests and byte counter.
A retry, a language switch or another file cannot reuse this handoff. The replay and the pack (`current.json`,
then `<build>/manifest.json`, every other pack file only under `<build>/`) load side by side. The player
requests `cards.json` as soon as it has the manifest, while the replay is
still read (`src/load/source.ts`, `src/load/pack.ts`). `cards.json` goes to the scene in `SceneOptions.cards`, so it
is fetched once; when it does not come the player passes `cards: null` and plays without the pack's names (the scene
does not fetch it either). A part that failed forgets itself: one Try again asks again for every failed part and keeps what came. The
loading card appears after 160 ms and names the stage loading is at (the replay, then the board and cards); a light
runs along its bar while a stage loads (not under reduced motion), and a line under it counts the bytes of the replay
and the pack received so far («Загружено 12,4 МБ», `src/shell/meter.ts`: the page's `fetch` counts the bodies as they
are read, cancelling still cancels the download). Any
exception while loading or a step the scene cannot show ends in the `unknown` card, never an endless loading card.
A step that waits for its textures (the scene's `waiting` event, at most `SHOW_WAIT_MS` 2.5 s) gets a small loading
card over the frame on screen past `WAITING_CARD_MS` (300 ms): the stage's title, no bar, no veil, `role="status"`; it
goes as soon as the wait ends (QA P4g Q2).

| State (`data-error`) | When | Action |
|---|---|---|
| `not-replay` | not an `.hpr` | picker: Choose another file |
| `unsupported` | `HPR1`, `HPR6` (until format 6 is read), `HPR7`+ | picker: Choose another file |
| `constructed` | not produced since P4r (a Constructed game plays); kept for an embedding that wants it | picker: Choose another file |
| `no-steps` | Battlegrounds `HPR2`/`HPR3`, or a file without steps (a Constructed one without a card too) | picker: Choose another file |
| `too-large` | a gzip file or answer over 512 KiB, a text one over 8 MiB, a site answer over 16 MiB (all before they are read); text over 100 003 lines, or a ceiling of `@hearthpulse/hpr` met before the first step | picker: Choose another file |
| `not-found` | 404 from the site or `?src` | picker: Choose another file |
| `network` | site unreachable, 5xx, timeout, not JSON | Try again |
| `assets` | `current.json`, the manifest or the scene's pack | Try again (the dev server: names `HP_ASSETS_DIR`) |
| `no-gzip` | a gzip file in a browser without `DecompressionStream` (Safari before 16.4) | picker: Choose another file |
| `webgl` | no WebGL context | — |
| `webgl-lost` | the scene lost its context (`webgl-lost`) | Try again (a new canvas and scene; replay, pack and step kept) |
| `unknown` | a picked file that can no longer be read, any other exception | Reload the page |

"picker": a page with a file picker (`pickFile`: the dev page, app.html in a tab of its own). The line naming
`HP_ASSETS_DIR` is in a dev build only. A cut-off recording (`truncated`) plays with a dismissable banner. The error card sits in a `role="alert"` container
that is in the page from the start; the panel hides while it shows.

## A Constructed game (P4r)

The player reads either kind (`parseReplay`): a Standard, Wild or Arena game plays on the Constructed table of the
scene (`docs/scene.md`, "The Constructed table") with the same panel, keys, full screen and list of turns
(`src/player/view.ts`: `ReplayView` gives each kind's spans, turns and captions; `src/ui/constructed.ts`).

- **Timeline.** The mulligan (with the game's start), then each side's turn from its `TurnStart`, numbered by the
  players' turn (game turns 2N − 1 and 2N are turn N): ours light, the opponent's dark; the end with the flag.
  Ctrl+←/→ go span by span, Shift+←/→ turn by turn (a turn is both sides' turns of a number).
- **Turn line.** «Ход 4 · Ваш ход» / «Ход 4 · Ход соперника», «Муллиган», «Конец игры · Победа». The list of turns
  has per number our turn and the opponent's, each with what was played (a card back: «карта»).
- **Captions.** The mulligan («Оставлены: … · заменены: …», then «Новые карты: …»), «Вы сыграли: X → Y», «Соперник
  сыграл: X» (a card back: «Соперник сыграл карту» / «…секрет»), hero powers, attacks, Discover picks, the end.
  Names: the pack's `cards.json`, P2l's `standard/cards.json` (`manifest.standard.cards.file`, loaded for a
  Constructed replay and passed to the scene as `standardCards`), the site's `cardNames`, else «Неизвестная карта»: with
  the pack of P2k a Constructed card has no name on the dev page (its render, from the CDN, shows it). Beside it the
  cards' text in the player's language (`standard/text.<lang>.json`, `manifest.standard.text.<lang>.file`; P4t) for the
  hand cards the scene draws on P2l's table (`standardText`); both come side by side, neither holds the other.
- **Over the board.** The mode and the format where the player picked one, top left (`.hp-match`): «Рейтинговая ·
  Стандарт», «Рейтинговая · Вольный», «Арена», «Подпольная арена» (the app's rule; from the header's summary). On a
  phone held upright it stands on the bare strip under the board; where there is no strip of 28 px (the site's frame),
  and on a phone on its side, in the board's corner on two lines, short of the opponent's hand. On the
  last step, once it stands, the result over the middle (`.hp-end`: «Победа», «Поражение», «Ничья»); when the scene
  draws P2l's victory or defeat screen itself (`ReplayScene.endScreen`, P4t) the card is left out (a tie keeps it).
  An Arena game whose header has the run's score shows it below (`.hp-run`, docs/scene.md).
- **Help and tips** speak of turns, not taverns and combats (`PanelSetup.constructed`, `*Cn` keys).
- **Hover.** A Constructed card the pack does not know (until P2l) is asked of the CDN at once (`full.webp`), never of
  the pack (no 404); a hero is a card too (no Battlegrounds hero card).
- `data-kind` on the player root: `constructed` or `battlegrounds`.

## The look

Everything outside the board is Graphite, the Hearthpulse app's own look, on a page of its own and in the embed alike:
neutral dark surfaces, square corners, one blue accent, one filled button (play). The tokens are at the top of
`src/player.css` (`--hp-*`); each is the host's `--hpt-*` when there is one ("Embed and the host's theme"), and the
surfaces between them are mixed from those, so a light theme holds. What is on (a speed, the step marks) is a plate with
an accent line under it, not a second filled button. Result colours are the timeline's: a green or red line under a
combat, hatching under a lost one. New controls take these tokens: no colour or radius of their own.

### Fonts

Manrope for text, Rubik for numbers, as in the app: `src/fonts.css`, the files in `public/fonts/` (SIL OFL 1.1,
`OFL.txt` beside them, `FONTS.sha256` what they must be). They are the only fonts the repository may hold:
`pipeline/check_no_assets.py` refuses any other. A font that does not load leaves the system's.

## Controls

| Key | Command |
|---|---|
| Space | play / pause; at the last step, watch from the start |
| ← / → | step back (snapshot) / forward (animated, a held key is not) |
| Ctrl+← / Ctrl+→, PageUp / PageDown | start of the previous / next segment (tavern or combat) |
| Shift+← / Shift+→ | start of the turn (again: the previous turn) / start of the next turn (P4p) |
| Home / End | first / last step |
| + (`=`, Num+) / − (`_`, Num−) | speed ×1 ↔ ×2 ↔ ×4 |
| 1 / 2 / 4 | speed ×1 / ×2 / ×4 (P4p) |
| F (А on the Russian layout) | full screen on / off (P4p) |
| ? (Shift with the key of /) | the shortcuts list (P4p) |
| Esc | close the shortcuts list or the list of turns |

Keys are caught on the document before the focused control, except in text fields, with Alt or Meta, with Ctrl and
anything but ←/→, and Space on a button outside the player. A click on the board moves focus to the player root.
Buttons are never `disabled` at the ends (`aria-disabled`), so focus stays on them.

The timeline: spans by step count; combats by result (won green, lost red with stripes, tie outlined, no result
dashed); click goes to a step, a drag over 4 px scrubs (playback held, resumed on release). A skull under the spans
marks the step where the leaderboard first shows a hero dead (by hero, not slot); the hover tip names them.

The turn navigator (P4p) sits beside the speed: ‹ previous turn, the line «Ход 4 · Бой · соперник: …» (a tavern names
the opponent of its turn's combat, design.md «Скрытая информация», 06.12), › next turn; the step's action follows it,
the position on the right is the step alone. The line is a button: it opens the list of turns (`role="dialog"`): per
turn its tavern (tier) and combat (result, opponent, our health and armor on the leaderboard after it), the heroes out
that turn; a pick goes to the segment's first step and closes the list. ↑/↓ walk it, Esc or a click outside closes it,
focus returns to the line. The list is as wide as its rows ask, 460 to 760 px (a phone: the panel's width), and a longer
row wraps, so nothing in it is cut, in the app's embed too. In the narrow layout the line is short («Ход 4 · Бой»), ‹ ›
hide, and full screen takes the shortcuts button's place (when the page allows full screen; an iframe needs
`allow="fullscreen"`).

Full screen (button or F) puts the player root alone on the screen; the panel stays under the board (an overlay would
cover the hand and the gold at the table's bottom). While playing, a pointer still for 2.5 s over the board hides; with
a mouse the panel and the rights line fade out too, keeping their place (the board never moves), and come back on a
move or a key; a pointer over them or a keyboard focus in them keeps them. A touch screen keeps them (a tap must not
land on a control it cannot see).

The gear (`.hp-appearance-button`, «Настройки»; `src/ui/settings-menu.ts`) opens a dialog: picture quality (`auto`: the
device's pixel ratio up to 2, on a phone up to 3, switching to low quality automatically on software renderers such as SwiftShader; `high`:
at least 1.5, sharper names and stats; `low`: capped pixel budget with no 1.5× supersampling while keeping a minimum
horizontal resolution on phones so card text and numbers stay legible, anisotropy 1, no MSAA, no projected shadows, no
leaderboard/summon glow or board crossfade copy, no particle effects and simplified multi-texture shaders), animation
(as the system, less, full; the viewer's choice over `prefers-reduced-motion` for the board and the panel's own
animations, `data-hp-motion` on the page), the language where the page lets the viewer choose it, the table's look for
Battlegrounds (board, bartender, lighting; docs/board-appearance.md), help and shortcuts (outside `embed=app`), the link
to the moment and another replay (a page of its own). When `auto` detects a software renderer it shows a status hint
under Quality; during playback on a slow hardware GPU (`FpsMonitor`, sustained < 20 FPS), a dismissible banner offers
switching to low quality. Quality and animation are kept (`hp-replay:quality`, `hp-replay:motion`); Esc or × closes the
dialog, focus returns to the gear. The app's embed (`embed=app`) keeps the buttons its bar had: the gear only where the
palette was (Battlegrounds), so a constructed game's line of the turn keeps its room.

The timeline's tip previews the step under the pointer, and under the finger while a drag scrubs: the span (with the
heroes out) and «Шаг N / M · <the step's action>».

On a touch screen every control of the panel, popovers and start screen is at least a 44 px target (play 52, or 46 in
short landscape; the narrow row's columns shrink together below 390 px; the portrait timeline is 44 px tall). Both
`app.html` and `index.html` use `viewport-fit=cover` and `100dvh`, padding the stage, panel, footer, Duos strip,
popovers and start screen with `env(safe-area-inset-*)` so notches, Dynamic Islands and home indicators never cover the
board or controls (`src/ui/mobile.css`). In portrait narrow mode without sound, the gear moves to column 6 beside the
step count so the turn plaque gets columns 1–5 and grows for wrapped two-line labels; the turn list stacks tavern and
combat on narrow screens, with sticky close headers across popovers. A finger as the main pointer (`isTouch`,
`src/ui/pointer.ts`: `(pointer: coarse)`, never in `embed=app`) has its own texts (`*Touch` keys): the help is «Справка»
with the panel's buttons and what they do, no keys, no hover, taps on the timeline; its button is a question mark; the
start screen asks for a file on this device or a link. The `?` of a keyboard beside a tablet still opens the shortcuts. A short landscape window (≤ 440 px high, ≥ 640 px wide — including iPhone 15 landscape 734×343 and Pixel 8
landscape 863×360) gives the board the height: the rights line is set smaller and tighter (whole, never cut), the start
screen lays out drop zone and link form side by side, and the controls, turn plaque and step count share one row under
the timeline (the speed is one button, the turn's arrows and volume slider hide; on a touch screen the shortcuts button
too, while Help stays reachable from the gear).

**Portrait** (`src/player/board-size.ts`). On a touch screen in the narrow layout, where the stage is taller than 16:9,
the canvas keeps the stage's width and grows taller (393 x 283 instead of 393 x 221 on an iPhone 15), and the scene
cuts the empty sides of the 16:9 frame: the table with the leaderboard or the decks takes about 95 % of the width
instead of 74 %, and everything on it is 1.28 times larger. A phone on its side, a computer's window of any width, the
app's embed (`embed=app`) and an element without a height of its own keep the 16:9 board. Turning the phone lays the
board out anew on the same step; a playing step goes on.

Sound (when the pack has a `sounds` section, docs/assets.md "Sounds"; otherwise the panel has no sound controls): a
toggle (`hp-sound`, volume icon) and a volume slider (`hp-volume`, 0..1 by 0.05) beside the step marks. **Muted on the
first visit**; the toggle and the volume are kept in `localStorage` (`hp-replay:muted`, `hp-replay:volume`, default
0.6). The slider at 0 mutes; moved up, the sound comes on at it. The slider's arrows, Home, End and pages move the
volume, not the replay. The AudioContext is made only from a gesture (the toggle, the slider, a panel button or a key):
a kept "on" from an earlier visit starts at the first one, autoplay alone plays silently. Sounds play only on steps
played on (Play, →); a seek, a jump, a drag or ← is silent (docs/scene.md "Sound"). Reduced motion does not mute. In the
narrow layout the toggle takes a column of its own and the slider is hidden.

Step marks (who acts, on whom) are a toggle in the panel: off by default, on under `prefers-reduced-motion`. The
player turns them off on the scene while playing, except under reduced motion. The damage is white digits on a red plate
with a light rim (8:1), as large as the card allows (`packages/scene/src/render/marks-draw.ts`), so it reads on any art
and on a phone. Under reduced motion nothing animates and playing
shows a step a second ÷ speed.

The screen reader hears «Шаг 34 из 368, ход 7. …» on every step change while paused and on Pause; the live region is
off while playing (see "Accessibility").

Hovering for 150 ms opens a full card alongside the object. The scene, hover and Duos transfers share
`renderUrls`. In Russian Manacost supplies the recorded finish at 512 px, then the normal version when a premium
variant is unavailable; the pack's render and the configured CDN are fallbacks. In English only the pack's render is
used, since the public ones are Russian; a Constructed card has none and the scene draws it (`previewHero`). The preview
uses one decode budget across sources and ignores square art and known CDN placeholders. A custom
`cardImageBase` keeps the pack and custom server as the only sources. A render prints a card's base numbers, so its live
attack, health and, for a Constructed hand card, cost are painted over it where they differ (`preview-stats.ts`): the
raised card in the hand and its preview show the same numbers.

## Accessibility

The target is WCAG 2.2 AA, on the site, in the app's embed and in a host's light theme (`e2e/a11y-controls.spec.ts`).

- **Tab** goes through the panel as it is laid out: where the line of the turn stands over the transport (narrow, compact),
  it comes before the transport, with the gear and the sound of its row (`Panel.arrange` moves the nodes, so the reading
  order is the same). Every stop has a frame in `--hp-focus`. In the list of turns, the settings and the shortcuts Tab goes
  round; Esc closes them and gives the focus back to the button that opened them (the gear, for the shortcuts opened from
  it). Space on a button of the panel is play/pause, as anywhere in the player; Enter presses the button.
- **The timeline** is a `slider`; its value is a place, «Ход 9, ваш ход, шаг 12 из 26», not the action, which the live
  region says. ←/→ are steps, ↑/↓ turns. While the replay plays, the slider in focus keeps its value (a screen reader would
  read every change); it has the step's again on pause or when the focus leaves.
- **The board** is an `img` told in words: «Стол: Ход 7 · Ваш ход · Вы сыграли: …. Вы: здоровье 28, броня 5. Соперник:
  здоровье 30» (`Caption.line`); in a tavern only the viewer's own health.
- **What is on** is said by `aria-pressed` (sound, speed, marks) with a name that does not change; play/pause changes its
  name.
- **`prefers-reduced-motion`** (or the viewer's choice in the gear): no transition or animation around the board;
  `prefers-contrast: more`: secondary text as bright as the rest, edges on buttons and spans; `forced-colors`: borders in
  the system's colours say what shadows and backgrounds said (`src/ui/a11y.css`).
- **Colours of a host's theme.** The tokens are used as given for the panel; accents as text, secondary text on raised
  surfaces, won and lost are mixed towards the text's colour or picked by the panel's lightness, so 4.5 to 1 (glyphs 3 to 1)
  holds as long as `text` and `muted` hold it on `bg`.
- **Size.** On a phone of 360 px and more every target is at least 44 px. Smaller, on purpose, and over the 24 px of 2.5.8:
  the eight buttons of a row at 320 px (39 px wide, 44 high), the timeline of a phone on its side (28 px: the board needs
  the height, and the step buttons do the same), the app's embed (32 px: a mouse's page).
- **Zoom.** From 320 px of width nothing is cut or overlaps. A narrow window under 410 px high (a page at 400 %) scrolls and
  the board keeps its size; over a board with no room for a list (under 160 px) an open list takes the whole window. At
  200 % (640 x 400) the turn and the action have a row of their own. Only a phone on its side has no room for the action's
  text (the step's sentence and the list of turns have it).

## What leaves the browser and what stays

The default player requests its own files, the replay and asset pack from the host, card data and renders
from `api.hs-manacost.ru`, and, for a card the pack has no portrait of, the HTTPS art URL in the card response. The
allowed image hosts are listed in `scene/src/manacost.ts` (only hosts that send CORS headers). The legacy image fallback uses `cdn.hearthpulse.net`. Only card IDs are
used in card lookups. Once the replay and manifest are available and WebGL works, the player requests the scene,
FSM and portrait documents alongside the card data (`prefetchScene`, only files inside the pack). On HTTPS
it can also request the advertised gzip mesh copy, checking the size and SHA-256 before use. The kit consumes
the pending reads directly, including in browsers without an HTTP cache. Keep the build folder cacheable
(`immutable`, contract «Адреса на сайте») for future opens and always revalidate `current.json`.
Nothing is added to the embedding page's `<head>`.

When a different file opens in the same page, the player can reuse the parsed card data for one
immutable build and Standard text for one language. The cache keeps no replay. A different build or a
pack error clears the tables. Missing data is retried on the next open.

The mesh discovery pass also starts the opening board's pictures. The opening actors request their own
textures, so the turn button does not pull victory and defeat into the first frame. With reduced motion,
hidden actors are prepared during idle time or at the first seek or preview, whichever comes first.
The viewer skips the offscreen shader passes for animations and particles in this mode. A later seek
can incur the first compilation of another material. Full motion draws every look before a step shows it
(docs/scene.md "First draws").

The build has one more file, `assets/decode.worker-<hash>.js` (the scene decodes pictures in it, P4g); it follows
Vite's `base` as the rest. Under a Content-Security-Policy it needs `worker-src 'self'` (or `script-src 'self'` when
`worker-src` is absent); without it the scene decodes on the page, slower on weak CPUs, and nothing breaks.
Nothing is sent. `localStorage` holds only `hp-replay:speed`, `hp-replay:muted`, `hp-replay:volume`,
`hp-replay:quality`, `hp-replay:motion` and `hp-replay:lang` (the dev page, app.html in a tab of its own), read and
written in `try`/`catch`. With the sound on, the clips are fetched from the
pack (`sounds/`, `sounds.json`), like its other files.

## The scene

The board is `@hearthpulse/scene` (contract «Сцена», `docs/scene.md`): the player takes `createScene`, `PackError` and
the types from `src/scene/index.ts`, which re-exports them. The player always passes `cards` (the data, or `null`) and
`strings.partner`; a rejection with `PackError` is the `assets` card, `Error('webgl-unavailable')` the `webgl` card,
anything else `unknown`. After a rejected `createScene` the same canvas is used again; after `dispose()` a new one.
Until the pack has its `scene` section the scene reads the R3D export at `/scene-data/` (`HP_SCENE_DIR`).

The hover preview takes only an answer of `cardAt` with a card id and a finite outline (`validSpot`), and stands
right of the outline (`previewBox`, design.md §П5). Under a resting pointer it is checked when a step starts, every
100 ms while it animates and when it ends (`PreviewFollow`): it follows its card where the step moves it, and goes
when another card or none is under the pointer (gaps.md B5: a preview left by a card the combat moved away). A hero card
(`spot.hero`: a leaderboard tile, our hero, the opponent's, an offered hero, Bob; P4s) gets no picture: the scene draws
the card of a hero or a tile itself
(`ReplayScene.previewHero`, `Bacon_Leaderboard_Hero` as the game pops it out; owner's bug P4f: the CDN gave a
Constructed hero card), and takes it away as the pointer leaves the hero. The same path shows a Constructed card
without a render in the interface's language. A scene that rejects with `PackError` gives the `assets` card.

## Checks

```
npm run -w @hearthpulse/player check     # tsc (strict) + ESLint (0 warnings) + vitest
npm run shots                            # Playwright, Chromium; PNGs and network.json in SHOTS_DIR
```

For a check without game assets, run `npm run -w @hearthpulse/player shots -- --browser all controls.spec.ts`.
CI runs the real controls and replay logic on synthetic Duos and Constructed fixtures, with a geometric
test canvas. It samples the four corners and centre of the composited PNG, checks text clipping, occlusion,
touch targets and step changes at 11 widths in Chromium, Firefox and WebKit. A failing run retains synthetic
screenshots for seven days. The pack-backed tests below cover 3D rendering separately.
`e2e/panel-controls.spec.ts` (the same run, no pack either) holds the panel on a phone and a computer: the action whole on
every step and the panel in its place at 393 and 360 px, the mode and format off the board and whole,
the list of turns without a cut row at seven sizes and no focused turn under its head,
the phone's help and start screen without a word of a mouse, keys or a computer.
`e2e/a11y-controls.spec.ts` (the same run) holds what "Accessibility" says: the order and the frame of the focus, names and
values, what is announced, the system's preferences, contrast in four looks, 44 px and the page from 320 px.
WebKit sits out the order of Tab (it passes buttons over unless macOS asks otherwise) and forced colours.

Playwright runs its own dev server on port 5183 with the pack of `HP_ASSETS_DIR`. Run it under the machine's
`Hearthpulse.LocalCheck` mutex. It never runs beside the game: `e2e/no-game.ts` does not start the run or a test, and a
running test stops within 5 s (the page closes) once `Hearthstone.exe` starts. `SHOTS_DIR` defaults to
`packages/player/shots/` (ignored by git). No test reaches the site: `/api` and the CDN are answered by the test.

`e2e/shaders.spec.ts` shows every step of one Battlegrounds, one Duos and one Standard replay in Chromium, WebKit and
Firefox and fails on any error in the console and on any WebGL program that did not link, also one linked ahead
that no step drew. It starts the browsers itself (`npx playwright install chromium webkit firefox` once) and is skipped
without the pack.

`e2e/first-draws.spec.ts` lets a loaded replay of each mode, and of the goldens' games with what those do not show (the
rope, the column of played cards, signature cards, badges, golden hero powers, the Duos portal), rest, then plays it to the end at x4 and fails on any program
linked and any new way of drawing on the canvas (program, blending, vertex layout) meanwhile, and on two programs of the
same code: a new material that its first show would stop for is caught here. Skipped without the pack.

`e2e/shell.spec.ts` checks app.html as a page of its own (start screen, file, drop, link, address, gear, link to the
moment, loading bytes, a phone on its side, the fading panel) and that the app's embed, the site's frame and the app's
web view get none of it.

`e2e/owner.spec.ts` plays a real replay: set `HP_OWNER_REPLAY` to a copy of an `.hpr` in a temp folder (never in
git); without it the test is skipped. `e2e/constructed.spec.ts` (P4r) plays the synthetic Constructed game of
`@hearthpulse/hpr` and, with `HP_OWNER_CONSTRUCTED` naming a copy of an owner's Constructed game, that game to its
end and the key moments on it (`cn-mulligan.png`, `cn-play-theirs.png`, `cn-play-ours.png`, `cn-attack.png`,
`cn-end.png`, `cn-turns.png`).
