// Extra tables have a pool of their own and never enter the mandatory texture queue of a replay.
import * as THREE from 'three';
import type { BoardOption } from '../appearance.ts';
import { fetchBuffer, fetchBytes, fetchText } from '../fetch.ts';
import { inPack } from '../pack.ts';
import { meshGeometry } from './buffers.ts';
import type { Kit, Part } from './kit.ts';
import type { TexRef } from './materials.ts';
import { combatPose, parts, sectionMaterials, type Loaded, type SecInstance, type SecScene } from './section.ts';
import { boardGroup } from './view.ts';
import { boardAmbient } from './lighting.ts';

type Phase = 'tavern' | 'combat';
export interface BoardFace {
  group: THREE.Group;
  /** Keep the Battlegrounds interface around a surface or fill in missing wrapper meshes. */
  keep(name: string): boolean;
  ambient: THREE.Vector3 | null;
  corners: boolean;
}
export interface BoardModel {
  combat: BoardFace;
  tavern?: BoardFace;
  dispose: () => void;
}
interface SkinFile extends Pick<SecScene, 'meshes' | 'materials' | 'textures'> {
  version: 1;
  surfaceOnly?: boolean;
  boards: { combat: SecInstance; tavern?: SecInstance };
}
interface Resources {
  base: string;
  section?: SecScene;
  live?: Kit['boards'];
  compact: boolean;
  current: () => boolean;
  texture(ref: TexRef): Promise<THREE.Texture>;
  free(texture: THREE.Texture): void;
}

/** Incorporate only the standard table's scenery. Never import its deck, weapon sockets or hero frames. */
function stormwind(section: SecScene | undefined, compact: boolean): SecInstance {
  const board = section?.boards.standard;
  if (!board) throw new Error('No Stormwind table');
  const nodes = board.nodes.filter(({ path, visible }) => {
    if (!visible || path.includes('STW_Gryphon_Animated')) return false;
    if (path.startsWith('STW/Board_STW/STW_PlaySurfaceProjected/')) return true;
    if (compact) return false;
    return /^STW\/Board_STW\/(STW_(Church|ClockTower|GryphonTower|Inn)Projected|Ground_)/.test(path)
      || /^STW\/Clickables\/(Lamp_Clickable|STW_Flag|STW_InnDoor|WellBucket_Clickable|STW_WellDamage|STW_ClockTowerClickable|ClockTower_Damage|STW_ShingleFall)\//.test(path);
  });
  return { ...board, nodes };
}

const keepSurfaceFrame = (name: string): boolean => !/\/PlaySurface\d+$/.test(name);

// A custom play mat can borrow the live board. Nothing in the pack can change those meshes or their placement.
function playMat(board: SecInstance, loaded: Loaded, live: readonly Part[]): Part[] {
  const slots = new Map(board.nodes.filter((n) => n.visible && !keepSurfaceFrame(n.path)).map((n) => [n.path, n.mats]));
  const table = live.filter((p) => !keepSurfaceFrame(p.name));
  if (!table.length || slots.size !== table.length) throw new Error('Incomplete table surface');
  return table.map((part) => {
    const ids = slots.get(part.name);
    const mat = ids?.length === 1 && ids[0] && loaded.material(ids[0]);
    if (!mat || !mat.tex._MainTex) throw new Error('Incomplete table surface');
    return { ...part, mats: [mat] };
  });
}

function keepWrapper(group: THREE.Group): BoardFace['keep'] {
  const has = (pattern: RegExp): boolean => group.children.some((m) => pattern.test(m.name));
  const table = !has(/\/TableTop$/);
  const leaderboard = !has(/\/Bacon_Leaderboard_Frame$/);
  return (name) => (table && name.endsWith('/TableTop')) || (leaderboard && /\/Bacon_Leaderboard_Frame(_shadow)?$/.test(name));
}

// Let already started decodes finish before disposing their images. Never issue a whole board's requests at once.
async function batch<T>(items: Iterable<T>, load: (item: T) => Promise<void>, current: () => boolean): Promise<void> {
  const rest = [...items];
  let error: Error | undefined;
  const worker = async (): Promise<void> => {
    while (rest.length && !error && current()) {
      try { await load(rest.pop() as T); } catch (e) { error = e instanceof Error ? e : new Error('Board load failed'); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (error) throw error;
  if (!current()) throw new Error('Superseded board');
}

/** A complete load or nothing. The caller continues drawing the previous table until all resources are ready. */
export async function loadBoard(entry: BoardOption, r: Resources): Promise<BoardModel> {
  const preset = entry.id === 'stormwind';
  const skin: SkinFile | undefined = entry.file
    ? JSON.parse(await fetchText(entry.file, 4 * 1024 * 1024)) as SkinFile : undefined;
  const pool = skin ?? r.section;
  if (!pool || (!preset && skin?.version !== 1)) throw new Error('Unknown board format');
  const boards: Partial<Record<Phase, SecInstance>> = skin?.boards ?? { combat: stormwind(r.section, r.compact) };
  const phases: Phase[] = boards.tavern ? ['combat', 'tavern'] : ['combat'];
  const table = entry.viewer && skin?.surfaceOnly === true ? r.live : undefined;
  if (table && !boards.tavern) throw new Error('Incomplete table surface');
  const geometries = new Map<string, THREE.BufferGeometry>();
  const textures = new Map<string, THREE.Texture>();
  const materials: THREE.Material[] = [];
  const groups: THREE.Group[] = [];
  const dispose = (): void => {
    for (const g of groups) g.removeFromParent();
    for (const m of materials) m.dispose();
    for (const geo of geometries.values()) geo.dispose();
    for (const t of textures.values()) r.free(t);
  };
  try {
    const ids = new Set<string>();
    const matIds = new Set<string>();
    for (const phase of phases) {
      const inst = boards[phase];
      if (!inst?.nodes.length || inst.nodes.length > 1024 || inst.transforms.length > 8192) throw new Error('Invalid board');
      for (const n of inst.nodes) {
        if (!n.visible || n.path.endsWith('/Bacon_Leaderboard_Frame_glow')) continue;
        if (table && keepSurfaceFrame(n.path)) continue;
        if (!table) ids.add(n.mesh);
        for (const id of n.mats) if (id) matIds.add(id);
      }
    }
    const used = pool.materials.filter((m) => matIds.has(m.id));
    const defs = sectionMaterials({ textures: pool.textures, materials: used }, r.base);
    if (used.some((m) => m.tex._MainTex && !defs.get(m.id)?.tex._MainTex)) throw new Error('Missing board texture');
    const files = new Map(pool.meshes.map((m) => [m.id, m]));
    if (ids.size > 512 || defs.size !== matIds.size) throw new Error('Incomplete board');
    let vertices = 0;
    await batch(ids, async (id) => {
      const mesh = files.get(id);
      if (!mesh || !Number.isSafeInteger(mesh.vcount) || mesh.vcount < 1 || (vertices += mesh.vcount) > 1_000_000) {
        throw new Error('Invalid board mesh');
      }
      const url = inPack(mesh.file, r.base);
      const bytes = preset || entry.viewer ? await fetchBuffer(url) : (await fetchBytes(url, 16 * 1024 * 1024)).slice().buffer;
      geometries.set(id, meshGeometry(mesh, bytes));
    }, r.current);
    const loaded = { geometry: (id: string) => geometries.get(id), material: (id: string) => defs.get(id) };
    const placed = phases.map((phase) => {
      const board = boards[phase] as SecInstance;
      if (table) return playMat(board, loaded, table[phase]);
      return parts(board, loaded, { keepRoot: true, ...(phase === 'combat' && !preset && { poses: combatPose(board) }) });
    });
    const wanted = new Map<string, TexRef>();
    for (const list of placed) {
      if (!list.length) throw new Error('Empty board');
      for (const p of list) for (const m of p.mats) {
        for (const ref of Object.values(m.tex)) if (ref) wanted.set(ref.url, ref);
      }
    }
    if (!wanted.size || wanted.size > 128) throw new Error('Invalid board textures');
    await batch(wanted.values(), async (ref) => {
      textures.set(ref.url, await r.texture(ref));
    }, r.current);
    const faces = placed.map((list, i): BoardFace => {
      const group = boardGroup(list, { tex: (ref) => textures.get(ref.url) as THREE.Texture });
      groups.push(group);
      for (const child of group.children) {
        if (!(child instanceof THREE.Mesh)) continue;
        const material = child.material as THREE.Material | THREE.Material[];
        materials.push(...(Array.isArray(material) ? material : [material]));
      }
      return {
        group, ambient: boardAmbient(boards[phases[i] as Phase]),
        keep: preset || table ? keepSurfaceFrame : keepWrapper(group), corners: !!table || (preset && r.compact),
      };
    });
    const combat = faces[0] as BoardFace;
    const tavern = preset ? combat : faces[1];
    return { combat, ...(tavern && { tavern }), dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
