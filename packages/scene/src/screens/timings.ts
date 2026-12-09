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
  /**
   * The Deity's sigil (P1c, P2k): each trigger of the sigil (its progress rising; the last one wakes the Deity) runs its
   * FSM (particles.json `effects."hero.deity.action"`): `ShowText` grows the progress ("2/3", white with a black
   * outline) from nothing to its size in `grow` ms by easeOutElastic (1.36x at 50 ms), `HideText` (a sequence, P2k's
   * `sequence`) holds it to `hideAt`, shrinks it to nothing in `hide` ms (easeOutQuad) and switches it off at `off`;
   * `FX_StarBurst` flashes under it from the start (`Starburst`). It runs on into the next step (lane `tail`). The
   * FSM starts `lead` ms ahead of the step that shows the new progress (калибровка по видео: the recording's first
   * frame shows it at 0.48 of its size, 198.87, the FSM 17 ms in is at 0.53; 1.35x at +33..+50, at its size from +67).
   */
  deityProgress: { grow: 400, hideAt: 1150, hide: 200, off: 1550, lead: 17 },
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

/**
 * The medallion turns over to its dark face as the Deity awakes and back as the sigil resets: the root's clips
 * `HeroPower_Used` (0.533 s) and `HeroPower_Restore` (0.433 s) of `Card_Play_Hero_Deity_Sigil` (clips.json; the
 * recording: 156.7-157.8 over, 164.3, 858.0 and 865.5 back). Rows [ms, about X, about Y, about Z, height over the
 * rest]: the clips' quaternions as Unity Euler angles (Y, X, Z), their positions less the rest height 0.055. Dark, the
 * medallion lies turned over about Z and `lift` higher (0.2 against 0.055); Restore's Z runs on from 180 to 360, here
 * -180 to 0 (the same turns).
 */
export const DEITY_FLIP = {
  lift: 0.145,
  /**
   * The clips run this far ahead of the step's start (and of the number's pop): on its edge at +100..+133, dark face up
   * at +167 (156.6-157.9; QA P4l Q4: ours 33 ms later; калибровка по видео, P4m).
   */
  lead: 33,
  used: [
    [0, 0, 0, 0, 0], [17, -2.5, 3.7, 10.3, 0.098], [83, -14.4, 23.2, 43.7, 0.491], [133, -22.2, 34.8, 73.7, 0.786],
    [167, -25.4, 36.9, 102.9, 0.983], [183, -26, 35.3, 121.7, 1.081], [200, -25.1, 28.8, 150.7, 1.166],
    [217, -22.9, 18.4, 186, 1.25], [233, -20.4, 10.4, 211.1, 1.334], [250, -17.9, 6.4, 222.6, 1.206],
    [283, -12.2, 2, 230.6, 0.95], [350, -1.6, 0.4, 212, 0.438], [367, 0, 0, 205.6, 0.31], [383, 0.6, -0.3, 195.3, 0.285],
    [400, 0.3, -0.1, 181.4, 0.26], [417, 0, 0, 171.9, 0.234], [450, 0, 0, 171, 0.132], [500, 0, 0, 180, 0.127],
    [533, 0, 0, 180, 0.145],
  ],
  restore: [
    [0, 0, 0, -180, 0.145], [17, 0.5, 2.7, -162.9, 0.284], [83, 2.5, 14.4, -94, 0.839], [150, 4.1, 24.1, -25.8, 1.393],
    [183, 4.6, 26.9, 10.4, 1.345], [200, 4.8, 27.8, 32.6, 1.158], [217, 4.8, 28.2, 53.1, 0.971], [233, 4.7, 27.6, 67.8, 0.784],
    [250, 4.4, 25.6, 72.2, 0.597], [267, 3.6, 21.3, 59.6, 0.531], [283, 2.3, 15, 34.1, 0.392], [300, 1.2, 8.5, 7, 0.253],
    [317, 1, 3.6, -10.1, 0.114], [333, 2.2, 0.9, -12.2, 0.113], [350, 4.5, -0.6, -6.2, 0.111], [383, 7.3, -1.8, 6.9, 0.108],
    [417, 2.9, -0.8, 3, 0.033], [433, 0, 0, 0, 0],
  ],
} as const;
