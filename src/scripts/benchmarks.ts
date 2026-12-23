// src/scripts/benchmarks.ts
// <BenchmarkSelector>: the reader picks one primary era piece (and may pin more); the active
// cards stay in the main list and the rest move into the "alternatives" drawer.
import { keepFocus } from './focus';
import { benchKeys, onExternalChange, readFlags, readString, setFlag, writeString } from './store';

/** Re-fills `list` with `cards`, moving nothing when they are already there in that order. */
function arrange(list: HTMLElement, cards: HTMLElement[]): void {
  const current = list.querySelectorAll(':scope > .uv-bench-item');
  if (current.length !== cards.length || cards.some((card, i) => card !== current[i])) list.append(...cards);
}

function setup(root: HTMLElement): void {
  const mainList = root.querySelector<HTMLElement>('.bench-main-active-list')!;
  const altList = root.querySelector<HTMLElement>('.alt-benchmarks-list')!;
  const drawer = root.querySelector<HTMLElement>('.alternatives-drawer')!;
  const callout = root.querySelector<HTMLElement>('.bench-select-callout')!;
  // Captured once, in authored order, so cards never reshuffle as they move between lists.
  const cards = [...root.querySelectorAll<HTMLElement>('.uv-bench-item')];
  const keys = benchKeys(root.dataset.level!);

  // Nothing is kept in memory: every paint and every change starts from what is saved, so two
  // tabs on the same level cannot overwrite each other's choices.
  function render(): void {
    const primary = readString(keys.primary);
    const pinned = readFlags(keys.pinned);
    const completed = readFlags(keys.completed);
    const isActive = (card: HTMLElement) => card.dataset.benchId === primary || !!pinned[card.dataset.benchId!];

    // Until something is chosen, every card stays in the main list with its "Select" button.
    const choosing = !cards.some(isActive);
    callout.hidden = !choosing;
    arrange(mainList, cards.filter((card) => choosing || isActive(card)));
    arrange(altList, cards.filter((card) => !choosing && !isActive(card)));

    for (const card of cards) {
      const id = card.dataset.benchId!;
      const active = isActive(card);
      card.classList.toggle('selected', active);
      card.classList.toggle('dashed', !active);
      card.classList.toggle('completed', !!completed[id]);
      const box = card.querySelector<HTMLInputElement>('.bench-done-checkbox');
      if (box) box.checked = !!completed[id];
      const pin = card.querySelector<HTMLButtonElement>('.pin-btn');
      if (pin) {
        pin.classList.toggle('active', active);
        pin.setAttribute('aria-pressed', String(active));
        pin.title = active ? 'Unpin from the benchmark list' : 'Pin to the benchmark list';
      }
      const select = card.querySelector<HTMLElement>('.select-bench-btn');
      if (select) select.hidden = !choosing;
    }
    drawer.hidden = altList.childElementCount === 0;
  }

  root.addEventListener('click', (event) => {
    const target = event.target as Element;
    const card = target.closest<HTMLElement>('.uv-bench-item');
    const id = card?.dataset.benchId;
    if (!card || !id) return;

    if (target.closest('.select-bench-btn')) {
      writeString(keys.primary, id);
      render();
      // The button goes with the prompt: hand focus to the card's pin, and keep the card in view.
      card.querySelector<HTMLElement>('.pin-btn')?.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' });
    } else if (target.closest('.pin-btn')) {
      // Unpinning the primary piece deselects it; otherwise the pin simply toggles.
      const isPrimary = id === readString(keys.primary);
      if (isPrimary) writeString(keys.primary, null);
      setFlag(keys.pinned, id, !isPrimary && !readFlags(keys.pinned)[id]);
      keepFocus(render);
    }
  });

  root.addEventListener('change', ({ target }) => {
    if (!(target instanceof HTMLInputElement) || !target.classList.contains('bench-done-checkbox')) return;
    setFlag(keys.completed, target.dataset.checkId!, target.checked);
    render();
  });

  render();
  onExternalChange(() => keepFocus(render));
}

document.querySelectorAll<HTMLElement>('.benchmark-selector-wrapper').forEach(setup);
