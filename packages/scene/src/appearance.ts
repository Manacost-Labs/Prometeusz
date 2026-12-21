// Battlegrounds cosmetics are local to the viewer. Only an entry of the pack can name a file to load.
import type { BgReplay } from '@hearthpulse/hpr';
import { inPack, type Lang } from './pack.ts';
import type { CardsJson } from './scene.ts';
import type { SecScene } from './render/section.ts';
import type { BoardModel } from './render/board-skins.ts';

export const BOB = 'TB_BaconShopBob';
export const DEFAULT_BOARD = 'Default_C_Board';
export type Lighting = 'auto' | 'full' | 'low' | 'off';
export interface AppearanceOption { readonly id: string; readonly name: string }

/** A replay starts with its recorded appearance, or the default table and Bob if the data is missing. */
export interface ReplayAppearance {
  readonly boards: readonly AppearanceOption[];
  readonly bartenders: readonly AppearanceOption[];
  readonly board: string;
  readonly bartender: string;
  readonly lighting: Lighting;
  /** False when unavailable, failed, or superseded by a later selection. The last working choice stays visible. */
  selectBoard(id: string): Promise<boolean>;
  selectBartender(id: string): Promise<boolean>;
  setLighting(mode: Lighting): void;
}

export interface BoardOption extends AppearanceOption {
  viewer?: boolean;
  dbfId?: number;
  /** A skin the pack exports separately. A viewer preset never has a DBF id. */
  file?: string;
  tavern?: string;
}
type Summary = BgReplay['header']['summary'];
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const dbf = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 0x7fffffff;
const prefab = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_ -]{0,95}$/.test(v);
const BARTENDER = /^TB_BaconShopBob(?:_SKIN_[A-Z0-9]+|_TWT)?$/;

/** Reject broken optional entries individually. No fallback to a URL derived from the replay. */
export function boardOptions(manifest: unknown, base: string, section: SecScene | undefined, lang: Lang): BoardOption[] {
  const out: BoardOption[] = [{ id: DEFAULT_BOARD, dbfId: 1, tavern: 'Default_1T_Board', name: lang === 'ru' ? 'Классика' : 'Classic' }];
  const raw = record(manifest) && record(manifest.scene) ? manifest.scene.boardSkins : null;
  if (Array.isArray(raw)) {
    for (const entry of (raw as unknown[]).slice(0, 100)) {
      if (!record(entry) || !prefab(entry.prefab) || typeof entry.file !== 'string' || !entry.file.endsWith('.json')
        || !entry.prefab.includes('_') || out.some((b) => b.id === entry.prefab || (dbf(entry.dbfId) && b.dbfId === entry.dbfId))) continue;
      const name = record(entry.name) ? entry.name[lang] ?? entry.name.en : null;
      try {
        out.push({
          id: entry.prefab, file: inPack(entry.file, base),
          name: typeof name === 'string' && name.trim() ? name.slice(0, 80) : entry.prefab,
          ...(entry.viewer === true ? { viewer: true } : dbf(entry.dbfId) && { dbfId: entry.dbfId }),
          ...(prefab(entry.tavern) && { tavern: entry.tavern }),
        });
      } catch {
        // A bad skin never makes an otherwise playable pack unusable.
      }
    }
  }
  if (section?.boards.standard?.nodes.some((n) => n.visible && n.path.startsWith('STW/Board_STW/'))) {
    out.push({ id: 'stormwind', name: lang === 'ru' ? 'Штормград' : 'Stormwind' });
  }
  if (section?.boards.combat.nodes.length && section.boards.tavern.nodes.length) {
    out.push({ id: 'tavern', name: lang === 'ru' ? 'Всегда таверна' : 'Tavern throughout' });
    out.push({ id: 'combat', name: lang === 'ru' ? 'Всегда поле боя' : 'Combat throughout' });
  }
  return out;
}

export function recordedBoard(summary: Summary, catalog: readonly BoardOption[]): string {
  const name = summary?.boardSkin;
  const named = prefab(name) && catalog.find((b) => !b.viewer && (b.file || b.dbfId) && (b.id === name || b.tavern === name));
  return named ? named.id : catalog.find((b) => dbf(summary?.boardSkinId) && b.dbfId === summary.boardSkinId)?.id ?? DEFAULT_BOARD;
}

/** Combat records are indexed by the replay's turn, never by the order in which the user visited combats. */
export function combatBoards(summary: Summary, catalog: readonly BoardOption[]): ReadonlyMap<number, string> {
  const out = new Map<number, string>();
  const data = summary?.boardSkins;
  if (!Array.isArray(data)) return out;
  const ids = new Map(catalog.filter((o) => o.dbfId).map((o) => [o.dbfId, o.id]));
  for (const item of (data as unknown[]).slice(0, 1024)) {
    if (!record(item) || !dbf(item.turn) || !dbf(item.id)) continue;
    out.set(item.turn, ids.get(item.id) ?? DEFAULT_BOARD);
  }
  return out;
}

export function bartenderOptions(cards: CardsJson, missing: ReadonlySet<string>, lang: Lang): AppearanceOption[] {
  const out: AppearanceOption[] = [];
  for (const id of Object.keys(cards)) {
    if (!BARTENDER.test(id) || !cards[id] || missing.has(id)) continue;
    const label = cards[id].name?.[lang] ?? cards[id].name?.en;
    out.push({ id, name: typeof label === 'string' && label ? label : id });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, lang));
  if (!out.some((x) => x.id === BOB)) out.unshift({ id: BOB, name: lang === 'ru' ? 'Бармен Боб' : 'Bartender Bob' });
  return out;
}

export function recordedBartender(summary: Summary, cards: CardsJson, catalog: readonly AppearanceOption[]): string {
  const byName = catalog.find((b) => b.id === summary?.bartenderCardId);
  if (byName) return byName.id;
  const id = summary?.bartenderDbfId;
  return (dbf(id) && catalog.find((b) => cards[b.id]?.dbfId === id)?.id) || BOB;
}

interface AppearanceHost {
  loadBoard(entry: BoardOption, current: () => boolean): Promise<BoardModel | null>;
  warmBoard?(id: 'tavern' | 'combat'): Promise<boolean>;
  loadPortrait(id: string): Promise<boolean>;
  redraw(): void;
}

/** Owns at most one installed model. An old request, even one that finishes after dispose, cannot install a model. */
export class Appearance implements ReplayAppearance {
  readonly boards: BoardOption[];
  readonly bartenders: AppearanceOption[];
  private readonly host: AppearanceHost;
  private readonly recorded: { board: string; bartender: string; combats?: ReadonlyMap<number, string>; missingBoard?: boolean };
  private autoBoard: string;
  private requestedBoard = 'auto';
  private boardRevision = 0;
  private portraitRevision = 0;
  private closed = false;
  private boardChoice = 'auto';
  private portraitChoice = 'auto';
  private lights: Lighting = 'auto';
  model: BoardModel | null = null;
  boardId = DEFAULT_BOARD;
  bartenderId = BOB;

  constructor(boards: BoardOption[], bartenders: AppearanceOption[], recorded: Appearance['recorded'],
    lang: Lang, host: AppearanceHost) {
    this.host = host;
    this.recorded = recorded;
    this.autoBoard = recorded.board;
    const auto = (list: AppearanceOption[], id: string): AppearanceOption => ({
      id: 'auto', name: (lang === 'ru' ? 'Авто' : 'Auto') + ' · ' + (list.find((o) => o.id === id)?.name ?? id),
    });
    this.boards = [auto(boards, recorded.board), ...boards];
    if (recorded.combats && [...recorded.combats.values()].some((id) => id !== recorded.board)) {
      this.boards[0] = { id: 'auto', name: lang === 'ru' ? 'Авто · по раундам' : 'Auto · by round' };
    } else if (recorded.missingBoard) {
      this.boards[0] = { id: 'auto', name: lang === 'ru' ? 'Авто · Классика (нет скина)' : 'Auto · Classic (skin missing)' };
    }
    this.bartenders = [auto(bartenders, recorded.bartender), ...bartenders];
  }

  get board(): string { return this.boardChoice; }
  get bartender(): string { return this.portraitChoice; }
  get lighting(): Lighting { return this.lights; }

  /** Called on a displayed phase change, including a seek or a paused replay. */
  follow(turn: number, combat: boolean): void {
    const target = (combat && this.recorded.combats?.get(turn)) || this.recorded.board;
    if (target === this.autoBoard) return;
    this.autoBoard = target;
    if (this.requestedBoard === 'auto') void this.selectBoard('auto');
  }

  async selectBoard(id: string): Promise<boolean> {
    const target = id === 'auto' ? this.autoBoard : id;
    const entry = this.boards.find((b) => b.id === target);
    if (!entry || this.closed) return false;
    const rev = ++this.boardRevision;
    this.requestedBoard = id;
    const current = (): boolean => rev === this.boardRevision && !this.closed;
    if (target !== this.boardId) {
      let model: BoardModel | null = null;
      let ok = true;
      if (entry.file || target === 'stormwind') {
        model = await this.host.loadBoard(entry, current).catch(() => null);
        ok = !!model;
      } else if ((target === 'combat' || target === 'tavern') && this.host.warmBoard) {
        ok = await this.host.warmBoard(target).catch(() => false);
      }
      if (!current()) {
        model?.dispose();
        return false;
      }
      if (!ok) {
        this.requestedBoard = this.boardChoice;
        if (id === 'auto' && this.boardChoice === 'auto' && this.boardId !== DEFAULT_BOARD) {
          this.model?.dispose();
          this.model = null;
          this.boardId = DEFAULT_BOARD;
          this.host.redraw();
        } else if (id !== 'auto' && this.boardChoice === 'auto' && this.autoBoard !== this.boardId) {
          void this.selectBoard('auto');
        }
        return false;
      }
      this.model?.dispose();
      this.boardId = target;
      this.model = model;
    }
    this.boardChoice = id;
    this.host.redraw();
    return true;
  }

  async selectBartender(id: string): Promise<boolean> {
    const target = id === 'auto' ? this.recorded.bartender : id;
    if (this.closed || !this.bartenders.some((b) => b.id === target)) return false;
    const rev = ++this.portraitRevision;
    if (target !== this.bartenderId) {
      if (!await this.host.loadPortrait(target).catch(() => false) || rev !== this.portraitRevision) return false;
      this.bartenderId = target;
    }
    this.portraitChoice = id;
    this.host.redraw();
    return true;
  }

  setLighting(mode: Lighting): void {
    if (this.closed || !['auto', 'full', 'low', 'off'].includes(mode)) return;
    this.lights = mode;
    this.host.redraw();
  }

  dispose(): void {
    this.closed = true;
    this.portraitRevision++;
    this.boardRevision++;
    this.model?.dispose();
    this.model = null;
  }
}
