# The cost of a frame: two builds side by side

```
npm run -w @hearthpulse/player frame-cost -- main=/path/to/main new=/path/to/branch
```

Each argument is `label=checkout`: a folder of the repository with its `node_modules`. The first is the one the others are
compared with. The pack is `HP_ASSETS_DIR`; `label=checkout@/path/to/pack` gives a build its own, so the same code can be
compared on two packs. Three builds take about half an hour on the Mac mini (M4).

It prints, for each moment, the median time and draw calls of a frame of each build; then for Standard, Battlegrounds and
Duos the median of six repeats for each build, and its difference from the first one with the smallest and the largest of
the six. The first build is measured twice, "ещё раз": how far it is from itself is the noise of this run. A difference is a
finding ("разница есть") when all six have one sign and it is larger than any of that noise; else it is "в пределах шума".

## How it measures

- **In turn.** All builds are open in one browser and draw 24 frames each, one after another, the first four not counted. The
  machine is shared and its clock speed moves: two runs of the same build one after another gave 1.8 and 8 ms. In turn, what
  slows one build slows them all, so compare the builds of one run and never the numbers of two runs.
- **New pages for each repeat.** A page keeps a small bias of its own as long as it is open: on one page a build differed from
  itself by 0.25 ms in all six repeats.
- **Drawn frames only.** A table at rest draws 30 frames a second and none after 10 s (`packages/scene/src/pacer.ts`). A
  measure that times every `requestAnimationFrame` then counts the empty ones as well, and its median says nothing. Here the
  page gets the pacer with both limits lifted (`alwaysDrawing`), and a timed frame without a draw call stops the run.
- **After the looks drawn ahead.** A new page draws every look its steps will need, a few a frame (docs/scene.md "First
  draws"). It has five seconds for them before the first timed frame.
- **The whole frame.** A frame is run by hand with the page's clock 1/60 s on, then one pixel is read back, which waits for
  the GPU. So a number is the page's work, the GPU's and that wait: more than a frame costs a player, whose GPU works beside
  the page.

The moments are in `MOMENTS` of `packages/player/goldens/frame-cost.ts`, tables at rest from the replays of the goldens
(docs/goldens.md). What a step's animation adds is not in them; the frame times of a combat played at x4 are in the scene's
own shots (docs/scene.md "Dev page and shots").
