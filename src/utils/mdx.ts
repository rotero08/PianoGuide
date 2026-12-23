// src/utils/mdx.ts
//
// For the two places that read the MDX source of pages (contentIndex.ts and routeData.ts).

const FENCED_CODE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;
/** An inline code span, as regex source so that other patterns can step over one. */
export const CODE_SPAN = '(`+)[^\\n]*?\\1';

/** The page source without its fenced code blocks: what they show is not markup. */
export const withoutFences = (source: string) => source.replace(FENCED_CODE, '');

/** Applies `change` to everything outside the fenced code blocks, which stay as they are. */
export function outsideFences(source: string, change: (text: string) => string) {
  let result = '';
  let end = 0;
  for (const fence of source.matchAll(FENCED_CODE)) {
    result += change(source.slice(end, fence.index)) + fence[0];
    end = fence.index + fence[0].length;
  }
  return result + change(source.slice(end));
}

/** The same, with inline code spans blanked too. */
export const withoutCode = (source: string) => withoutFences(source).replace(new RegExp(CODE_SPAN, 'g'), '`code`');
