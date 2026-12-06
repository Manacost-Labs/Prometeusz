import en from './en.json';
import ru from './ru.json';

// Flat keys as in the app. Match.*, Main.Place.* are the app's strings copied as they are (design.md, «Тексты»);
// Player.* are the player's own.

export type Lang = 'ru' | 'en';
export type TextKey = keyof typeof ru;

const tables: Record<Lang, Record<TextKey, string>> = { ru, en };

export interface Texts {
  readonly lang: Lang;
  /** The text of `key`; `{0}`, `{1}`… are replaced by `args` in order. */
  t(key: TextKey, ...args: (string | number)[]): string;
  /** A place: "1-е", "2nd"; "—" without one (the app's `Ordinal`). */
  place(n: number): string;
}

export function isLang(value: unknown): value is Lang {
  return value === 'ru' || value === 'en';
}

export function texts(lang: Lang): Texts {
  const table = tables[lang];
  const t = (key: TextKey, ...args: (string | number)[]): string =>
    table[key].replace(/\{(\d+)\}/g, (whole, i: string) => {
      const arg = args[Number(i)];
      return arg === undefined ? whole : String(arg);
    });
  return {
    lang,
    t,
    place: n => {
      if (n <= 0) return '—';
      if (n === 1) return t('Main.Place.1');
      if (n === 2) return t('Main.Place.2');
      if (n === 3) return t('Main.Place.3');
      return t('Main.Place.N', n);
    },
  };
}
