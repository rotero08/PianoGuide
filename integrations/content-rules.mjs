// integrations/content-rules.mjs
//
// What a content page may put into a link or a text prop. The build's content guard enforces
// these rules (integrations/content-guard.mjs) and the Keystatic forms apply them while an editor
// types (keystatic.config.ts, src/keystatic/components.ts). The forms run in the browser, so this
// file must not use Node APIs.

/** Is this prop an address? Such props become `href` / `src`: give a new one a name ending like these. */
export const isUrlProp = (name) => /(?:link|url|href|src)$/i.test(name);

/** Props whose value goes into a `style` attribute. */
const CSS_PROPS = new Set(['textColor', 'gap', 'minWidth']);

/** The start of an HTML tag or comment (`<a`, `</p`, `<!--`). A lone `<`, as in "< 60 BPM", is text. */
export const hasHtml = (text) => /<[a-z!/?]/i.test(text);

/**
 * A site path, a web address or a mail address. The address is resolved the way a browser
 * resolves it, so capital letters or a tab inside `javascript:` do not get it through.
 */
export function isSafeUrl(url) {
  try {
    return ['http:', 'https:', 'mailto:'].includes(new URL(url, 'https://site.invalid/').protocol);
  } catch {
    return false;
  }
}

/** Why a string may not be the value of a component prop, or undefined when it may. */
export function propProblem(prop, value) {
  if (isUrlProp(prop)) return isSafeUrl(value) ? undefined : 'must be a site path or an http, https or mailto address';
  if (hasHtml(value)) return 'must not contain HTML';
  if (CSS_PROPS.has(prop) && /[;{}]|url\s*\(/i.test(value)) return 'must be a single CSS value';
  // `<ResourceColumn subtitle>` turns [text](url) into a link, so those addresses count too.
  if (prop === 'subtitle') {
    for (const [, url] of value.matchAll(/\]\(([^)]*)\)/g)) {
      if (/["'<>`\\\s]/.test(url) || !isSafeUrl(url)) return `has a link that is not allowed: ${url}`;
    }
  }
}

const noHtml = String.raw`<[a-z!/?]`;

/**
 * Keystatic's `validation.pattern` for the text field of a prop. It only accepts what
 * `propProblem` accepts, and is stricter about addresses: without `https://` a web address would
 * be a broken link. Every pattern accepts the empty string, because Keystatic applies patterns
 * to optional fields too.
 */
export function fieldPattern(prop) {
  if (isUrlProp(prop)) {
    return { regex: /^(?:(?:https?:\/\/[^\s/?#]|mailto:|\/|#)\S*)?$/i, message: 'Use a site path such as /curriculum/level-1/ or a full address starting with https://' };
  }
  if (prop === 'subtitle') {
    // No HTML, and every `](` is followed by an address and a closing bracket.
    const badLink = String.raw`\]\((?!(?:https?://|mailto:|/|#)[^\s)"'<>\x60\\]*\))`;
    return { regex: new RegExp(`^(?![\\s\\S]*(?:${noHtml}|${badLink}))`, 'i'), message: 'HTML is not allowed, and links must be written [text](/a/path/) or [text](https://…)' };
  }
  if (CSS_PROPS.has(prop)) {
    return { regex: new RegExp(`^(?![\\s\\S]*(?:${noHtml}|[;{}]|url\\s*\\())`, 'i'), message: 'One CSS value, without ";"' };
  }
  if (prop === 'id') {
    // Readers' progress is filed under ids, listed with spaces between them: the build refuses one inside.
    return { regex: new RegExp(`^(?![\\s\\S]*${noHtml})\\S*$`, 'i'), message: 'No spaces or HTML: join words with hyphens' };
  }
  return { regex: new RegExp(`^(?![\\s\\S]*${noHtml})`, 'i'), message: 'HTML is not allowed here' };
}
