// src/scripts/guide.ts
// <BenchmarkGuide> is open on a first visit. It is the same explanation on every level, so once a
// reader folds it, it stays folded until they open it again.
import { readString, writeString } from './store';

/** A preference rather than progress: not part of a backup. */
const COLLAPSED = 'cp-guide-collapsed';

const guides = [...document.querySelectorAll<HTMLDetailsElement>('.benchmark-dashed-callout')];
if (readString(COLLAPSED) === '1') for (const guide of guides) guide.open = false;

for (const guide of guides) {
  // The click comes before the <details> flips, so `open` is still the old state.
  guide.querySelector('summary')?.addEventListener('click', () => writeString(COLLAPSED, guide.open ? '1' : null));
}
