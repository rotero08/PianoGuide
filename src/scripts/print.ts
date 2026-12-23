// src/scripts/print.ts
// Browsers print what is on screen: the dark theme would put pale text on white paper, and folded
// drawers would print as bare headings. Both change for the print and are put back afterwards
// (see the print rules in custom.css).

let restore: (() => void) | undefined;

addEventListener('beforeprint', () => {
  if (restore) return;
  const root = document.documentElement;
  const theme = root.dataset.theme;
  const folded = [...document.querySelectorAll<HTMLDetailsElement>('main details:not([open])')];
  root.dataset.theme = 'light';
  for (const details of folded) details.open = true;
  restore = () => {
    if (theme) root.dataset.theme = theme;
    else delete root.dataset.theme;
    for (const details of folded) details.open = false;
    restore = undefined;
  };
});
addEventListener('afterprint', () => restore?.());

export {}; // a module, so its names stay its own
