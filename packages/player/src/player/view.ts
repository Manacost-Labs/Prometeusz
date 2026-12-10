import type { AnyReplay } from '@hearthpulse/hpr';
import type { Texts } from '../i18n/index.ts';
import { captionOf, type Caption, type NameOf } from '../ui/caption.ts';
import { captionOfConstructed, endOf, matchLine, segmentsOfConstructed } from '../ui/constructed.ts';
import { eliminationsOf, segmentsOf, turnsOf, type Elimination, type Segment, type Turn } from '../ui/segments.ts';

/** What the panel and the captions need of a replay of either kind (P4r). */
export interface ReplayView {
  readonly constructed: boolean;
  readonly count: number;
  readonly segments: Segment[];
  readonly turns: Turn[];
  readonly eliminations: Elimination[];
  /** "Рейтинговая · Стандарт" of a Constructed game; '' for Battlegrounds. */
  readonly match: string;
  caption(step: number): Caption | undefined;
  /** A Constructed game's end on this step: "Победа" or "Поражение" (the player's card until P2l's end screen). */
  end(step: number): { won: boolean; text: string } | null;
}

export function replayView(replay: AnyReplay, t: Texts, names: NameOf): ReplayView {
  if (replay.kind === 'constructed') {
    const frames = replay.steps.map(s => s.frame);
    const segments = segmentsOfConstructed(frames, t, names);
    return {
      constructed: true,
      count: frames.length,
      segments,
      turns: turnsOf(segments),
      eliminations: [],
      match: matchLine(replay, t),
      caption: step => {
        const frame = frames[step];
        return frame && captionOfConstructed(frame, frames.length, t, names);
      },
      end: step => {
        const result = endOf(frames[step]);
        if (result === null) return null;
        const won = result === 'WON';
        return { won, text: t.t(won ? 'Player.Cn.EndWon' : result === 'TIED' ? 'Match.Action.Tied' : 'Player.Cn.EndLost') };
      },
    };
  }

  const frames = replay.steps.map(s => s.frame);
  const segments = segmentsOf(frames, t, names);
  return {
    constructed: false,
    count: frames.length,
    segments,
    turns: turnsOf(segments),
    eliminations: eliminationsOf(frames, names, t),
    match: '',
    caption: step => {
      const frame = frames[step];
      return frame && captionOf(frame, frames.length, t, names);
    },
    end: () => null,
  };
}
