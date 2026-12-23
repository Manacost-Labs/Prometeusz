// The text of a signature card in the hand comes and goes (docs/assets.md "Signature cards"): where its name, its text and
// the gradient under them stand is read from the FSM of the card's actor, how they go is a function of the time since.
import * as THREE from 'three';
import { ease } from '../easing.ts';
import type { FsmDoc, Pose, SecInstance } from '../render/section.ts';

/** What the FSM moves, by the end of its path under `RootObject`. */
const NODES = { name: '/NameBanner_Mesh/NameUberText', divider: '/NameBanner_Mesh/Divider', text: '/PowersUberText', gradient: '/TextGradient' } as const;
export type TextNode = keyof typeof NODES;
export type TextPlaces = Readonly<Partial<Record<TextNode, THREE.Matrix4>>>;

export interface TextStates {
  /** The text shown (`Text_On`), away (`Text_Off`), and the name alone up (`Text_On_NoPower`: a minion without a text). */
  on: TextPlaces;
  off: TextPlaces;
  bare: TextPlaces;
  /** The colour of the race's line. */
  race: readonly [number, number, number];
}

/** How long a hovered card keeps its text before it goes, ms (`code.signature.textDelay`). */
export const TEXT_DELAY = 4000;
/** `Text_Transition_Off`, ms: the text sinks and fades, from `slide` the name slides down and the gradient folds. */
export const TEXT_OFF = { fade: 100, race: 10, slide: 50, fold: 150, whole: 200 } as const;

type Action = FsmDoc['fsms'][string] extends infer D ? D extends { states: { actions: (infer A)[] }[] } ? A : never : never;

/** The states of the actor's text, null without them (the oldest frame: its text stays). */
export function textStates(
  inst: SecInstance, fsm: FsmDoc | null, hierarchy: (inst: SecInstance, keepRoot: boolean, poses?: Readonly<Record<string, Pose>>) => THREE.Matrix4[],
): TextStates | null {
  const key = inst.fsm?.find((k) => /\|[^/]+\/RootObject$/.test(k));
  const doc = key === undefined ? undefined : fsm?.fsms[key];
  if (!doc) return null;
  const actions = (event: string): readonly Action[] => {
    const to = doc.global?.find((g) => g.event === event)?.to;
    return doc.states.find((s) => s.name === to)?.actions.filter((a) => a.enabled) ?? [];
  };
  const places = (event: string): TextPlaces | null => {
    const poses: Record<string, Pose> = {};
    for (const a of actions(event)) {
      const node = (a.params.gameObject as { node?: string } | undefined)?.node;
      const field = a.action === 'SetPosition' ? 'p' : a.action === 'SetScale' ? 's' : null;
      const t = inst.transforms.find((x) => x.path === node);
      if (!t || !field) continue;
      poses[t.path] = { ...poses[t.path], [field]: (['x', 'y', 'z'] as const).map((c, i) => (typeof a.params[c] === 'number' ? a.params[c] : t[field][i] ?? 0)) };
    }
    if (Object.keys(poses).length === 0) return null;
    const at = hierarchy(inst, false, poses);
    const out: Partial<Record<TextNode, THREE.Matrix4>> = {};
    for (const [name, end] of Object.entries(NODES) as [TextNode, string][]) {
      const m = at[inst.transforms.findIndex((t) => t.path.endsWith(`/RootObject${end}`))];
      if (m) out[name] = m;
    }
    return out;
  };
  const on = places('Text_On'), off = places('Text_Off');
  if (!on || !off) return null;
  const race = actions('Text_On').find((a) => a.action === 'SetUberTextColor'
    && (a.params.uberTextObject as { node?: string } | undefined)?.node?.endsWith('/RacePlate_UberText') === true)?.params.textColor;
  const [r = 1, g = 1, b = 1] = Array.isArray(race) ? race as number[] : [];
  return { on, off, bare: places('Text_On_NoPower') ?? on, race: [r, g, b] };
}

/** How much of the text's things is left `ms` into `Text_Transition_Off`: their opacity, and how far each has gone. */
export interface TextShare { text: number; race: number; sunk: number; slid: number }

const unit = (x: number): number => Math.min(Math.max(x, 0), 1);

/** `ms` 0: shown whole; at `TEXT_OFF.whole` and over: away. */
export function textShareAt(ms: number, out: TextShare): TextShare {
  const f = unit(ms / TEXT_OFF.fade);
  out.text = 1 - ease('inQuad', f);
  out.race = 1 - unit(ms / TEXT_OFF.race);
  out.sunk = ease('outQuad', f);
  out.slid = ease('outQuad', unit((ms - TEXT_OFF.slide) / TEXT_OFF.fold));
  return out;
}

/** `out` between the places `a` and `b`: they differ by a shift or a scale along the axes, so the numbers are mixed. */
export function between(a: THREE.Matrix4, b: THREE.Matrix4, u: number, out: THREE.Matrix4): THREE.Matrix4 {
  for (let i = 0; i < 16; i++) out.elements[i] = (a.elements[i] ?? 0) + ((b.elements[i] ?? 0) - (a.elements[i] ?? 0)) * u;
  return out;
}
