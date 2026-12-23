// src/scripts/resume.ts
// "Continue where you left off": a page with a checklist is remembered when it is opened, and the
// dashboard (<CurriculumProgress>) and the home page offer the way back to it, naming the first
// task not yet ticked.
import { LAST_PAGE, TASKS, isRecord, onExternalChange, readFlags, readString, writeString } from './store';

interface Destination {
  path: string;
  title: string;
}

interface LastPage extends Destination {
  tasks: { id: string; label: string }[];
  next?: Destination;
}

/** A path of this site. Storage is only text, so it is checked before it becomes an address. */
const isDestination = (value: unknown): value is Destination =>
  isRecord(value) && typeof value.title === 'string' && typeof value.path === 'string' && /^\/(?![/\\])/.test(value.path);

function lastPage(): LastPage | undefined {
  try {
    const saved: unknown = JSON.parse(readString(LAST_PAGE) ?? 'null');
    if (!isDestination(saved)) return;
    const { tasks, next } = saved as LastPage;
    return {
      path: saved.path,
      title: saved.title,
      tasks: Array.isArray(tasks) ? tasks.filter((task) => typeof task?.id === 'string' && typeof task.label === 'string') : [],
      next: isDestination(next) ? next : undefined,
    };
  } catch {
    return;
  }
}

const shorten = (text: string) => (text.length > 80 ? `${text.slice(0, 77).trimEnd()}…` : text);

/** Saves this page if it has a checklist. */
function remember(): void {
  const tasks = [...document.querySelectorAll('.task-row-container')].map((row) => {
    const body = row.querySelector('.task-body-content');
    // Tasks open with a bold name ("Triad shapes:"); failing that, the text itself.
    const name = (body?.querySelector('strong') ?? body)?.textContent ?? '';
    return {
      id: row.querySelector<HTMLInputElement>('.task-checkbox-input')?.id ?? '',
      label: shorten(name.replace(/\s+/g, ' ').trim().replace(/[:.]$/, '')),
    };
  });
  if (!tasks.length) return;

  const after = document.querySelector<HTMLAnchorElement>('.pagination-links a[rel="next"]');
  const page: LastPage = {
    path: location.pathname,
    title: document.querySelector('h1')?.textContent?.trim() || document.title,
    tasks,
    next: after ? { path: after.getAttribute('href') ?? '', title: after.querySelector('.link-title')?.textContent?.trim() ?? '' } : undefined,
  };
  writeString(LAST_PAGE, JSON.stringify(page));
}

/** Where to go now, and why. */
function advice(page: LastPage): { to: Destination; note: string } {
  const done = readFlags(TASKS);
  const todo = page.tasks.find((task) => !done[task.id]);
  if (todo) return { to: page, note: `Next unticked: ${todo.label}` };
  return { to: page.next ?? page, note: `Every task on ${page.title} is ticked.` };
}

/** The home page has no component to hold the link: it goes first among the hero's buttons. */
function heroButton(): HTMLElement | null {
  const actions = document.querySelector('.hero .actions');
  const model = actions?.querySelector('a.sl-link-button');
  if (!actions || !model || document.querySelector('[data-continue]')) return null;
  // A copy of one of them keeps Starlight's styling; the others step back.
  const button = model.cloneNode(false) as HTMLElement;
  button.classList.remove('secondary', 'minimal');
  button.classList.add('primary', 'continue-hero');
  for (const other of actions.querySelectorAll('a.sl-link-button.primary')) other.classList.replace('primary', 'secondary');
  actions.prepend(button);
  const note = document.createElement('p');
  note.className = 'continue-hero-note';
  actions.after(note);
  return button;
}

let hero: HTMLElement | null = null;

function render(): void {
  const page = lastPage();
  const { to, note } = page ? advice(page) : { to: undefined, note: '' };

  for (const box of document.querySelectorAll<HTMLElement>('[data-continue]')) {
    box.hidden = !to;
    const link = box.querySelector<HTMLAnchorElement>('.continue-button');
    const next = box.querySelector('.continue-next');
    if (to && link && next) {
      link.href = to.path;
      link.textContent = `Continue: ${to.title}\u00a0→`; // the arrow never wraps alone
      next.textContent = note;
    }
  }

  if (to) hero ??= heroButton();
  if (hero) {
    hero.hidden = !to;
    if (to) {
      hero.setAttribute('href', to.path);
      hero.textContent = `Continue: ${to.title}`;
    }
    const heroNote = document.querySelector('.continue-hero-note');
    if (heroNote) heroNote.textContent = note;
  }
}

remember();
render();
onExternalChange(render);
