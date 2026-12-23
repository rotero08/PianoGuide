// src/utils/links.ts
//
// What the components do with the URLs authors give them (`link`, `sheetUrl`, `audioUrl`, …).
// Astro escapes an `href` but does not judge it, so a `javascript:` URL would run on click, with
// access to the admin's sign-in cookie. Every component link goes through here.

/** Only used to parse site-relative URLs; never emitted. */
const BASE = 'https://site.invalid';

/** The URL as written if it is a web address, a mail address, a path or a fragment; otherwise undefined. */
export function safeUrl(url: string | undefined): string | undefined {
  const value = url?.trim();
  if (!value) return undefined;
  try {
    // The URL parser drops control characters and reads `\` as `/` exactly as browsers do.
    return ['http:', 'https:', 'mailto:'].includes(new URL(value, BASE).protocol) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a URL that passed `safeUrl` leads away from this site. */
export const isExternal = (url: string) => new URL(url, BASE).origin !== BASE;

/** Sites open in a new tab, so that the guide stays where the reader left it; pages of the guide open in this one. */
export const linkTarget = (url: string) => (isExternal(url) ? ({ target: '_blank', rel: 'noopener' } as const) : {});

/** Keeps `↗` a text arrow: without this some fonts draw it as a coloured emoji. */
export const textArrows = (label: string) => label.replace(/↗(?!\uFE0E)/g, '↗\uFE0E');

/** A button label without its arrow, for the accessible name. */
export const plainLabel = (label: string) => label.replace(/[↗→\uFE0E]/g, '').trim();
