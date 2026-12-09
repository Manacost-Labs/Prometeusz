// Timings of the screens at x1, ms, by frames of the recording (TASK-2026-12-05-web-replay-player `reference-video`,
// 60 fps; a frame is 17 ms) or the client's clips. "не сверено" marks what the recording does not show.

export const SCREEN_MS = {
  /** The hero choice fades in from the dark (0.20 -> 0.60 s: the recording starts on it). */
  heroIn: 400,
  /** A hero is picked: its glow and the blue Confirm (the recording's pick, 5.0 -> 5.5 s; the moment is ours). */
  heroPick: 1000,
  /**
   * A reroll (the file's `H` lines; калибровка по видео, frames of 60 fps): the token is pressed at 3.267 (196), the
   * rerolled slot's plate is empty from 3.600 (216, its last reroll used), its hero turns into the new one and every
   * token's number changes at 3.750 (225: `swap`). When the presses come is the player's: the first after the heroes
   * are in (`first`), the next `each` later, the pick `pick` after the last swap (ours).
   */
  reroll: { first: 500, plate: 333, swap: 483, each: 900, pick: 600 },
  /**
   * Confirmed: the heroes not picked break up (`hero.choice.out`) 0.25 s after the step starts: the cards go from 7.6,
   * the flakes and sparks show from 7.85 (frame 471; калибровка по видео).
   */
  choiceOut: 250,
  /** Confirmed: the other heroes, the banner and Confirm go within 0.1-0.15 s (7.6 -> 7.7 s)... */
  heroOut: 150,
  /** ...the picked hero waits... */
  heroHold: 100,
  /** ...and comes down to our hero's place (a pack without the hero's clip, below). */
  heroFly: 300,
  /**
   * After the pick (recording 7.6-8.9): the picked card is our hero at 7.8 (`swap`), shown in the middle by 8.27
   * (`show`) and 8.6 (`drift`), held there in the dark to 8.9 (frames 516-534). The recording then dissolves (8.917-9.033,
   * frames 535-541 a mix of 534 and 542: an edit, the wait for the others and the hero's fall are cut; QA P4h Q2), so
   * from the light on the client's data lead: the table lights up at 8.9 (`light`; `fade` ours), the hero falls into its
   * socket by `CLIENT.socketIn` from then, and the Recruit sign pops up from then (`sign`).
   */
  intro: { swap: 200, show: 470, drift: 330, light: 1300, fade: 100 },
  /** A Discover: the banner and the cards show within 2 frames and the cards grow to their size by 169.93 (169.80 ->). */
  discoverIn: 70,
  discoverGrow: 130,
  /** The pick (ours: the step's own length less the pause before the next step). */
  discoverPick: 550,
  /** Picked: the other cards are gone within a frame (175.50 -> 175.533)... */
  discoverVanish: 17,
  /** ...the picked one stays where it was (175.533 -> 175.80) and is in the hand at about 175.9. */
  discoverHold: 270,
  discoverFly: 100,
  /** A Discover's Hide: its word shows with the cards, the button fades in 0.05-0.2 s after them (169.85 -> 170.0). */
  hideIn: 50,
  hideFade: 150,
  /**
   * The Recruit sign at the first tavern turn: it pops up as the table lights up (its FSM's `Popup`: scale 0 -> 1 in
   * 0.33 s, linear; never over the dark, QA P4h Q2), stays 0.3 s and shrinks away towards our row in 0.22 s: a fifth of
   * its size and its words 12 px lower (recording 9.283 -> 9.50, gone at 9.517, after the edit; QA P4e Q10; the FSM's
   * `Hide` would take 0.33 s, the sign goes before it ends).
   */
  sign: { in: 330, hold: 300, out: 220, endScale: 0.2, dropPx: 12 },
  /**
   * The Deity's medallion over our hero, as the hero choice leaves into the first turn: faint at 9.2, whole at 9.3 s
   * (the light at 8.9; калибровка по видео, the recording's dissolve ends at 9.033). Its spawn (the FSM's `Spawn`,
   * `FX_StarBurst`) is cut out of the recording: not drawn.
   */
  deityIn: { after: 300, fade: 100 },
  /** The end: the table goes grey within 0.13 s (883.67 -> 883.80)... */
  greyIn: 130,
  /** ...the frame shows small 0.26 s in and is at its size at 0.53 s (883.93, 884.20; frames 7.5 per second, ±70 ms)... */
  frameGrow: 330,
  /** ...then its pieces one after another, each in 0.2 s: swords from 0.66 s (884.33 -> 884.47), wings from 0.93 s
   * (884.60), the crown from 1.06 s (884.73 -> 884.87). Frames of the 2nd-8th place: не сверено (the same rhythm). */
  pieces: [200, 650, 900, 1050] as readonly number[],
  pieceGrow: 200,
  /**
   * The corners turn over in their clips (clips.json): `Bacon_*_FlipToCombat` 1.0 s each, `Bacon_*_FlipToShop` 1.0 s,
   * the bottom right one's 1.267 s.
   */
  cornerFlip: { combat: 1000, shop: 1267 },
} as const;
