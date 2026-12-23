// src/scripts/menu.ts
// Two gaps in Starlight's mobile menu: its button keeps telling screen readers it is collapsed
// (Starlight sets `aria-expanded` on the element around it), and Tab walks on into the page
// hidden behind the open menu.

const host = document.querySelector('starlight-menu-button');
if (host) {
  const button = host.querySelector('button');
  const page = document.querySelector<HTMLElement>('.main-frame');
  const narrow = matchMedia('(width < 50rem)');
  const sync = () => {
    const open = host.getAttribute('aria-expanded') === 'true';
    button?.setAttribute('aria-expanded', String(open));
    if (page) page.inert = open && narrow.matches;
  };
  new MutationObserver(sync).observe(host, { attributes: true, attributeFilter: ['aria-expanded'] });
  narrow.addEventListener('change', sync);
  sync();
}

export {}; // a module, so its names stay its own
