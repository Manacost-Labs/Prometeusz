# Replay beta checks, 21 December 2026

The web viewer and Companion use the same production build of the player. Companion includes it in the
installer. The website serves it from `/replay-player/`. Both read the versioned graphics pack via
`/replay-assets/current.json`. The client pack, game logs, HPR files from players and account data stay out
of this repository. Only the small synthetic fixtures are part of the continuous checks.

## Replay coverage

Companion `2f1d38f4` recorded the test set through the normal importer. Each shared file passed the site's
replay reader and opened in the built viewer. The browser check waited for `hp-replay-ready`, sought to a
later step and checked the viewer state. The separate HPR scan inspected the frames of the recorded games.

| Source | Files | Steps | Battlegrounds combats |
| --- | ---: | ---: | ---: |
| Solo Battlegrounds | 21 | 9,873 | 257 |
| Partial Duos logs | 4 | 2,107 | 43 |
| Earlier games from other builds | 6 | 929 | 11 |
| Arena and Underground Arena fixtures | 22 | 2,288 | 0 |
| Total | 53 | 15,197 | 311 |

Both Arena variants cover the eleven classes with synthetic logs. They exercise the format, layout and
navigation. They cannot establish that every class-specific effect has appeared in a live Arena game.
See [Duos](duos.md) for what the recordings establish about the partner, combat outcomes and passes.

The 31 log-derived recordings contain sleeping minions, quest progress, changed hand text, spell power,
locked mana, secrets, lifesteal, silence, Dormant, hero immunity, simultaneous deaths, Discover choices,
tavern upgrades, freezes and golden cards entering the hand. A golden card entering the hand is insufficient
evidence of the exact cause of the transformation. A synthetic probe covers a non-dormant immune minion.
Additional checks selected 27 steps from twelve files, including an older recording and that probe, and
verified that seeking away and back restored each step.

In a recording from an earlier card pool the BGS_019 portrait now comes from the configured card image
service. Only the illustration is reused. Its recorded 1/2 stats stay intact. The browser test served five
cached responses from the service, then returned 404 for each of the same requests. The offline hand
used its local art alias. The board used a question mark if neither picture nor name was available.

## User interface and integration

- Checked a 390 by 844 touch viewport with Chromium and SwiftShader against all 53 files. The browser used
  a local pack. This measures startup and seeking on a warm local filesystem, excluding internet transfer.
- Checked touch controls in Chromium, WebKit and Firefox, plus a 1024 by 640 Chromium profile with software
  rendering, two reported CPU cores, fourfold CPU throttling and reduced motion. These are emulated profiles.
  Hardware thermals, vendor GPU drivers and the mobile operating system's WebView still need a device check.
- Verified links between a selected combat, the table and the 3D step in packaged Windows clients. The
  WPF check used WebView2. The Avalonia check used Edge for the embedded document in the headless harness.
- The [board picker](board-appearance.md) uses recorded choices when supported. It also offers original
  surfaces, bartender portraits and lighting settings. Unavailable native board IDs retain the default
  board. Local presets have no game ID.
- The site accepts account uploads with a limit of 300 attempts per hour and a library of 2,000 entries.
  A loopback check exercised the real application queue, a lost response and retry, cancellation, ownership
  checks and removal. A separate local capacity check filled the library and paged through all 2,000 entries.
  No private replay was uploaded to the public site for these checks.

## Cold start on a constrained connection

The public proxy returned the 3,656,736-byte geometry file uncompressed. The same build advertises a
1,642,726-byte gzip copy. The viewer can now use that copy while the scene description is arriving. With
reduced motion, idle loading also skips textures used only for particles.

The table gives medians for the previous viewer and the optimized viewer. Each opened the two synthetic
fixtures four times in alternating order with an empty browser cache. Chromium ran at 390 by 844 with
software rendering, reduced motion and a local HTTPS origin over HTTP/2. Network emulation used 12 Mbit/s
and 80 ms latency. The first frame includes the ready message and two animation frames. Response bodies
include startup and a seek to 80 percent of the replay, through network idle.

| Fixture | First frame before | First frame after | Response bodies before | Response bodies after |
| --- | ---: | ---: | ---: | ---: |
| Duos | 5.36 s | 3.93 s | 7.99 MB | 5.51 MB |
| Constructed | 7.54 s | 6.08 s | 11.29 MB | 8.64 MB |

Both fixtures also opened with an intentionally truncated gzip copy. The viewer requested the original
binary once, rendered the scene and completed the seek. Actual delivery time varies with the connection
and the browser cache.

An interrupted HTTP/2 stream on the public proxy also caused the viewer to reject a valid scene. To
reproduce the failure, the local HTTP/2 server sent a partial response to each request for the scene JSON,
then reset the stream. The original viewer failed after two requests to the same URL. With recovery enabled,
both fixtures rendered and sought after one interruption. The player used the advertised gzip copy and
verified the original bytes against the section digest. A working connection needs no extra requests.

### GPU startup and repeated opens (P1 and P2)

From the repository root, set `HP_ASSETS_DIR` to an extracted pack containing `current.json`. Use Node 24,
Playwright Chromium and OpenSSL on PATH (or set `OPENSSL` to the executable). The script creates a temporary
certificate for the loopback server and removes the key files immediately.

```sh
npm run build -w @hearthpulse/player
node scripts/startup.mjs
```

Set `PLAYER_DIST` to measure a previous build. For an interleaved comparison set
`PLAYER_DISTS='base=path/to/base/dist;candidate=packages/player/dist'` and leave `SOAK` unset.
For each fixture the script cycles through the builds in order, primes each one before timing and
reports medians and min–max ranges. The runs share a browser and HTTP/2 connection. Each navigation
revalidates the HTML and requests Vite assets by content hash. Use separate runs for `PROFILE=1`,
which times WebGL context requests, renderer identification, first draw, layout and style recalculation.
It also counts and times writes to the player canvas width and height, including redundant writes.

`COLD` and `WARM` default to four opens per fixture. `TRACE=1` prints request timings and `SHOTS_DIR` saves the first sample of each pair as PNG.
For a separate low-quality check set `PLAYER_QUALITY=low`. The script verifies the active tier after
each navigation. Add `FULL_MOTION=1` for the animated path.
Set `SOAK=1` to also alternate 60 file drops in one standalone document. Set both counts to zero to run
only that check. The first pair primes the cache, leaving 29 timed drops per fixture. Each timer starts
at drop and ends two animation frames after the player becomes ready. Every tenth drop, the script collects
garbage and reports JS heap, DOM counters, canvas and worker counts. It checks for detached player canvases
after the last collection.

The navigation runs use the same synthetic fixtures, viewport, reduced motion and first-frame timing as
above. The server uses HTTP/2 over local HTTPS with Brotli for text. Card requests use the local fallback
path with no live CDN. Cold opens clear Chromium's HTTP cache before each navigation at 50 Mbit/s and
40 ms latency. Warm opens follow a priming pair without throttling. Each navigation includes a seek to
80 percent and waits for network idle before the next sample. The seek is outside the first-frame timer.

Medians in milliseconds on 2026-12-21 with Chromium 159.0.8154.6, RTX 4060 Ti (D3D11), automatic quality
and pack `37.2.2.260747`. The middle column includes the mobile changes. The final build incorporates them.
The runs were sequential and host load varied. In particular, the four cold Constructed samples on
`147c7bd` ranged from 1792 to 2880 ms. The measurements do not establish a uniform 30% improvement.

| Scenario | Original `cccc1af` | Mobile `147c7bd` | Combined `91039cf` |
| --- | ---: | ---: | ---: |
| Cold Duos | 1356.5 | 1525.5 | 1427.5 |
| Cold Constructed | 1769 | 2113.5 | 1471 |
| Warm navigation, Duos | 604 | 713 | 569 |
| Warm navigation, Constructed | 805.5 | 1085 | 895 |
| File drop, Duos | 590 | — | 476 |
| File drop, Constructed | 863 | — | 536 |

The four first-frame PNGs matched byte for byte across the builds. The combined build also opened and
sought both fixtures on explicit low quality with reduced and full motion. After 60 drops the original
build retained 29 detached player canvases. The combined build retained none, with one active canvas,
one worker, 961 nodes and 81 listeners at every checkpoint. The last parsed card tables cost about 9 MB
of additional JS heap when alternating fixtures. These counters do not measure GPU memory.

#### Interleaved GPU comparison (2026-12-22)

To check the apparent mobile regression above, the same Chromium, GPU, pack and fixtures were used
with `PROFILE=1`. Every round visited each build in the order below for Duos, then for Constructed.
The table reports medians of four visits in milliseconds. The tree at `1fb2894` matches `147c7bd`.

| Build | Cold Duos | Cold Constructed | Warm Duos | Warm Constructed |
| --- | ---: | ---: | ---: | ---: |
| `cccc1af` | 1347.5 | 1787 | 639.5 | 879 |
| `97d848e` | 1345.5 | 1773 | 654.5 | 872.5 |
| `022f0ec` | 1360 | 1754.5 | 672 | 859.5 |
| `616e2a2` | 1345 | 1843 | 639 | 887.5 |
| `1fb2894` | 1348.5 | 1765 | 588 | 828.5 |
| `ab09cb0` | 1274.5 | 1437.5 | 532 | 696.5 |

The large slowdown in the sequential runs did not recur. Another test suite started during profiling.
Warm Duos ranged from 605 to 942 ms on `cccc1af` and 567 to 715 ms on `1fb2894`.
Both requested WebGL2 twice. Across the 16 samples per build, the median time reading the renderer
name on `1fb2894` was 0.3 ms. Median layout and style recalculation times went from 1.9 and 6.3 ms
to 2.0 and 6.7 ms. The FPS monitor samples only active animations, and the change to the particle
wait applies only to the low tier. The data do not identify a mobile commit causing a sustained delay.

The follow-up ran without instrumentation. Each of ten rounds visited `cccc1af`, `1fb2894`,
`ab09cb0` and `cd241d2` in order for each fixture. Background work continued on this PC.
The first three columns of timings give median [min–max] in ms. The two comparisons use the
median of the ten **within-round differences**, with their median absolute deviation (MAD)
in parentheses. Negative values mean the later build opened sooner.

| Scenario | Original `cccc1af` | Combined `ab09cb0` | Resize `cd241d2` | Mobile vs original | Resize vs combined |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cold Duos | 1367.5 [1275–1637] | 1256 [1193–1371] | 1218 [1170–1319] | −46.5 (56.5) | −33 (36.5) |
| Cold Constructed | 1756 [1704–2104] | 1465.5 [1394–1613] | 1415 [1347–1558] | +7 (28.5) | −48 (46.5) |
| Warm Duos | 642.5 [550–1023] | 551 [473–911] | 554 [465–715] | +3 (57) | +13 (44.5) |
| Warm Constructed | 913.5 [810–1277] | 721 [659–986] | 735.5 [676–998] | +57 (139) | −7.5 (101.5) |

Each mobile difference was smaller in magnitude than its MAD. The resize change alone gave mixed
timings close to the observed variability. The complete build beat the original by a median 150,
334, 113.5 and 186 ms respectively in paired comparisons. First-frame PNGs for each scenario matched
byte for byte across all four builds.

## Repeating the checks without game data

Use Node 22. From the repository root, run the following commands with the three Playwright browsers installed.

```sh
npm ci
npm run check
npm run build -w @hearthpulse/player
npm run -w @hearthpulse/player shots -- --browser chromium dist.spec.ts
npm run -w @hearthpulse/player shots -- --browser all controls.spec.ts
```

CI checks the built entry point and the decoder worker created by the player. The synthetic viewport checks
inspect the rendered image, sizing and controls across browsers. A failed check retains screenshots. Local
checks that need the pack are described in [the player guide](player.md). The corpus counts above belong
to this verification run. They are separate from CI and do not require uploading anyone's recordings.
