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
| `HP_ASSETS_DIR` | `D:\HeartLens-main\hs-assets` | the folder with `current.json` and `<build>/` (the pack is never in git) |

The dev server (`packages/player/vite.config.ts`) serves:

| Path | From | Caching |
|---|---|---|
| `/replay-assets/…` | `HP_ASSETS_DIR` | `current.json` no-cache, the rest an hour |
| `/fixtures/…` | `packages/hpr/test/fixtures/` | no-cache |
| `/api/…` | proxy to `https://hearthpulse.net` | as the site answers |

`dev/serve-folder.ts` serves GET and HEAD only, nothing outside the folder and no path with a part starting with
a dot (the pack's `.cache`, `.staging`).

The dev page (`index.html`, `src/main.ts`) opens a replay by its button, by a file dropped anywhere on the window,
by `?src=<path on this host>` (another host is ignored) or by `?id=<10 base62>` (the site's replay through the proxy).
`?lang=en` switches the language; the choice is kept. A new file or language replaces the player, paused; a language
switch keeps the step.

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
an element without a height gets a 16:9 board at its width. The layout follows the player's own width: `wide`
(≥ 1024), `compact` (640–1023), `narrow` (< 640).

`{ kind: 'site', id }` reads `GET /api/v1/replays/<id>` on the same host (`{ id, kind, createdAt, header, text,
cardNames }`), with a 10 s timeout. Card names for captions: the pack's `cards.json` in the interface language, then
the site's `cardNames` (Russian), then «Неизвестная карта».

## Loading and states

Sizes come first: a picked file by its size, an answer by its `Content-Length` and then by the bytes read so far (the
rest is not read). The replay and the pack load side by side (`src/load/source.ts`, `src/load/pack.ts`): `current.json`, then
`<build>/manifest.json`; every other pack file only under `<build>/`. A failed load keeps what did arrive: Try again
repeats only the failed part. The loading card appears after 160 ms.

| State (`data-error`) | When | Action |
|---|---|---|
| `not-replay` | not an `.hpr` | dev: Choose another file |
| `unsupported` | `HPR1`, `HPR6` (until format 6 is read), `HPR7`+ | dev: Choose another file |
| `constructed` | not Battlegrounds | dev: Choose another file |
| `no-steps` | Battlegrounds `HPR2`/`HPR3`, or a file without steps | dev: Choose another file |
| `too-large` | a gzip file or answer over 512 KiB, a text one over 8 MiB, a site answer over 16 MiB (all before they are read); text over 100 003 lines, or a ceiling of `@hearthpulse/hpr` met before the first step | dev: Choose another file |
| `not-found` | 404 from the site or `?src` | — |
| `network` | site unreachable, 5xx, timeout, not JSON | Try again |
| `assets` | `current.json`, the manifest or the scene's pack | Try again (dev: names `HP_ASSETS_DIR`) |
| `webgl` | no WebGL context, or the scene lost it | — |
| `unknown` | anything else, a gzip file without `DecompressionStream` | Reload the page |

A cut-off recording (`truncated`) plays with a dismissable banner. The error card sits in a `role="alert"` container
that is in the page from the start; the panel hides while it shows.

## Controls

| Key | Command |
|---|---|
| Space | play / pause; at the last step, watch from the start |
| ← / → | step back (snapshot) / forward (animated, a held key is not) |
| Ctrl+← / Ctrl+→, PageUp / PageDown | start of the previous / next segment (tavern or combat) |
| Home / End | first / last step |
| + (`=`, Num+) / − (`_`, Num−) | speed ×1 ↔ ×2 ↔ ×4 |
| Esc | close the shortcuts list |

Keys are caught on the document before the focused control, except in text fields, with Alt or Meta, with Ctrl and
anything but ←/→, and Space on a button outside the player. A click on the board moves focus to the player root.
Buttons are never `disabled` at the ends (`aria-disabled`), so focus stays on them.

The timeline: spans by step count; combats by result (won green, lost red with stripes, tie outlined, no result
dashed); click goes to a step, a drag over 4 px scrubs (playback held, resumed on release).

Step marks (who acts, on whom) are a toggle in the panel: off by default, on under `prefers-reduced-motion`. The
player turns them off on the scene while playing, except under reduced motion. Under reduced motion nothing animates and playing
shows a step a second ÷ speed.

The screen reader hears «Шаг 34 из 368, ход 7. …» on every step change while paused and on Pause; the live region is
off while playing.

Hover (mouse only): the full card `<cardImageBase><cardId>/full.webp` next to the object after 150 ms, if it decodes
within 1 s.

## What leaves the browser and what stays

Requests: this host (`/api`, `/replay-assets`, the player's own files) and `cdn.hearthpulse.net` (card renders).
Nothing is sent. `localStorage` holds only `hp-replay:speed` and `hp-replay:lang` (the dev page), read and written in
`try`/`catch`.

## The scene

`src/scene/contract.ts` is the contract «Сцена». Until `@hearthpulse/scene` lands, `src/scene/stub.ts` stands in (a
flat 2D board with the pack's art, labelled STUB). Switching is one line in `src/scene/index.ts`:

```ts
export { createScene } from '@hearthpulse/scene';
```

then `stub.ts` goes. Two additions are proposed to the coordinator and used only when present: `cardAt(x, y)` (the
card under a point, for the hover preview) and a rejection of `createScene` with an `Error` named `PackError` when the
pack cannot be read (then the `assets` card instead of `unknown`).

## Checks

```
npm run -w @hearthpulse/player check     # tsc (strict) + ESLint (0 warnings) + vitest
npm run shots                            # Playwright, Chromium; PNGs and network.json in SHOTS_DIR
```

Playwright runs its own dev server on port 5183 with the pack of `HP_ASSETS_DIR`. Run it under the machine's
`Hearthpulse.LocalCheck` mutex. It never runs beside the game: `e2e/no-game.ts` stops the run, and each test, while
`Hearthstone.exe` is up. `SHOTS_DIR` defaults to
`packages/player/shots/` (ignored by git). No test reaches the site: `/api` and the CDN are answered by the test.

`e2e/owner.spec.ts` plays a real replay: set `HP_OWNER_REPLAY` to a copy of an `.hpr` in a temp folder (never in
git); without it the test is skipped.
