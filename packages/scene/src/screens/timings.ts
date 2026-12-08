// Timings of the screens at x1, ms, by frames of the recording (TASK-2026-12-05-web-replay-player `reference-video`,
// 60 fps; a frame is 17 ms) or the client's clips. "не сверено" marks what the recording does not show.

export const SCREEN_MS = {
  /** The hero choice fades in from the dark (0.20 -> 0.60 s: the recording starts on it). */
  heroIn: 400,
  /** A hero is picked: its glow and the blue Confirm (the recording's pick, 5.0 -> 5.5 s; the moment is ours). */
  heroPick: 1000,
  /** Confirmed: the other heroes, the banner and Confirm go within 0.1-0.15 s (7.6 -> 7.7 s)... */
  heroOut: 150,
  /** ...the picked hero waits... */
  heroHold: 100,
  /** ...and comes down to our hero's place (a pack without the hero's clip, below). */
  heroFly: 300,
  /**
   * The game's start after the pick (P4h, recording 7.6-9.0): the others go (7.6 -> 7.7), the picked card is our hero
   * at 7.8 (`swap`), which comes into its socket by `GameStart_HeroSocketIn_player` (`CLIENT.socketIn`, down by 8.27) and
   * waits there in the dark; the table lights up at 8.9 (`light`) within 0.1 s (`fade`), the Recruit sign whole at
   * 8.967.
   */
  intro: { swap: 200, light: 1300, fade: 100 },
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
   * The Recruit sign at the first tavern turn: it pops up (its FSM's `Popup`: scale 0 -> 1 in 0.33 s, linear) to be
   * whole as the table lights up (8.967), stays 0.3 s (-> 9.283) and shrinks away towards our row in 0.22 s: a fifth
   * of its size and its words 12 px lower at 9.50, gone at 9.517 (QA P4e Q10; the FSM's `Hide` would take 0.33 s, the
   * sign goes before it ends).
   */
  sign: { in: 330, hold: 300, out: 220, endScale: 0.2, dropPx: 12 },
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
