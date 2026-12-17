// The screens of the game over the table (hero choice, Discover, end screen) and the turn of the combat table's
// corners, as one module: what the shared files of the scene call (README.md lists each point of attachment).
import type { ObjKind } from '../model.ts';
import type { Actor, ActorContext } from '../render/actors.ts';
import { ChoiceActor, ScreenActor } from './actors.ts';

export { choreoScreens, type TrackSink } from './choreo.ts';
export { cornerClipFiles, loadCornerClips, loadInstanceClips, SCREEN_ACTORS, SCREEN_SPELLS, screenKit, screenParts, type ScreenKit } from './kit.ts';
export type { ClipsDoc } from './clips.ts';
export { previewObject, screenObjects, screenProbes } from './objects.ts';
export { heroNameKey, textPicture, TEXT, type TextPicture } from './text.ts';

/** The screens' actors (`ActorContext.actor`): offered cards and screen objects; null for the scene's own kinds. */
export function screenActor(kind: ObjKind, ctx: ActorContext): Actor | null {
  if (kind === 'choice') return new ChoiceActor(ctx);
  if (kind === 'screen') return new ScreenActor(ctx);
  return null;
}
