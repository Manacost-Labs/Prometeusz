// @hearthpulse/scene: the Battlegrounds table of a replay in 3D (contract "Сцена" of TASK-2026-12-05-web-replay-player).
import type { createScene } from './scene.ts';

export { aheadUrls, createScene, supportsWebGL2, resolveCards, sceneSteps, StepScenes, textureUrls, CARDS_HEADERS_MS, CARDS_STALL_MS, PRELOAD_STEPS, TEXTURE_CAPACITY } from './scene.ts';
export type { CardsJson, PackRef, ReplayScene, SceneEvent, SceneOptions, SceneSteps, StatArt } from './scene.ts';
export type { AppearanceOption, Lighting, ReplayAppearance } from './appearance.ts';
export { ConstructedScenes } from './constructed/steps.ts';
export { snapshotConstructed } from './constructed/snapshot.ts';
export { choreographConstructed } from './constructed/choreo.ts';
export { standardCardsFile, standardTextFile } from './constructed/looks.ts';
export type { StandardCard, StandardCards, StandardText } from './constructed/looks.ts';
/** The type of `createScene`, for the player's point of attachment (contract "Сцена"). */
export type CreateScene = typeof createScene;
export { snapshot, frameContexts, emptyState } from './snapshot.ts';
export type { CardBook, CardInfo, FrameContext } from './snapshot.ts';
export { choreograph, sceneAt } from './choreo.ts';
export type { Lane, Timeline, Track } from './choreo.ts';
export { marks } from './marks.ts';
export type { Mark } from './marks.ts';
export type { Obj, ObjKind, SceneState, Tone } from './model.ts';
export { CLIENT, KIND_MS, PART, PAUSE } from './timings.ts';
export { project } from './layout.ts';
export { TextureCache } from './textures.ts';
export { CARD_IMAGE_BASE, compressedMeshPack, inPack, isCardPicture, manacostRenderUrl, MANACOST_RENDER_BASE, packRenders, PackError, renderUrls, renderFile } from './pack.ts';
export type { PackRenders } from './pack.ts';
export { cardAt, cardStats, objectAt } from './hit.ts';
export type { CardSpot, CardStats, FrameBox } from './hit.ts';
export { RENDER_GEMS, renderGems } from './render/actors.ts';
export type { RenderGem } from './render/actors.ts';
export { formatStat, parseFnt } from './render/numbers.ts';
export type { BmFont } from './render/numbers.ts';
export { Playback } from './playback.ts';
export type { TextureSource } from './textures.ts';
export { SoundGate, stepCues } from './sound/cues.ts';
export type { CardSoundKind, Cue, StepFacts } from './sound/cues.ts';
export { planCues, readSoundIndex, soundsFile } from './sound/plan.ts';
export type { PlannedSound, SoundDef, SoundIndex } from './sound/plan.ts';
export { SceneSound } from './sound/mixer.ts';
export type { AudioOut, Voice } from './sound/mixer.ts';
