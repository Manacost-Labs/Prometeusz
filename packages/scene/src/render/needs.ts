// Which actor templates an object of the scene is drawn with: the one table the actors' needs and the scene's
// download set (`neededTemplates`) share (review P4d m3). An actor that starts using another template adds it here.
import type { Obj, SceneState } from '../model.ts';
import { roleOf } from '../screens/objects.ts';
import type { TemplateName } from './kit.ts';

const BUTTONS: Readonly<Record<string, TemplateName>> = {
  'btn:upgrade': 'button:upgrade', 'btn:refresh': 'button:refresh', 'btn:freeze': 'button:freeze',
};

/** The templates the actor of `o` asks for as `o` stands (its effects included: a splat, a summon's glow). */
export function templatesOf(o: Obj): TemplateName[] {
  const out: TemplateName[] = [];
  // A hero's splat is its own prefab; a pack without it draws the minion's.
  if (o.splat > 0) out.push(...(o.kind === 'hero' ? ['heroSplat', 'splat'] as const : ['splat'] as const));
  switch (o.kind) {
    case 'minion':
      out.push(o.golden ? 'minionGolden' : 'minion');
      // The plane of its outline as it attacks (any minion of a combat may).
      out.push(o.golden ? 'highlightGolden' : 'highlight');
      // A golden taunt falls back to the plain one in a pack without its own.
      if (o.taunt) out.push(...(o.golden ? ['tauntGolden', 'taunt', 'tauntFxGolden', 'tauntFx'] as const : ['taunt', 'tauntFx'] as const));
      if (o.taunt && o.stealth) out.push(...(o.golden ? ['tauntStealthGolden', 'tauntStealth'] as const : ['tauntStealth'] as const));
      // Its change comes with the look: a step that takes the look away finds the parts it breaks into.
      if (o.elite) out.push(...(o.golden ? ['dragonGolden', 'dragon'] as const : ['dragon'] as const));
      if (o.golden) out.push('glints');
      if (o.spellburst) out.push('spellburst');
      if (o.frenzy) out.push('frenzy', 'spellburst');
      if (o.battlecry > 0) out.push('battlecry');
      if (o.shield > 0) out.push('shield');
      if (o.poisonous) out.push('poison');
      else if (o.venomous) out.push('venom');
      else {
        // In a pack without the badge what stands there otherwise does.
        if (o.badge) out.push(o.badge);
        if (o.trigger) out.push('trigger');
        else if (o.lifesteal) out.push('lifesteal');
      }
      if (o.windfury) out.push('windfury');
      if (o.stealth) out.push('stealth');
      if (o.reborn) out.push('reborn', 'rebornShards');
      if (o.deathrattle) out.push('deathrattle');
      if (o.frozen) out.push('frozen');
      if (o.immune) out.push('immune');
      if (o.silenced) out.push('silence');
      if (o.dormant) out.push('dormant', 'dormantFx');
      if (o.elusive) out.push('elusive');
      if (o.enraged) out.push('enrage');
      if (o.side === 'B' && o.tier > 0) out.push('tierShield');
      if (o.summon > 0) out.push('summonGlow');
      break;
    case 'hero':
      // The frame by the card's rarity is known once portraits.json is read: every frame the pack has is built.
      out.push('hero', 'hero:epic', 'hero:legendary', 'armor', 'armorFx', 'heroAttack');
      break;
    case 'bob':
      out.push('bob', 'tierBadge', 'tierShield');
      break;
    case 'heroPower':
      // A pack without the golden one draws the plain.
      if (o.golden) out.push('heroPowerGolden');
      out.push('heroPower');
      if (o.price >= 0) out.push('price:power');
      break;
    case 'button': {
      const b = BUTTONS[o.key];
      if (b) out.push(b);
      if (o.price >= 0) out.push('price:button');
      break;
    }
    case 'spell':
      out.push('bobSpell', 'bobSpellTier');
      if (o.price >= 0) out.push('price:spell');
      if (o.frozen) out.push('spellFrozen');
      if (o.elite) out.push('dragonSpell');
      break;
    case 'leader':
      out.push(...(o.team > 0 ? ['leaderTeam', 'teamGlow'] as const : ['leaderTile'] as const));
      break;
    case 'portal':
      out.push('duoPortal');
      break;
    case 'trinket':
      out.push('trinket');
      break;
    case 'screen':
      out.push('screens');
      break;
    case 'hand':
    case 'choice':
    case 'weapon':
    case 'counter':
      break;
  }
  return out;
}

/**
 * The texture group of an object (P4g): its kind, a screen object by its role. The warm-up names each group's
 * textures; the scene loads a group before a step shows an object of it.
 */
export function textureGroup(o: Pick<Obj, 'kind' | 'key'>): string {
  // A mulligan mark and the two result variants have suffixes. A turn button
  // should not pull in the result screens, fatigue and all their pictures.
  if (o.kind === 'cnScreen') return o.key.split(':', 2).join(':');
  return o.kind === 'screen' ? `screen:${roleOf(o.key) ?? ''}` : o.kind;
}

/** The texture group of the turn's rope. */
export const ROPE_GROUP = 'rope';

/** The texture group of a board (`textureGroup`). */
export const boardGroup = (board: string): string => `board:${board}`;

/** The texture groups a state draws: its board and its objects' groups, into `out`. */
export function stateGroups(state: SceneState, out: Set<string>): Set<string> {
  out.add(boardGroup(state.board));
  for (const key in state.objects) out.add(textureGroup(state.objects[key] as Obj));
  return out;
}
