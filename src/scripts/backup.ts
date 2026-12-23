// src/scripts/backup.ts
// Export, import and reset of saved progress (ui/ProgressBackup.astro). Progress lives only in
// this browser, so a file is the one way to keep a copy or move it.
import { DONE, LAST_PAGE, PINNED, TASKS, announceChange, isRecord, readFlags, readString, storedKeys, writeFlags, writeString, type Flags } from './store';

const APP = 'the-complete-pianist';
/** Keys holding a map of id → true / false. */
const MAP_KEY = new RegExp(`^(?:${TASKS}|${DONE}|${PINNED}|cp-(?:pinned|completed)-bench-[\\w-]+)$`);
/** Keys holding the id of the chosen benchmark piece. */
const CHOICE_KEY = /^cp-primary-bench-[\w-]+$/;
/** Pins and choices are the newer decision when merging; ticks are kept from both sides. */
const PIN_KEY = new RegExp(`^(?:${PINNED}|cp-pinned-bench-[\\w-]+)$`);

type Progress = Record<string, Flags | string>;

const isId = (value: string) => /^\S{1,100}$/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value);
const progressKeys = () => storedKeys().filter((key) => MAP_KEY.test(key) || CHOICE_KEY.test(key));

function collect(): Progress {
  return Object.fromEntries(progressKeys().map((key) => [key, MAP_KEY.test(key) ? readFlags(key) : readString(key)!]));
}

/** The progress in a backup file, keeping only what this guide would have written itself. */
function parse(text: string): { data: Progress; saved: string } {
  const file: unknown = JSON.parse(text);
  if (!isRecord(file) || file.app !== APP || file.version !== 1 || !isRecord(file.data)) throw new Error('not a backup');
  const data: Progress = {};
  for (const [key, value] of Object.entries(file.data)) {
    if (MAP_KEY.test(key) && isRecord(value)) {
      data[key] = Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => isId(entry[0]) && typeof entry[1] === 'boolean'));
    } else if (CHOICE_KEY.test(key) && typeof value === 'string' && isId(value)) {
      data[key] = value;
    }
  }
  if (!Object.keys(data).length) throw new Error('empty backup');
  return { data, saved: typeof file.exported === 'string' ? file.exported.slice(0, 10) : '' };
}

function apply(data: Progress, mode: 'merge' | 'replace'): void {
  if (mode === 'replace') {
    for (const key of progressKeys()) if (!(key in data)) writeString(key, null);
  }
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') writeString(key, value);
    else if (mode === 'replace') writeFlags(key, value);
    else {
      const merged: Flags = { ...readFlags(key) };
      for (const [id, flag] of Object.entries(value)) merged[id] = PIN_KEY.test(key) ? flag : flag || !!merged[id];
      writeFlags(key, merged);
    }
  }
}

function download(): void {
  const exported = new Date().toISOString();
  const blob = new Blob([JSON.stringify({ app: APP, version: 1, exported, data: collect() }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `piano-progress-${exported.slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** What a backup holds, in words: "3 ticked tasks and 1 chosen benchmark". */
function describe(data: Progress): string {
  const marks = (matches: (key: string) => boolean) =>
    Object.entries(data).reduce((sum, [key, value]) => sum + (matches(key) && typeof value !== 'string' ? Object.values(value).filter(Boolean).length : 0), 0);
  const counts: [number, string][] = [
    [marks((key) => key === TASKS), 'ticked task'],
    [marks((key) => key === DONE), 'finished resource'],
    [marks((key) => key.startsWith('cp-completed-bench-')), 'finished benchmark piece'],
    [marks((key) => PIN_KEY.test(key)), 'pin'],
    [Object.values(data).filter((value) => typeof value === 'string').length, 'chosen benchmark'],
  ];
  const parts = counts.filter(([n]) => n).map(([n, noun]) => `${n} ${noun}${n === 1 ? '' : 's'}`);
  return parts.length ? new Intl.ListFormat('en-GB').format(parts) : 'no ticks or pins';
}

for (const root of document.querySelectorAll<HTMLElement>('.progress-backup')) {
  const picker = root.querySelector<HTMLInputElement>('[data-backup-file]')!;
  const status = root.querySelector<HTMLElement>('[data-backup-status]')!;
  const panels = [...root.querySelectorAll<HTMLElement>('[data-backup-confirm]')];
  let incoming: Progress | undefined;
  let opener: HTMLElement | undefined;

  /** Shows one confirmation panel (or none), and moves focus with it. */
  function ask(name?: 'import' | 'reset'): void {
    for (const panel of panels) panel.hidden = panel.dataset.backupConfirm !== name;
    if (name) root.querySelector<HTMLElement>(`[data-backup-confirm="${name}"] [data-backup="cancel"]`)?.focus();
    else opener?.focus();
  }

  function finish(message: string): void {
    incoming = undefined;
    ask();
    status.textContent = message;
    announceChange();
  }

  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-backup]');
    if (!button) return;
    const action = button.dataset.backup;
    if (action === 'export') {
      download();
      status.textContent = 'Saved to your downloads.';
    } else if (action === 'choose') {
      opener = button;
      picker.click();
    } else if (action === 'reset') {
      opener = button;
      status.textContent = '';
      ask('reset');
    } else if (action === 'cancel') {
      incoming = undefined;
      ask();
    } else if (action === 'confirm-reset') {
      for (const key of [...progressKeys(), LAST_PAGE]) writeString(key, null);
      finish('Progress deleted.');
    } else if ((action === 'merge' || action === 'replace') && incoming) {
      apply(incoming, action);
      finish('Progress imported.');
    }
  });

  picker.addEventListener('change', async () => {
    const file = picker.files?.[0];
    picker.value = ''; // so that choosing the same file again counts as a change
    if (!file) return;
    status.textContent = '';
    try {
      if (file.size > 200_000) throw new Error('too large');
      const backup = parse(await file.text());
      incoming = backup.data;
      root.querySelector('[data-backup-summary]')!.textContent = `This backup${backup.saved ? ` from ${backup.saved}` : ''} holds ${describe(backup.data)}.`;
      ask('import');
    } catch {
      incoming = undefined;
      ask();
      status.textContent = 'That file is not a progress backup of this guide.';
    }
  });
}
