// src/scripts/store.ts
// All learner progress lives in the browser, under `cp-*` localStorage keys: JSON maps of
// id → true / false, plus one plain string per <BenchmarkSelector> (the chosen piece).
//
// Nothing here caches what was read, so a script always sees what another tab saved last.

export type Flags = Record<string, boolean>;

/** Checklist items ticked off, keyed by `<Task id>`. */
export const TASKS = 'cp-completed-tasks';
/** Resources marked done, keyed by `<Resource id>`. */
export const DONE = 'cp-checked-resources';
/** Resources pinned into (or unpinned from) their column, keyed by `<Resource id>`. */
export const PINNED = 'cp-pinned-resources';
/** The last page of the course the reader was on (see resume.ts). */
export const LAST_PAGE = 'cp-last-page';

/** The keys of one `<BenchmarkSelector>`, named by its `level`. */
export const benchKeys = (level: string) => ({
  primary: `cp-primary-bench-${level}`,
  pinned: `cp-pinned-bench-${level}`,
  completed: `cp-completed-bench-${level}`,
});

/** Writes that storage refused (blocked or full), so that the page still behaves for this visit. */
const unsaved = new Map<string, string | null>();

export function readString(key: string): string | null {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Every key with something saved, including what storage refused to keep. */
export function storedKeys(): string[] {
  let keys: string[] = [];
  try {
    keys = Object.keys(localStorage);
  } catch {
    // blocked: only what this visit holds
  }
  return [...new Set([...keys, ...unsaved.keys()])].filter((key) => readString(key) !== null);
}

/** Saves `value` under `key`, or removes the key when the value is null. */
export function writeString(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch (error) {
    unsaved.set(key, value);
    console.warn('Unable to save progress to localStorage:', error);
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function readFlags(key: string): Flags {
  try {
    const value: unknown = JSON.parse(readString(key) ?? '{}');
    // Anything that is not a map (a hand-edited or half-written value) counts as nothing saved.
    return isRecord(value) ? (value as Flags) : {};
  } catch {
    return {};
  }
}

export const writeFlags = (key: string, flags: Flags): void => writeString(key, JSON.stringify(flags));

/** Sets one flag and returns the whole updated map. */
export function setFlag(key: string, id: string, value: boolean): Flags {
  const flags = readFlags(key);
  flags[id] = value;
  writeFlags(key, flags);
  return flags;
}

const CHANGE = 'cp:change';

/**
 * Calls `sync` whenever what the page shows may no longer match what is saved: another tab saved
 * something, the browser brought the page back (Back button, restored form fields), or a backup
 * was imported or the progress reset on this page.
 */
export function onExternalChange(sync: () => void): void {
  addEventListener('storage', ({ key }) => {
    if (key !== null && !key.startsWith('cp-')) return;
    // What another tab saved is newer than anything this one failed to save.
    if (key === null) unsaved.clear();
    else unsaved.delete(key);
    sync();
  });
  addEventListener('pageshow', () => sync());
  addEventListener(CHANGE, () => sync());
}

/** Tells the other scripts on this page that saved progress was replaced under them. */
export const announceChange = () => void dispatchEvent(new Event(CHANGE));

/**
 * Paints one progress read-out: `container` holds a `[data-progress-bar]` fill and a
 * `[data-progress-label]` text node (see VerificationBox, ProgressCard, ResourceColumn…).
 */
export function paintProgress(container: Element | null, pct: number, label: string): void {
  if (!container) return;
  const bar = container.querySelector<HTMLElement>('[data-progress-bar]');
  const text = container.querySelector<HTMLElement>('[data-progress-label]');
  if (bar) bar.style.width = `${pct}%`;
  if (text) text.textContent = label;
}

/** Share of `done` out of `total` as a 0–100 percentage (0 when there is nothing to do). */
export const percent = (done: number, total: number) => (total > 0 ? (done / total) * 100 : 0);
