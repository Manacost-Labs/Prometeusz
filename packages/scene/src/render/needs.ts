// Which actor templates an object of the scene is drawn with: the one table the actors' needs and the scene's
// download set (`neededTemplates`) share (review P4d m3). An actor that starts using another template adds it here.
import type { Obj } from '../model.ts';
import type { TemplateName } from './kit.ts';

const BUTTONS: Readonly<Record<string, TemplateName>> = {
  'btn:upgrade': 'button:upgrade', 'btn:refresh': 'button:refresh', 'btn:freeze': 'button:freeze',
};

/** The templates the actor of `o` asks for as `o` stands (its effects included: a splat, a summon's glow). */
export function templatesOf(o: Obj): TemplateName[] {
  const out: TemplateName[] = [];
  if (o.splat > 0) out.push('splat');
  switch (o.kind) {
    case 'minion':
      out.push(o.golden ? 'minionGolden' : 'minion');
      // A golden taunt falls back to the plain one in a pack without its own.
      if (o.taunt) out.push(...(o.golden ? ['tauntGolden', 'taunt'] as const : ['taunt'] as const));
      if (o.shield > 0) out.push('shield');
      if (o.poisonous) out.push('poison');
      else if (o.venomous) out.push('venom');
      if (o.windfury) out.push('windfury');
      if (o.stealth) out.push('stealth');
      if (o.reborn) out.push('reborn');
      if (o.deathrattle) out.push('deathrattle');
      if (o.frozen) out.push('frozen');
      if (o.side === 'B' && o.tier > 0) out.push('tierShield');
      if (o.summon > 0) out.push('summonGlow');
      break;
    case 'hero':
      // The frame by the card's rarity is known once portraits.json is read: every frame the pack has is built.
      out.push('hero', 'hero:epic', 'hero:legendary', 'armor', 'heroAttack');
      break;
    case 'bob':
      out.push('bob', 'tierBadge', 'tierShield');
      break;
    case 'heroPower':
      out.push('heroPower');
      break;
    case 'button': {
      const b = BUTTONS[o.key];
      if (b) out.push(b);
      break;
    }
    case 'spell':
      out.push('bobSpell', 'bobSpellTier');
      if (o.frozen) out.push('spellFrozen');
      break;
    case 'leader':
      out.push('leaderTile');
      break;
    case 'trinket':
      out.push('trinket');
      break;
    case 'screen':
      out.push('screens');
      break;
    case 'hand':
    case 'choice':
      break;
  }
  return out;
}
