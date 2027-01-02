/**
 * Messages: Chrome's own catalog in automatic mode, else the packaged catalog of the chosen
 * language, which `setLanguage` reads. Shared by the panel and the service worker. Only the panel
 * bundles English (`bundleEnglish`, from its entry), so it shows English at once in any mode and
 * falls back to it. The worker carries no catalog (its size budget): until a chosen catalog is
 * read, and for a message it lacks, it reads Chrome's (the browser's language, else English).
 */
import type { Language } from './model';
import { isRecord } from './storage/guards';

export type MessageKey = keyof typeof import('../../public/_locales/en/messages.json');
type Substitution = string | number;
/** The bundled English is bare texts (`vite.config.ts`); packaged catalogs have Chrome's shape. */
type Catalog = Partial<Record<MessageKey, string | { message: string }>>;

let language: Language = 'system';
/** The language `t` and formats speak: the chosen one once its catalog is read. */
let speaking: Language = 'system';
let english: Catalog = {};
/** The packaged catalog of `speaking`. */
let catalog: Catalog = {};
let pending: Promise<void> | undefined;
let revision = 0;

/** The panel's entry hands its bundled English over before anything renders. */
export function bundleEnglish(messages: Catalog): void {
  english = messages;
}

/**
 * Read only packaged catalogs: Chrome's message API cannot select an explicit language. The
 * previous language keeps speaking until the new catalog is read, so no message falls back to
 * another language in between.
 */
export function setLanguage(next: Language): Promise<void> {
  if (next === language && pending) return pending;
  language = next;
  const current = ++revision;
  const speak = (messages: Catalog) => {
    speaking = next;
    catalog = messages;
  };
  pending = (async () => {
    if (next === 'system' || (next === 'en' && english.languageTag)) return speak({});
    try {
      const response = await fetch(
        chrome.runtime.getURL(`_locales/${next.replace('-', '_')}/messages.json`),
      );
      const messages: unknown = response.ok ? await response.json() : undefined;
      if (current !== revision) return;
      if (!isRecord(messages)) throw new Error('unread');
      speak(messages as Catalog);
    } catch {
      // The bundled English, or Chrome's catalog, stays usable if a packaged one cannot be read;
      // the next `setLanguage` reads it again rather than return this settled attempt.
      if (current !== revision) return;
      speak({});
      pending = undefined;
    }
  })();
  return pending;
}

/** Formats follow the explicit choice, or Chrome's interface language in automatic mode. */
export function uiLocale(): string {
  return speaking === 'system' ? globalThis.chrome?.i18n?.getUILanguage() || 'en' : speaking;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(uiLocale()).format(value);
}

/** Also used by the Chrome fake; replacements never interpret HTML or replacement patterns. */
export function substituteMessage(message: string, values: readonly string[]): string {
  return message.replace(/\$P([1-9])\$/gi, (_, index: string) => values[Number(index) - 1] ?? '');
}

/** A catalog entry's text, if it has a usable one (a fetched catalog is untrusted). */
const text = (entry: string | { message?: unknown } | undefined) => {
  const message = typeof entry === 'string' ? entry : entry?.message;
  return typeof message === 'string' && message ? message : undefined;
};

export function t(key: MessageKey, ...values: Substitution[]): string {
  const substitutions = values.map((value) =>
    typeof value === 'number' ? formatNumber(value) : value,
  );
  const chosen = speaking === 'system' ? undefined : (text(catalog[key]) ?? text(english[key]));
  return (
    (chosen === undefined
      ? globalThis.chrome?.i18n?.getMessage(key, substitutions)
      : substituteMessage(chosen, substitutions)) ||
    substituteMessage(text(english[key]) ?? '', substitutions)
  );
}

/** The catalog can fall back to English even when the browser uses another language. */
export function messageLocale(): string {
  return t('languageTag');
}

/** Plural rules follow the text language, including English fallback and CJK's other form. */
export function countMessage(
  count: number,
  one: MessageKey,
  other: MessageKey,
  ...values: Substitution[]
): string {
  return t(
    new Intl.PluralRules(messageLocale()).select(count) === 'one' ? one : other,
    count,
    ...values,
  );
}
