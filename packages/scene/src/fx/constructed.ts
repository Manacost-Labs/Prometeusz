// The effects of a Constructed game whose meshes the scene draws (docs/fidelity.md, session 4), apart from the shared
// ones of `MESH_EFFECTS` (`fx/index.ts`): their clips move their materials too (`NodeRig` with `materials`).

/** Effects of particles.json drawn with their meshes on P2l's table alone. */
export const CN_MESH_EFFECTS: ReadonlySet<string> = new Set([
  // The class banner of a secret that goes off: its shield, rings and daggers.
  'std.secret.banner.mage', 'std.secret.banner.hunter', 'std.secret.banner.paladin', 'std.secret.banner.rogue', 'std.secret.banner.wanderer',
]);
