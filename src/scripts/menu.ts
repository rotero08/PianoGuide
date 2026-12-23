// src/scripts/menu.ts
// Starlight's mobile menu is a popover, so the browser itself opens and closes it. Safari before 17,
// Chrome before 114 and Firefox before 125 have no popovers: this works the button there, and the
// `@supports` block in styles/custom.css shows and hides the menu. Elsewhere it does nothing. Both ask
// the same question, so a browser with only half of the feature cannot get the styles without the script.

const button = document.querySelector<HTMLButtonElement>('.sl-menu-button');

if (button && !CSS.supports('selector(:popover-open)')) {
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  const setOpen = (open: boolean) => {
    button.setAttribute('aria-expanded', String(open));
    document.body.toggleAttribute('data-menu-open', open);
    // Keeps Tab out of the page hidden behind the open menu, where `inert` exists.
    document.querySelectorAll('.main-frame, .sl-skip-link').forEach((el) => el.toggleAttribute('inert', open));
  };

  // The button is this script's alone, even where an unfinished popover implementation would act on it.
  button.removeAttribute('popovertarget');
  setOpen(false);
  button.addEventListener('click', () => setOpen(!isOpen()));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    button.focus();
  });
  // A wider window always shows the sidebar; a menu left open would keep the page out of reach.
  matchMedia('(min-width: 50em)').addEventListener('change', () => setOpen(false));
}

export {}; // a module, so its names stay its own
