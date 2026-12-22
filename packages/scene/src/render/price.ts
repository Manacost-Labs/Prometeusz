// The coins of the tavern with their prices (a file whose summary has `clientFields`): on the refresh, upgrade and freeze
// buttons, on the tavern spells and on our hero power. What the price is says the file (`pricesOf`); here is where the
// client's prefabs have the coin and its `CostUberText`. A minion has no price in the file, so it has no coin.
import * as THREE from 'three';
import { pricesOf, type BgPrices, type BgReplay } from '@hearthpulse/hpr';
import type { ObjKind } from '../model.ts';
import type { Part, Template, UberLabel } from './kit.ts';
import type { Loaded, PlaceOptions, SecInstance, SecScene } from './section.ts';

export type PriceTemplate = 'price:button' | 'price:power' | 'price:spell';

/** The template of a kind's coin; none for a kind that has no price. */
export const PRICE_TEMPLATES: Partial<Record<ObjKind, PriceTemplate>> = {
  button: 'price:button', heroPower: 'price:power', spell: 'price:spell',
};

/** The node of the coin (a button's, a hero power's) and the one the spell's coin and number stand under. */
const COIN = 'Gem_Mana';
const SPELL_COST = '/CostObject';

type Recipe = (s: SecScene, l: Loaded) => Template | null;

/** The recipes of `PriceTemplate` (the helpers passed in: `render/section.ts` imports this file). */
export function priceRecipes(
  parts: (inst: SecInstance, loaded: Loaded, o?: PlaceOptions) => Part[], label: (inst: SecInstance, end?: string) => UberLabel | null,
): Record<PriceTemplate, Recipe> {
  const tag = (list: Part[], inst: SecInstance): Template | null => {
    const text = label(inst, '/CostUberText');
    return list.length > 0 && text ? { parts: list, anchors: {}, label: text } : null;
  };
  return {
    'price:button': ({ actors: { button } }, l) => (button ? tag(parts(button, l, { only: [COIN] }), button) : null),
    // The hero power's prefab has the mana crystal; in the tavern the client covers it with the coin of its spell table
    // (`Card_Play_HeroPower_CoinManaGem`), which the pack has not. The button's coin is the client's own mesh and
    // material of a gold price and stands in its prefab exactly where the hero power has the crystal, as big.
    'price:power': ({ actors }, l) => {
      const power = actors['hero.power'];
      return power && actors.button ? tag(parts(actors.button, l, { only: [COIN] }), power) : null;
    },
    'price:spell': ({ actors }, l) => {
      const spell = actors['bob.spell'];
      return spell ? tag(parts(spell, l, { under: `${SPELL_COST}/` }), spell) : null;
    },
  };
}

/** The node a kind's coin and number hang under with a place of its own on a phone: actor, the end of its path. */
export const PRICE_NODE: Partial<Record<ObjKind, readonly [actor: string, end: string]>> = { spell: ['bob.spell', SPELL_COST] };

/** Per step, the prices to draw; none for an older file, whose picture stays without coins. */
export function drawnPrices(replay: Pick<BgReplay, 'header' | 'steps'>): readonly BgPrices[] {
  return replay.header.summary?.clientFields === true ? pricesOf(replay.steps) : [];
}

/** Is a face turned by `m` still up? The coin is taller than the token's rim: it would stick out behind its back. */
export const faceUp = (m: THREE.Matrix4): boolean => m.elements[5] > 0;

/**
 * The coin's material (`Gem_Mana_Coin`, `DiffuseAlphaMaskScroller`) as the mana crystals and the gold coins have it: `_tint`
 * colours the passing glow alone and `_Fade`, white here, the whole (допущение: `constructed/rack.ts` `lightGem`), and
 * its cyan `_Color` is no property of the shader. Our program multiplies everything by both.
 */
export function lightCoins(meshes: readonly THREE.Object3D[]): void {
  for (const m of meshes) {
    const mat = m instanceof THREE.Mesh && m.name.endsWith(`/${COIN}`) ? (m.material as unknown) : null;
    if (!(mat instanceof THREE.ShaderMaterial)) continue;
    const { tint, tint2, tintFx } = mat.uniforms;
    const all: unknown = tint?.value, glow: unknown = tint2?.value, whole: unknown = tintFx?.value;
    if (!(all instanceof THREE.Vector4 && glow instanceof THREE.Vector4 && whole instanceof THREE.Vector4)) continue;
    glow.multiply(whole);
    whole.set(1, 1, 1, 1);
    all.set(1, 1, 1, 1);
  }
}
