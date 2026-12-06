// The scene the player draws on. Until @hearthpulse/scene (P4a) is in main this is the 2D stand-in; then both lines
// read `from '@hearthpulse/scene'`, and stub.ts and contract.ts go.
export { createScene, PackError } from './stub.ts';
export type { CardSpot, CreateScene, PackRef, ReplayScene, SceneEvent, SceneOptions } from './contract.ts';
