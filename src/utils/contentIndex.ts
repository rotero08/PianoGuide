// src/utils/contentIndex.ts
import { getCollection } from 'astro:content';
import { CODE_SPAN, withoutCode, withoutFences } from './mdx';

export interface Backlink {
  /** URL of the citing page, including the `#cite-…` anchor of that occurrence. */
  url: string;
  /** The anchor id the client assigns to that occurrence (`cite-<slug>-<n>`). */
  label: string;
}

export interface TrackPage {
  /** The page whose `<VerificationBox>` holds the track's checklist. */
  url: string;
  title: string;
  /** Part of the optional harmony branch, so not part of the overall figure. */
  optional: boolean;
}

export interface ContentIndex {
  /** Authored reference number (`#ref-8`) → stable slug (`ericsson`). */
  numToSlug: Record<string, string>;
  /** Slug → 1-based position in the bibliography, used as the visible `[n]` label. */
  slugToNumber: Record<string, number>;
  /** Slug → every place in the docs that cites it, in page order. */
  backlinks: Record<string, Backlink[]>;
  /** Progress track id → ids of every `<Task>` that belongs to it, across all pages. */
  tasks: Record<string, string[]>;
  /** Progress track id → the page where it is ticked off. */
  trackPages: Record<string, TrackPage>;
  /** Page URL → its title. */
  pageTitles: Record<string, string>;
}

const LIBRARY_ID = 'reference/library';
/** The `* #ref-12 ` that opens a bibliography entry. Keystatic saves the `#` escaped (`\#ref-12`). */
const REF_MARKER = /^\s*[*-]\s*\\?#ref-(\d+)\s*/;
/**
 * A code span, or else an opening tag of one of the components that carry ids (quoted values may
 * contain `>`). Whichever starts first is consumed, so a tag shown as code is not a tag.
 */
const TAG = new RegExp(`${CODE_SPAN}|<(Task|Resource|VerificationBox)\\b((?:"[^"]*"|'[^']*'|\\{[^}]*\\}|[^>"'{])*)>`, 'g');
const ATTRIBUTE = /([A-Za-z][\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}))?/g;

function attributesOf(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  // A bare attribute (`isBenchmark`) means true, as in JSX.
  for (const [, name, double, single, braced] of source.matchAll(ATTRIBUTE)) found[name] = double ?? single ?? braced?.trim() ?? 'true';
  return found;
}

/** Derives a short, stable slug from a bibliography line (the first word of its bold author block). */
function extractSlug(line: string): string {
  const firstWord = (text: string) => text.replace(/^[^a-zA-Z0-9]+/, '').match(/[a-zA-Z0-9_-]+/)?.[0].toLowerCase();
  const text = line.replace(REF_MARKER, '').trim();
  const author = text.match(/^\*\*([^*]+)\*\*/)?.[1];
  return (author && firstWord(author)) ?? firstWord(text) ?? 'ref';
}

const pageUrl = (id: string) => {
  const slug = id.replace(/(^|\/)index$/, '');
  return slug ? `/${slug}/` : '/';
};

async function buildIndex(): Promise<ContentIndex> {
  // Sorted so backlink letters (a, b, c…) are stable from one build to the next.
  const docs = (await getCollection('docs')).sort((a, b) => a.id.localeCompare(b.id));
  const index: ContentIndex = { numToSlug: {}, slugToNumber: {}, backlinks: {}, tasks: {}, trackPages: {}, pageTitles: {} };
  const problems: string[] = [];
  /** Task / resource id → the page it is on: saved progress is filed under these. */
  const owners = new Map<string, string>();

  function claim(id: string | undefined, tag: string, page: string): id is string {
    if (!id) problems.push(`${page}: a <${tag}> has no id`);
    else if (/\s/.test(id)) problems.push(`${page}: id "${id}" contains a space`);
    else if (owners.has(id)) problems.push(`${page}: id "${id}" is already used on ${owners.get(id)}`);
    else {
      owners.set(id, page);
      return true;
    }
    return false;
  }

  // 1. The bibliography on the library page defines the number → slug mapping.
  const library = docs.find((doc) => doc.id === LIBRARY_ID);
  const bibliography = library?.body?.match(/<Bibliography>([\s\S]*?)<\/Bibliography>/)?.[1] ?? '';
  let position = 0;
  for (const line of bibliography.split('\n')) {
    const num = line.match(REF_MARKER)?.[1];
    if (!num) continue;
    // Two sources by the same author would collide: the later one becomes `<author>-2`, and so on.
    const base = extractSlug(line);
    let slug = base;
    for (let n = 2; slug in index.slugToNumber; n++) slug = `${base}-${n}`;
    index.numToSlug[num] = slug;
    index.slugToNumber[slug] = ++position;
  }

  for (const doc of docs) {
    const body = doc.body ?? '';
    index.pageTitles[pageUrl(doc.id)] = doc.data.title;

    // 2. Every other page contributes backlinks for the references it cites.
    if (doc.id !== LIBRARY_ID) {
      const counts: Record<string, number> = {};
      for (const [, ref] of withoutCode(body).matchAll(/#ref-([a-zA-Z0-9_-]+)/g)) {
        const slug = index.numToSlug[ref] ?? ref.toLowerCase();
        counts[slug] = (counts[slug] ?? 0) + 1;
        const label = `cite-${slug}-${counts[slug]}`;
        (index.backlinks[slug] ??= []).push({ url: `${pageUrl(doc.id)}#${label}`, label });
      }
    }

    // 3. Every <Task id trackId> registers itself with its progress track, every
    //    <VerificationBox trackId> says where that track lives, and ids are checked.
    for (const [, , tag, source] of withoutFences(body).matchAll(TAG)) {
      if (!tag) continue;
      const { id, trackId, variant, isBenchmark } = attributesOf(source);
      if (tag === 'VerificationBox') {
        if (trackId) index.trackPages[trackId] ??= { url: pageUrl(doc.id), title: doc.data.title, optional: doc.id.startsWith('harmony/') };
      } else if (tag === 'Task') {
        if (!trackId) problems.push(`${doc.id}: <Task id="${id}"> has no trackId`);
        else if (claim(id, tag, doc.id)) (index.tasks[trackId] ??= []).push(id);
      } else if (id) {
        claim(id, tag, doc.id);
      } else if (variant === 'drawer' || isBenchmark === 'true') {
        // The editor saves this, and nothing can be filed under a missing id: the card just has no tick.
        console.warn(`${doc.id}: a <Resource> has no id, so readers cannot tick or pin it.`);
      }
    }
  }

  for (const trackId of Object.keys(index.tasks)) {
    if (!index.trackPages[trackId]) console.warn(`Track "${trackId}" has tasks but no <VerificationBox>.`);
  }

  if (problems.length) {
    const message = `Fix these before publishing (readers' saved progress is filed under the ids):\n- ${problems.join('\n- ')}`;
    // The build fails, so the published site stays as it was; the dev server only warns.
    if (!import.meta.env.DEV) throw new Error(message);
    console.warn(message);
  }

  return index;
}

let cached: Promise<ContentIndex> | undefined;

/**
 * Cross-page facts gathered from the raw docs source: citation numbering/backlinks, page titles,
 * and the task list and page of each progress track. Scanned once per build; re-scanned per call in
 * dev so edits show up without a restart.
 */
export function getContentIndex(): Promise<ContentIndex> {
  if (import.meta.env.DEV) return buildIndex();
  return (cached ??= buildIndex());
}
