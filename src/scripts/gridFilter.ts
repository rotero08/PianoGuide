// src/scripts/gridFilter.ts
// Live text + category filtering for <Grid searchable>.

document.querySelectorAll<HTMLElement>('.grid-container[data-searchable]').forEach((grid) => {
  const search = grid.querySelector<HTMLInputElement>('.input-filter');
  const select = grid.querySelector<HTMLSelectElement>('.select-filter');
  const status = grid.querySelector<HTMLElement>('.grid-status');
  const cards = [...grid.querySelectorAll<HTMLElement>('.resource-card, .unified-card')];

  function filter(): void {
    const query = search?.value.toLowerCase().trim() ?? '';
    const category = select?.value ?? 'all';
    let shown = 0;
    for (const card of cards) {
      const matches =
        (card.textContent ?? '').toLowerCase().includes(query) &&
        (category === 'all' || card.dataset.category === category);
      // Inline `!important` because the card's own `display` rule is `!important` too.
      if (matches) card.style.removeProperty('display');
      else card.style.setProperty('display', 'none', 'important');
      if (matches) shown++;
    }
    if (!status) return;
    // Said aloud by screen readers; without it an empty grid looks like a broken page.
    if (!query && category === 'all') status.textContent = '';
    else if (shown === 0) status.textContent = 'No matches. Try another word or category.';
    else status.textContent = `${shown} of ${cards.length} shown`;
  }

  search?.addEventListener('input', filter);
  select?.addEventListener('change', filter);
  // A browser restores what was typed when the reader comes back to the page.
  addEventListener('pageshow', filter);
});

export {}; // a module, so its names stay its own
