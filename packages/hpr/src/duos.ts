import type { BgCard, BgFrame, BgReplay, BgStep } from './types.ts';

export type DuosSide = 'L' | 'P';

/** A team in a recorded fight. An absent row means that the file has no partner view for this step. */
export interface DuosBoards {
  focus: DuosSide;
  /** Survivors in this combat frame only. */
  L: readonly BgCard[];
  P: readonly BgCard[];
  /** An observed local row, including a confirmed last death, can be inspected as it is. */
  localKnown: boolean;
  /** Before L enters this fight, a separate, explicitly labelled view of the last recorded tavern of this turn. */
  beforeCombat?: { step: number; cards: readonly BgCard[] };
}

/** The upload of an older Duos game may retain its mode alone. HPR5 itself is specific to Duos. */
export function isDuos(replay: BgReplay): boolean {
  const summary = replay.header.summary;
  return replay.version === 5 || summary?.mode === 'Duos' || summary?.['gameType'] === 'GT_BATTLEGROUNDS_DUO';
}

function row(frame: BgFrame, side: DuosSide): BgCard[] {
  return frame.cards.filter(c => c.side === side && c.zone === 'PLAY' && c.type === 'MINION');
}

/**
 * Index the team by step, independent of how the viewer reaches it. The recorder first shows P as the partner
 * enters combat. A local hero/hand stays L even then. Only minions in this fight can change the active row.
 * The survivors are in HPR slot order. A last death has a known, empty row, unlike a missing board.
 */
export function duosBoards(steps: readonly BgStep[]): (DuosBoards | null)[] {
  let previous: DuosSide | undefined;
  let shop: BgFrame | undefined;
  let beforeCombat: DuosBoards['beforeCombat'];
  let localDied = false;
  return steps.map(({ frame }) => {
    if (frame.phase !== 'Combat') {
      shop = frame.phase === 'Shop' ? frame : undefined;
      previous = beforeCombat = undefined;
      localDied = false;
      return null;
    }
    if (frame.kind === 'CombatStart') {
      previous = beforeCombat = undefined;
      localDied = false;
      if (shop && shop.turn === frame.turn) {
        const cards = row(shop, 'L').filter(c => !c.dying);
        if (cards.length) beforeCombat = { step: shop.index, cards };
      }
      shop = undefined;
    }

    const local = row(frame, 'L');
    const L = local.filter(c => !c.dying);
    if (local.length) {
      beforeCombat = undefined;
      localDied = L.length === 0;
    }
    const partner = row(frame, 'P');
    if (partner.length === 0) {
      previous = undefined;
      return null;
    }

    const P = partner.filter(c => !c.dying);
    const sideOf = (card?: BgCard): DuosSide | undefined => {
      if (!card || (card.side !== 'P' && card.side !== 'L')) return undefined;
      return (card.side === 'P' ? partner : local).some(c => c.id === card.id) ? card.side : undefined;
    };
    const active = sideOf(frame.actor) ?? sideOf(frame.target);
    const dying = sideOf(frame.cards.find(c => c.dying && (c.side === 'P' || c.side === 'L') && c.type === 'MINION'));
    // At combat start the recorder can batch the departing row's deaths with the arrival of the other team member.
    const start = frame.kind === 'CombatStart' ? (P.length === 0 && L.length > 0 ? 'L' : 'P') : undefined;
    const focus = active ?? start ?? dying ?? (local.length === 0 ? 'P' : previous ?? 'P');
    previous = focus;
    return { focus, L, P, localKnown: local.length > 0 || localDied, ...(beforeCombat && { beforeCombat }) };
  });
}
