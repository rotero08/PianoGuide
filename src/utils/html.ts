// src/utils/html.ts
//
// For the few places that build markup as a string and hand it to `set:html` (or a Response)
// instead of letting Astro escape it.

/** Makes text safe to put inside an element or a double-quoted attribute. */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
