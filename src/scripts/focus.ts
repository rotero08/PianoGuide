// src/scripts/focus.ts
// Moving an element in the page takes keyboard focus away from it, and from everything inside it.

/** The outermost folded <details> that hides `el`, if any. */
function hiddenBy(el: Element): HTMLDetailsElement | null {
  let hider: HTMLDetailsElement | null = null;
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && !node.open && !node.querySelector(':scope > summary')?.contains(el)) hider = node;
  }
  return hider;
}

/** Runs `repaint`, then puts focus back where the reader had it. */
export function keepFocus(repaint: () => void): void {
  const focused = document.activeElement;
  const byKeyboard = focused?.matches(':focus-visible');
  repaint();
  if (!(focused instanceof HTMLElement) || focused === document.body || !focused.isConnected) return;
  // Moved into a folded drawer: the drawer's heading is the nearest thing still on screen.
  const target = hiddenBy(focused)?.querySelector<HTMLElement>(':scope > summary') ?? focused;
  target.focus({ preventScroll: true });
  // A keyboard user has to see where they are now.
  if (byKeyboard) target.scrollIntoView({ block: 'nearest' });
}
