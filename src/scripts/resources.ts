// src/scripts/resources.ts
// Behaviour for <Resource> drawers and stand-alone benchmark cards: marking items done, and
// pinning alternatives in and out of their <ResourceColumn>. One delegated listener serves
// every instance on the page; state lives in localStorage (see store.ts).
import { keepFocus } from './focus';
import { DONE, PINNED, onExternalChange, paintProgress, percent, readFlags, setFlag, type Flags } from './store';

const ROW = '.resource-row-container';
const ALTERNATIVE = `${ROW}[data-is-alternative="true"]`;
/** Benchmark cards inside a <BenchmarkSelector> are owned by benchmarks.ts, not this module. */
const LONE_BENCH = '.uv-bench-item:not(.benchmark-selector-wrapper .uv-bench-item)';

const all = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document) =>
  [...root.querySelectorAll<T>(selector)];

/** An alternative counts as pinned if the reader said so, or by default when it was authored in the main list. */
function isPinned(row: HTMLElement, pinned: Flags): boolean {
  const id = row.dataset.resId;
  return id !== undefined && Object.hasOwn(pinned, id) ? !!pinned[id] : row.dataset.home === 'main';
}

function paintDone(done: Flags): void {
  for (const row of all(ROW)) {
    const isDone = !!done[row.dataset.resId!];
    row.classList.toggle('done', isDone);
    const check = row.querySelector('.res-done-checkbox');
    check?.classList.toggle('checked', isDone);
    check?.setAttribute('aria-pressed', String(isDone));
    row.querySelector('.res-mark-btn')?.classList.toggle('completed', isDone);
    const label = row.querySelector('.res-mark-label');
    if (label) label.textContent = isDone ? 'Done ✓' : 'Mark as done';
  }
  for (const card of all(LONE_BENCH)) {
    const isDone = !!done[card.dataset.benchId!];
    card.classList.toggle('completed', isDone);
    const box = card.querySelector<HTMLInputElement>('.bench-done-checkbox');
    if (box) box.checked = isDone;
  }
}

/** Puts `row` into a column's list, among the rows already there, where the author had it. */
function insertInOrder(list: HTMLElement, row: HTMLElement, altBox: HTMLElement): void {
  const next = all(`:scope > ${ROW}`, list).find((other) => Number(other.dataset.order) > Number(row.dataset.order));
  list.insertBefore(row, next ?? (altBox.parentElement === list ? altBox : null));
}

/** Moves each alternative to where its pin state says it belongs, then recounts the column. */
function layoutColumn(column: HTMLElement, pinned: Flags, done: Flags): void {
  const list = column.querySelector<HTMLElement>('.res-list-container');
  if (!list) return;
  const altBox = column.querySelector<HTMLElement>('.alternatives-wrapper');
  const altList = column.querySelector<HTMLElement>('.alternatives-list-container');

  // Remember where the author put each row, before anything moves.
  all(ROW, column).forEach((row, index) => {
    row.dataset.order ??= String(index);
    row.dataset.home ??= altList?.contains(row) ? 'alt' : 'main';
  });

  if (altBox && altList) {
    for (const row of all(ALTERNATIVE, column)) {
      if (!isPinned(row, pinned)) {
        if (row.parentElement !== altList) altList.append(row);
      } else if (row.parentElement !== list) {
        insertInOrder(list, row, altBox);
      }
    }

    // Recommended alternatives first, then alphabetical by id.
    const rows = all(ROW, altList);
    const sorted = [...rows].sort((a, b) =>
      Number(b.dataset.isRecommended === 'true') - Number(a.dataset.isRecommended === 'true') ||
      (a.dataset.resId ?? '').localeCompare(b.dataset.resId ?? ''));
    if (sorted.some((row, i) => row !== rows[i])) altList.append(...sorted);

    // Gone once every row authored inside it has been pinned out and nothing has been unpinned into it.
    altBox.hidden = sorted.length === 0 && all(ROW, column).some((row) => row.dataset.home === 'alt');

    // A row without an id cannot be ticked, so it is not counted.
    const tickable = sorted.filter((row) => row.dataset.resId);
    const altDone = tickable.filter((row) => done[row.dataset.resId!]).length;
    paintProgress(altBox.querySelector('.alt-progress-wrapper'), percent(altDone, tickable.length), `${altDone}/${tickable.length} done`);
  }

  const mainRows = all(ROW, list).filter((row) => !altList?.contains(row) && row.dataset.resId);
  const mainDone = mainRows.filter((row) => done[row.dataset.resId!]).length;
  paintProgress(column.querySelector('.column-track-progress'), percent(mainDone, mainRows.length), `${mainDone}/${mainRows.length} done`);
}

function paintPins(pinned: Flags): void {
  for (const pin of all<HTMLButtonElement>(`${ROW} .pin-btn`)) {
    const row = pin.closest<HTMLElement>(ROW)!;
    // A pin moves a row between a column and its alternatives box; without both it has nowhere to go.
    pin.hidden = !row.closest('.res-column-wrapper')?.querySelector('.alternatives-wrapper');
    const rowPinned = isPinned(row, pinned);
    pin.classList.toggle('active', rowPinned);
    pin.setAttribute('aria-pressed', String(rowPinned));
    pin.title = rowPinned ? 'Unpin from the main list' : 'Pin to the main list';
  }
}

function paintAll(): void {
  const done = readFlags(DONE);
  const pinned = readFlags(PINNED);
  paintDone(done);
  all('.res-column-wrapper').forEach((column) => layoutColumn(column, pinned, done));
  paintPins(pinned);
}

document.addEventListener('click', (event) => {
  const target = event.target as Element;

  const doneBtn = target.closest<HTMLElement>(`${ROW} .res-done-checkbox, ${ROW} .res-mark-btn`);
  if (doneBtn) {
    const id = doneBtn.dataset.checkId;
    if (!id) return;
    setFlag(DONE, id, !readFlags(DONE)[id]);
    return paintAll();
  }

  const pinBtn = target.closest<HTMLElement>(`${ROW} .pin-btn`);
  if (pinBtn) {
    const id = pinBtn.dataset.pinId;
    if (!id) return;
    setFlag(PINNED, id, !isPinned(pinBtn.closest<HTMLElement>(ROW)!, readFlags(PINNED)));
    keepFocus(paintAll);
  }
});

document.addEventListener('change', ({ target }) => {
  if (!(target instanceof HTMLInputElement) || !target.matches(`${LONE_BENCH} .bench-done-checkbox`)) return;
  setFlag(DONE, target.dataset.checkId!, target.checked);
  paintAll();
});

paintAll();
onExternalChange(() => keepFocus(paintAll));
