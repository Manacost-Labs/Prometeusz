// A dying minion (docs/fidelity.md 19): `Card_Play_Ally_Death` puts `GenFX_Card_InPlay-AllyPortrait_Death` (the shader
// `Custom/Card/UnlitDesat`) on its portrait with the card's picture in it, and `AllyInPlay_Death` takes it to grey and
// its two gems down in 0.333 s. The stone frame stays as it is. A location's meshes are at other paths than the clip's,
// so nothing of it darkens. The numbers are the clip's first and last keys, straight lines between them.

/** What of a dying card a material is; its darkening is the actor's `ActorFx.dying`, 0..1. */
export type Dying = 'portrait' | 'gem';

/** `_ValueRange` and `_Color` (the same in all three) of the portrait at 0 and at 0.333 s; `_Transistion` goes 0 to 1. */
const VALUE = [1.268657, 1.076349] as const;
const COLOR = [0.992157, 0.823529] as const;
/** `_Fade` of the gems over the clip: 0.996 to 0.643 (attack) and 0.635 (health). */
const GEM = 0.64;

const GLSL: Readonly<Record<Dying, string>> = {
  // `t` itself, unlit (`_LightingBlend` 0), mixed with `_Color * 0.3 * _ValueRange * (r + g + b)`.
  portrait: `if (uDying > 0.0) { vec3 t = texture2D(map, vUv).rgb;
    float grey = 0.3 * mix(${VALUE[0].toFixed(6)}, ${VALUE[1].toFixed(6)}, uDying) * (t.r + t.g + t.b);
    gl_FragColor.rgb = mix(t, vec3(mix(${COLOR[0].toFixed(6)}, ${COLOR[1].toFixed(6)}, uDying) * grey), uDying); }`,
  gem: `gl_FragColor.rgb *= mix(1.0, ${GEM.toFixed(2)}, uDying);`,
};

/** The gems' program. */
const GEMS = 'Hero/Diffuse/DiffuseAlphaMaskScroller';

export const dyingRole = (shader: string, portrait: boolean): Dying | null => (portrait ? 'portrait' : shader === GEMS ? 'gem' : null);

/** The fragment program with the death at its end. */
export function withDeath(frag: string, role: Dying): string {
  const end = frag.lastIndexOf('}');
  return `uniform float uDying;\n${frag.slice(0, end)} ${GLSL[role]} ${frag.slice(end)}`;
}
