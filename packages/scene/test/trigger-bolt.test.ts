// The bolt under a minion that triggers (`spells.trigger`, `Card_Play_Ally_Trigger_Quick`: its FSM shows `TriggerModel` at
// its birth and leaves it on; row 25).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TriggerBadge, WeaponBadges } from '../src/constructed/badges.ts';
import type { Obj } from '../src/model.ts';
import type { Host } from '../src/render/changes.ts';
import { actorFx } from '../src/render/materials.ts';
import { sectionKit, type FsmDoc, type SecScene } from '../src/render/section.ts';
import { neededTemplates } from '../src/scene.ts';
import { stdLook, stdTemplatesOf } from '../src/constructed/standard.ts';
import { templatesOf } from '../src/render/needs.ts';
import { blank } from '../src/snapshot.ts';
import { CARDS, game } from './cn-game.ts';
import { packFile } from './pack-data.ts';

const minion = (o: Partial<Obj>): Obj => ({ ...blank('m', 'minion', [0, 0, 0], 1), cardId: 'X', ...o });

describe('the bolt of a minion that triggers', () => {
  const cards = { ...CARDS, TRIGGERS: { type: 'MINION', mechanics: ['TRIGGER_VISUAL', 'DEATHRATTLE'] } };
  const at = (tags: string): Obj | undefined => {
    const { s, replay } = game(['S MAIN_READY', `E 10 L PLAY 1 TRIGGERS MINION ATK=1 COST=1 HEALTH=1${tags}`, 'E 11 L PLAY 2 MINION_1 MINION ATK=1 COST=1 HEALTH=1', 'T 2 O 30', 'S MAIN_READY'], cards);
    const last = s.snapshot(replay.steps.length - 1).objects;
    expect(last.c11?.trigger).toBe(false);
    return last.c10;
  };

  it("is there by the card's `TRIGGER_VISUAL`, and goes with a silence, as its skull does", () => {
    expect(at('')).toMatchObject({ trigger: true, deathrattle: true });
    expect(at(' SILENCED=1')).toMatchObject({ trigger: false, deathrattle: false });
  });

  it('gives way to poison and venom, and lifesteal to it: one badge at the place', () => {
    const badges = (o: Partial<Obj>): string[] => templatesOf(minion(o)).filter((t) => ['trigger', 'poison', 'venom', 'inspire', 'lifesteal'].includes(t));
    expect(badges({ trigger: true })).toEqual(['trigger']);
    expect(badges({ trigger: true, lifesteal: true })).toEqual(['trigger']);
    expect(badges({ trigger: true, poisonous: true })).toEqual(['poison']);
    expect(badges({ trigger: true, venomous: true })).toEqual(['venom']);
    expect(badges({ trigger: false, lifesteal: true })).toEqual(['lifesteal']);
    expect(badges({ inspire: true })).toEqual(['inspire']);
    expect(badges({ inspire: true, lifesteal: true })).toEqual(['inspire']);
    expect(badges({ inspire: true, poisonous: true })).toEqual(['poison']);
  });

  it('a weapon, a location and a hero power have it too, a minion with Inspire its own badge', () => {
    const own = {
      ...cards, W: { type: 'WEAPON', mechanics: ['TRIGGER_VISUAL'] }, L: { type: 'LOCATION', mechanics: ['TRIGGER_VISUAL'] },
      I: { type: 'MINION', mechanics: ['INSPIRE'] }, HERO_05bp: { type: 'HERO_POWER', mechanics: ['TRIGGER_VISUAL'] },
    };
    const { s, replay } = game([
      'S MAIN_READY', 'E 10 L PLAY 0 W WEAPON ATK=1 HEALTH=2 LIFESTEAL=1', 'E 11 L PLAY 1 L LOCATION HEALTH=3', 'E 12 L PLAY 2 I MINION ATK=1 HEALTH=1',
      'E 13 L PLAY 3 I MINION ATK=1 HEALTH=1 SILENCED=1', 'T 2 O 30', 'S MAIN_READY',
    ], own);
    const o = s.snapshot(replay.steps.length - 1).objects;
    const drawn = (key: string): string[] => stdTemplatesOf(o[key] as Obj).filter((t) => /Trigger$|^inspire$|Lifesteal$/.test(t));
    expect(drawn('c10')).toEqual(['weaponTrigger']);
    expect(drawn('c11')).toEqual(['locationTrigger']);
    expect(drawn('c12')).toEqual(['inspire']);
    expect(drawn('c13')).toEqual([]);
    expect(drawn('c4')).toEqual(['powerTrigger']);
    // Ours has no such mechanic.
    expect(drawn('c2')).toEqual([]);
    expect([...neededTemplates(replay, stdLook({}))]).toEqual(expect.arrayContaining(['weaponTrigger', 'locationTrigger', 'powerTrigger', 'inspire']));
  });

  it('the bolt and the heart write depth, so that their own star shines behind them; a skull does not', () => {
    const made = new Map<string, THREE.Material>();
    const host: Host = {
      build: (name) => {
        const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
        made.set(name, mat);
        return new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), mat));
      },
      template: () => undefined, clip: () => undefined, fx: actorFx(), probe: false,
    };
    const weapon = blank('w', 'weapon', [0, 0, 0], 1);
    new WeaponBadges(host).draw({ ...weapon, trigger: true, deathrattle: true });
    new WeaponBadges(host).draw({ ...weapon, lifesteal: true });
    new TriggerBadge(host, 'powerTrigger').draw({ ...blank('p', 'heroPower', [0, 0, 0], 1), trigger: true });
    expect(Object.fromEntries([...made].map(([k, m]) => [k, m.depthWrite]))).toEqual({ weaponTrigger: true, weaponDeathrattle: false, weaponLifesteal: true, powerTrigger: true });
  });

  const scene = packFile('scene.json') as SecScene | null;
  it.runIf(scene?.spells['std.weapon.trigger'])('the pack has each badge: one picture where its prefab has it', async () => {
    if (!scene) return;
    const want = ['trigger', 'weaponTrigger', 'locationTrigger', 'powerTrigger', 'inspire'] as const;
    const kit = await sectionKit(scene, packFile('fsm.json') as FsmDoc | null, 'https://pack.test/', () => Promise.resolve(new ArrayBuffer(4 << 20)), want);
    const at = (name: (typeof want)[number]): number[][] => (kit.templates[name]?.parts ?? []).map((p) => p.matrix.elements.slice(12, 15).map((v) => Math.round(v * 1000) / 1000));
    expect(at('weaponTrigger')).toEqual([[0, 0.241, -0.673]]);
    expect(at('powerTrigger')).toEqual([[0, 0.21, -0.673]]);
    expect(at('locationTrigger')).toEqual([[-0.007, 0.191, -0.827]]);
    expect(at('inspire')).toEqual(at('trigger'));
  });
});
