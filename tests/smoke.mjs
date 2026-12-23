// tests/smoke.mjs
//
// Browser smoke test for the interactive parts of the site: checklists and progress bars,
// resource drawers (done / pin), the benchmark picker, the "On this page" outline, citations and
// the bibliography, the searchable grid, the piano (also on a phone), saved progress across tabs,
// its export, import and reset, and every page at phone width. It drives the *built* site in a
// headless browser, so run `pnpm build` first, then `pnpm test`.
//
// The checks use the Level 1 page as their fixture (ids like `lvl1-siskind`, `check-lvl1-triads`,
// `lvl1-haydn`, and its 3 / 1 / 3 resource counts). If that page's content changes, update the
// expectations below to match.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';

const SITE = fileURLToPath(new URL('../dist/client/', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

if (!fs.existsSync(path.join(SITE, 'index.html'))) {
  console.error('No build found in dist/client. Run `pnpm build` first.');
  process.exit(1);
}

/** Serves the build like a static host would: directory indexes, and 404.html for unknown paths. */
const server = http.createServer((req, res) => {
  let file = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  const found = fs.existsSync(file);
  res.writeHead(found ? 200 : 404, { 'content-type': MIME[found ? path.extname(file) : '.html'] ?? 'application/octet-stream' });
  res.end(fs.readFileSync(found ? file : path.join(SITE, '404.html')));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await launchBrowser();
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Opens a page with clean (or seeded) saved progress and records any script errors. A `storage` of
 * null leaves what is saved alone, so that a second tab sees what the first one saved.
 */
async function open(route, storage = {}, viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(error.message));
  // Web fonts are irrelevant here and would make the test depend on the network.
  await page.setRequestInterception(true);
  page.on('request', (request) => (/fonts\.(googleapis|gstatic)\.com/.test(request.url()) ? request.abort() : request.continue()));
  await page.evaluateOnNewDocument((seed) => {
    if (!seed || sessionStorage.getItem('seeded')) return; // keep state across reloads within the tab
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value);
  }, storage);
  await page.goto(origin + route, { waitUntil: 'load' });
  await sleep(200);
  return page;
}

/** Clicks an element after centring it, so the sticky site header can never intercept the click. */
async function click(page, selector) {
  await page.bringToFront();
  await page.$eval(selector, (el) => el.scrollIntoView({ block: 'center' }));
  await sleep(30);
  await page.click(selector);
  await sleep(120);
}

const text = (page, selector) => page.$eval(selector, (el) => el.textContent.trim());
/** Gives another tab time to hear of a change. Polls on a timer: a hidden tab paints no frames. */
const settle = (page, condition, arg) => page.waitForFunction(condition, { polling: 50, timeout: 5000 }, arg).catch(() => {});
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), key);
const benchIds = (page, list) => page.$$eval(`${list} .uv-bench-item`, (cards) => cards.map((card) => card.dataset.benchId).join());

try {
  // ---------- Level 1: drawers, checklist, benchmarks ----------
  let page = await open('/curriculum/level-1/');
  const row = (id) => `[data-res-id="${id}"]`;
  const bench = (id) => `[data-bench-id="${id}"]`;

  check('columns count their resources', (await text(page, '#technique .ct-progress-text')) === '0/3 done' && (await text(page, '#reading .ct-progress-text')) === '0/1 done');
  // A grid resets the margins of its tiles; the ones a component insists on have to survive that.
  check('a column keeps its own spacing inside the grid', (await page.$eval('#technique .column-track-progress', (el) => getComputedStyle(el).marginTop)) !== '0px');

  await click(page, `${row('lvl1-siskind')} .res-done-checkbox`);
  const siskind = await page.$eval(row('lvl1-siskind'), (el) => ({ done: el.classList.contains('done'), open: el.open }));
  check('round button marks a drawer done without opening it', siskind.done && !siskind.open, siskind);

  await click(page, `${row('lvl1-leadsheets')} .res-title-label`);
  await click(page, `${row('lvl1-leadsheets')} .res-mark-btn`);
  check('"Mark as done" marks a drawer done', await page.$eval(row('lvl1-leadsheets'), (el) => el.classList.contains('done')));
  check('column progress follows', (await text(page, '#technique .ct-progress-text')) === '2/3 done', await text(page, '#technique .ct-progress-text'));
  check('done state is saved', (await stored(page, 'cp-checked-resources'))['lvl1-siskind'] === true);

  check('alternatives drawer counts its rows', (await text(page, '.alt-progress-text')) === '0/3 done', await text(page, '.alt-progress-text'));
  await click(page, '.alternatives-wrapper .alternatives-header');
  await click(page, `${row('lvl1-kravchuk')} .pin-btn`);
  const pinned = await page.$eval(row('lvl1-kravchuk'), (el) => ({
    inColumn: el.parentElement.classList.contains('res-list-container'),
    active: el.querySelector('.pin-btn').classList.contains('active'),
  }));
  check('pinning moves an alternative into the column', pinned.inColumn && pinned.active, pinned);
  check('both counters follow the move', (await text(page, '#reading .ct-progress-text')) === '0/2 done' && (await text(page, '.alt-progress-text')) === '0/2 done');

  await click(page, '#check-lvl1-triads');
  check('ticking a task updates the track percentage', (await text(page, '.vh-pct-label')) === '33%', await text(page, '.vh-pct-label'));
  check('a ticked task is struck through', (await page.$eval('.task-row-container:has(#check-lvl1-triads) .task-body-content', (el) => getComputedStyle(el).textDecorationLine)).includes('line-through'));
  check('tasks are saved under their own key only', (await stored(page, 'cp-completed-tasks'))['check-lvl1-triads'] === true && !('check-lvl1-triads' in (await stored(page, 'cp-checked-resources'))));

  await click(page, `${bench('lvl1-cole-p78')} .bench-done-checkbox`);

  const callout = () => page.$eval('.bench-select-callout', (el) => getComputedStyle(el).display !== 'none');
  check('benchmark picker starts with every piece and its prompt', (await benchIds(page, '.bench-main-active-list')).split(',').length === 5 && (await callout()));
  await click(page, `${bench('lvl1-haydn')} .select-bench-btn`);
  check('selecting a piece moves the others to the alternatives drawer', (await benchIds(page, '.bench-main-active-list')) === 'lvl1-haydn' && (await benchIds(page, '.alt-benchmarks-list')).split(',').length === 4 && !(await callout()));
  await click(page, '.benchmark-selector-wrapper .alternatives-header');
  await click(page, `${bench('lvl1-beyer')} .pin-btn`);
  check('pinning an alternative piece brings it back, in authored order', (await benchIds(page, '.bench-main-active-list')) === 'lvl1-haydn,lvl1-beyer', await benchIds(page, '.bench-main-active-list'));
  await click(page, `${bench('lvl1-haydn')} .bench-done-checkbox`);
  check('ticking a piece marks it completed', await page.$eval(bench('lvl1-haydn'), (el) => el.classList.contains('completed')));

  await page.reload({ waitUntil: 'load' });
  await sleep(300);
  const reloaded = await page.evaluate(() => {
    const q = (selector) => document.querySelector(selector);
    return {
      drawers: q('[data-res-id="lvl1-siskind"]').classList.contains('done') && q('[data-res-id="lvl1-leadsheets"]').classList.contains('done'),
      technique: q('#technique .ct-progress-text').textContent.trim(),
      pinnedInColumn: q('[data-res-id="lvl1-kravchuk"]').parentElement.classList.contains('res-list-container'),
      task: q('#check-lvl1-triads').checked,
      percent: q('.vh-pct-label').textContent.trim(),
      bar: q('.vh-bar-fg').style.width,
      standaloneBenchmark: q('[data-bench-id="lvl1-cole-p78"] .bench-done-checkbox').checked,
      pieceDone: q('[data-bench-id="lvl1-haydn"]').classList.contains('completed'),
    };
  });
  check('everything survives a reload', reloaded.drawers && reloaded.technique === '2/3 done' && reloaded.pinnedInColumn && reloaded.task && reloaded.percent === '33%' && reloaded.bar.startsWith('33') && reloaded.standaloneBenchmark && reloaded.pieceDone, reloaded);
  check('benchmark choice survives a reload', (await benchIds(page, '.bench-main-active-list')) === 'lvl1-haydn,lvl1-beyer');

  await click(page, `${bench('lvl1-beyer')} .pin-btn`);
  await click(page, `${bench('lvl1-haydn')} .pin-btn`);
  check('unpinning everything returns to the "choose" state', (await benchIds(page, '.bench-main-active-list')).split(',').length === 5 && (await callout()));
  check('Level 1 runs without script errors', page.errors.length === 0, page.errors.join(' | '));
  await page.close();

  // ---------- "On this page" ----------
  page = await open('/curriculum/level-1/');
  const marked = () => page.$eval('starlight-toc a[aria-current="true"]', (link) => link.textContent.trim());
  const outline = (await page.$$eval('starlight-toc a', (links) => links.map((link) => link.textContent.trim()))).join(' | ');
  check('outline lists the sections that components render, in order', outline === 'Overview | Technique Support | Sight-Reading | Level 1 Verification & Checkpoint | Checklist & Verification | Primary Gate & Graded Benchmarks', outline);
  check('every outline entry has its heading on the page', await page.$$eval('starlight-toc a', (links) => links.every((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))))));
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await sleep(400);
  check('the last entry is marked at the end of the page', (await marked()) === 'Primary Gate & Graded Benchmarks', await marked());
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(400);
  await page.evaluate(() => document.querySelectorAll('starlight-toc a')[1].click());
  await sleep(1300);
  check('a clicked entry is the marked one', (await marked()) === 'Technique Support', await marked());
  check('the outline runs without script errors', page.errors.length === 0, page.errors.join(' | '));
  await page.close();

  // ---------- Progress dashboard (tasks that live on other pages) ----------
  page = await open('/foundations/introduction/', { 'cp-completed-tasks': JSON.stringify({ 'check-lvl1-triads': true, 'check-lvl1-dyads': true, 'check-tech1-posture': true }) });
  const dashboard = await page.evaluate(() => {
    const card = (name) => [...document.querySelectorAll('.po-row')].find((el) => el.querySelector('.po-name').textContent.startsWith(name))?.querySelector('.po-pct').textContent.trim();
    const overall = document.querySelector('.po-overall-header');
    return { level1: card('Level 1'), technique1: card('Technique 1'), overall: overall.querySelector('.po-big-pct').textContent.trim(), total: overall.dataset.progressTasks.split(' ').length };
  });
  check('dashboard shows per-track and overall progress', dashboard.level1 === '67%' && dashboard.technique1 === '25%' && dashboard.overall === `${Math.round((3 / dashboard.total) * 100)}%`, dashboard);
  check('dashboard runs without script errors', page.errors.length === 0, page.errors.join(' | '));
  await page.close();

  // ---------- Citations and bibliography ----------
  page = await open('/foundations/methodology/');
  const citations = await page.$$eval('.sl-markdown-content a[href*="#ref-"]', (links) => links.map((a) => ({ id: a.id, href: a.getAttribute('href'), label: a.textContent })));
  check('citations get ids, slug links and [n] labels', citations.length > 0 && citations.every((c) => /^cite-[\w-]+-\d+$/.test(c.id) && /#ref-[a-z]/.test(c.href) && /^\[\d+\]$/.test(c.label)), citations.slice(0, 2));
  await page.close();

  page = await open('/reference/library/');
  const bibliography = await page.$$eval('.bibliography-container li', (items) => ({
    ids: items.map((li) => li.id),
    leftoverMarkers: items.filter((li) => /#ref-\d+/.test(li.textContent)).length,
    backlinks: items.flatMap((li) => [...li.querySelectorAll('.backlink-span a')].map((a) => a.getAttribute('href'))),
  }));
  check('bibliography entries have anchors and backlinks', bibliography.ids.length > 0 && bibliography.ids.every((id) => id.startsWith('ref-')) && bibliography.leftoverMarkers === 0 && bibliography.backlinks.length > 0, bibliography.ids.slice(0, 3));
  check('each citation points at a bibliography entry', citations.every((c) => bibliography.ids.includes(c.href.split('#')[1])));
  check('a backlink points back at that citation', bibliography.backlinks.includes(`/foundations/methodology/#${citations[0].id}`));

  const cards = '.grid-container[data-searchable] .resource-card';
  const visible = () => page.$$eval(cards, (els) => els.filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.dataset.category));
  const total = (await visible()).length;
  await page.type('.input-filter', 'no-such-resource');
  check('search box filters the grid', total > 0 && (await visible()).length === 0);
  await page.$eval('.input-filter', (el) => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.select('.select-filter', 'theory');
  const theory = await visible();
  check('category dropdown filters the grid', theory.length > 0 && theory.length < total && theory.every((category) => category === 'theory'));
  check('library runs without script errors', page.errors.length === 0, page.errors.join(' | '));
  await page.close();

  // ---------- Piano ----------
  page = await open('/');
  await page.keyboard.down('a');
  const pressed = await page.$eval('[data-note="C4"]', (el) => el.classList.contains('pressed'));
  await page.keyboard.up('a');
  check('piano key lights while its letter is held', pressed && !(await page.$eval('[data-note="C4"]', (el) => el.classList.contains('pressed'))));
  check('home runs without script errors', page.errors.length === 0, page.errors.join(' | '));
  await page.close();

  // ---------- Piano on a phone ----------
  page = await open('/', {}, { width: 375, height: 740, isMobile: true, hasTouch: true });
  const phone = await page.evaluate(() => {
    const shown = [...document.querySelectorAll('.piano-key')].filter((key) => key.offsetParent);
    const board = document.querySelector('.keyboard').getBoundingClientRect();
    const whites = shown.filter((key) => key.classList.contains('key-white'));
    return {
      whites: whites.map((key) => key.dataset.note).join(),
      narrowest: Math.round(Math.min(...whites.map((key) => key.getBoundingClientRect().width))),
      inside: shown.every((key) => key.getBoundingClientRect().left >= board.left - 1 && key.getBoundingClientRect().right <= board.right + 1),
    };
  });
  check('a phone shows one octave, with keys wide enough to hit', phone.whites === 'C4,D4,E4,F4,G4,A4,B4,C5' && phone.narrowest >= 30 && phone.inside, phone);
  await page.evaluate(() => {
    const key = document.querySelector('[data-note="C4"]');
    new MutationObserver(() => (window.lit ||= key.classList.contains('pressed'))).observe(key, { attributes: true });
  });
  await page.tap('[data-note="C4"]');
  await sleep(100);
  check('a tap plays a key', await page.evaluate(() => window.lit === true));
  await click(page, '.piano-shortcuts input');
  await page.reload({ waitUntil: 'load' });
  await sleep(200);
  await page.keyboard.down('a');
  const silent = await page.$eval('[data-note="C4"]', (el) => !el.classList.contains('pressed'));
  await page.keyboard.up('a');
  check('letter keys can be turned off, and stay off', silent && !(await page.$eval('.piano-shortcuts input', (el) => el.checked)));
  await page.close();

  // ---------- Back to where the reader was ----------
  page = await open('/curriculum/level-1/');
  await page.goto(`${origin}/`, { waitUntil: 'load' });
  await sleep(200);
  const resume = await page.evaluate(() => ({
    href: document.querySelector('.continue-hero')?.getAttribute('href'),
    note: document.querySelector('.continue-hero-note')?.textContent,
  }));
  check('the home page offers the way back to the last checklist', resume.href === '/curriculum/level-1/' && resume.note?.startsWith('Next unticked: '), resume);
  await page.close();

  // ---------- Two tabs at once ----------
  const first = await open('/curriculum/level-1/');
  const second = await open('/curriculum/level-1/', null);
  const overview = await open('/foundations/introduction/', null);
  await click(first, '#check-lvl1-triads');
  await click(first, `${row('lvl1-siskind')} .res-done-checkbox`);
  await click(first, `${bench('lvl1-haydn')} .select-bench-btn`);
  await settle(second, () => document.querySelectorAll('.bench-main-active-list .uv-bench-item').length === 1);
  const elsewhere = await second.evaluate(() => ({
    task: document.querySelector('#check-lvl1-triads').checked,
    done: document.querySelector('[data-res-id="lvl1-siskind"]').classList.contains('done'),
    active: [...document.querySelectorAll('.bench-main-active-list .uv-bench-item')].map((card) => card.dataset.benchId).join(),
  }));
  check('an open tab follows what another one saves', elsewhere.task && elsewhere.done && elsewhere.active === 'lvl1-haydn', elsewhere);
  await settle(overview, () => [...document.querySelectorAll('.po-row .po-pct')].some((el) => el.textContent.trim() === '33%'));
  check('the dashboard in another tab follows too', (await overview.$$eval('.po-row', (rows) => rows.find((el) => el.querySelector('.po-name').textContent.startsWith('Level 1'))?.querySelector('.po-pct').textContent.trim())) === '33%');
  await click(second, '.benchmark-selector-wrapper .alternatives-header');
  await click(second, `${bench('lvl1-beyer')} .pin-btn`);
  await settle(first, () => document.querySelectorAll('.bench-main-active-list .uv-bench-item').length === 2);
  check('a second tab adds to the choice instead of replacing it', (await benchIds(first, '.bench-main-active-list')) === 'lvl1-haydn,lvl1-beyer', await benchIds(first, '.bench-main-active-list'));
  for (const tab of [first, second, overview]) await tab.close();

  // ---------- Storage that refuses to save ----------
  page = await open('/curriculum/level-1/');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await click(page, '#check-lvl1-triads');
  await click(page, `${row('lvl1-siskind')} .res-done-checkbox`);
  const refused = await page.evaluate(() => ({
    percent: document.querySelector('.vh-pct-label').textContent.trim(),
    done: document.querySelector('[data-res-id="lvl1-siskind"]').classList.contains('done'),
  }));
  check('ticks still work for the visit when storage refuses them', refused.percent === '33%' && refused.done && page.errors.length === 0, { ...refused, errors: page.errors });
  await page.close();

  // ---------- Export, import and reset ----------
  page = await open('/foundations/introduction/', {
    'cp-completed-tasks': JSON.stringify({ 'check-lvl1-triads': true }),
    'cp-checked-resources': JSON.stringify({ 'lvl1-siskind': true }),
    'cp-primary-bench-lvl1': 'lvl1-haydn',
  });
  // Catch the file instead of saving it.
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.exported = blob.text();
      return create(blob);
    };
    HTMLAnchorElement.prototype.click = function () {
      window.exportedAs = this.download;
    };
  });
  const level1 = () => page.$$eval('.po-row', (rows) => rows.find((el) => el.querySelector('.po-name').textContent.startsWith('Level 1'))?.querySelector('.po-pct').textContent.trim());
  const choose = async (content) => {
    await page.evaluate((contents) => {
      const input = document.querySelector('[data-backup-file]');
      const files = new DataTransfer();
      files.items.add(new File([contents], 'backup.json', { type: 'application/json' }));
      input.files = files.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, content);
    await sleep(200);
  };
  await click(page, '.pb-details summary');
  await click(page, '[data-backup="export"]');
  const exported = await page.evaluate(async () => ({ name: window.exportedAs, file: JSON.parse(await window.exported) }));
  const saved = exported.file.data;
  check('export writes every saved mark to a file', /^piano-progress-\d{4}-\d\d-\d\d\.json$/.test(exported.name) && exported.file.app === 'the-complete-pianist' && saved['cp-completed-tasks']['check-lvl1-triads'] === true && saved['cp-checked-resources']['lvl1-siskind'] === true && saved['cp-primary-bench-lvl1'] === 'lvl1-haydn', exported);

  // Written as text: an object literal would treat `__proto__` as the prototype.
  await choose('{"app":"the-complete-pianist","version":1,"exported":"2026-01-31T10:00:00Z","data":{"cp-completed-tasks":{"check-lvl1-triads":false,"check-lvl1-dyads":true,"__proto__":true,"two words":true},"cp-other":{"a":true}}}');
  const summary = await text(page, '[data-backup-summary]');
  check('import asks first and says what the file holds', (await page.$eval('[data-backup-confirm="import"]', (el) => !el.hidden)) && summary === 'This backup from 2026-01-31 holds 1 ticked task.', summary);
  await click(page, '[data-backup="merge"]');
  const merged = await stored(page, 'cp-completed-tasks');
  check('merging keeps the ticks from both sides and nothing else', merged['check-lvl1-triads'] === true && merged['check-lvl1-dyads'] === true && Object.keys(merged).length === 2 && (await page.evaluate(() => localStorage.getItem('cp-other'))) === null && (await level1()) === '67%', { merged, level1: await level1() });

  await choose('{"app":"the-complete-pianist","version":1,"data":{"cp-completed-tasks":{"check-tech1-posture":true}}}');
  await click(page, '[data-backup="replace"]');
  const replaced = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('cp-'))));
  check('replacing drops what the file does not hold', Object.keys(replaced).join() === 'cp-completed-tasks' && replaced['cp-completed-tasks'] === '{"check-tech1-posture":true}' && (await level1()) === '0%', replaced);

  for (const bad of ['not json', '{"app":"something-else","version":1,"data":{}}']) await choose(bad);
  check('a file that is not a backup changes nothing', (await text(page, '[data-backup-status]')) === 'That file is not a progress backup of this guide.' && (await stored(page, 'cp-completed-tasks'))['check-tech1-posture'] === true);

  await click(page, '[data-backup="reset"]');
  await click(page, '[data-backup="confirm-reset"]');
  const left = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('cp-')));
  check('reset deletes the saved progress and repaints', left.length === 0 && (await page.$eval('.po-overall-header .po-big-pct', (el) => el.textContent.trim())) === '0%', left);
  check('backup runs without script errors', page.errors.length === 0, page.errors.join(' | '));
  await page.close();

  // ---------- Every page on a phone ----------
  const routes = fs
    .readdirSync(SITE, { recursive: true })
    .filter((file) => path.basename(file) === 'index.html')
    .map((file) => `/${path.dirname(file).split(path.sep).join('/')}/`.replace('/./', '/'))
    .sort();
  page = await open('/', {}, { width: 375, height: 740 });
  const wide = [];
  const stray = [];
  const citeIds = new Set();
  for (const route of routes) {
    await page.goto(origin + route, { waitUntil: 'load' });
    await sleep(100);
    const seen = await page.evaluate(() => ({
      // Against the width without the scrollbar, or a few pixels of overflow would hide behind it.
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      // A pin needs a column with an "alternatives" box to move the row to; without one it must be hidden.
      stray: [...document.querySelectorAll('.resource-row-container .pin-btn')].filter((pin) => !pin.hidden && !pin.closest('.res-column-wrapper')?.querySelector('.alternatives-wrapper')).length,
      cites: [...document.querySelectorAll('[id^="cite-"]')].map((link) => `${location.pathname}#${link.id}`),
    }));
    if (seen.overflow > 0) wide.push(`${route} +${seen.overflow}px`);
    if (seen.stray) stray.push(route);
    seen.cites.forEach((id) => citeIds.add(id));
  }
  check('no page scrolls sideways on a phone', routes.length > 20 && wide.length === 0, wide);
  check('no pin is offered where there is nowhere to move the row', stray.length === 0, stray);
  await page.goto(`${origin}/reference/library/`, { waitUntil: 'load' });
  const lost = (await page.$$eval('.backlink-span a', (links) => links.map((a) => a.getAttribute('href')))).filter((href) => !citeIds.has(href));
  check('every backlink in the library leads to a citation', citeIds.size > 0 && lost.length === 0, lost);
  check('the pages run without script errors', page.errors.length === 0, page.errors.join(' | '));

  // ---------- The menu on a phone ----------
  await page.goto(`${origin}/curriculum/level-1/`, { waitUntil: 'load' });
  const menu = () => page.evaluate(() => ({
    behind: document.querySelector('.main-frame').inert,
    colour: getComputedStyle(document.querySelector('.sl-menu-button')).backgroundColor,
  }));
  const closed = await menu();
  await click(page, '.sl-menu-button');
  await page.mouse.move(5, 700); // off the button, whose hover colour is the open one
  await sleep(200);
  const opened = await menu();
  check('the open menu keeps the keyboard out of the page behind it', !closed.behind && opened.behind, { closed, opened });
  check('the menu button shows that the menu is open', opened.colour !== closed.colour, { closed, opened });
  await page.keyboard.press('Escape');
  await sleep(200);
  check('Escape closes the menu and frees the page', !(await menu()).behind);
  const missing = await page.goto(`${origin}/no-such-page/`, { waitUntil: 'load' });
  const ways = await page.$$eval('a', (links) => links.map((a) => a.textContent.trim()));
  check('an unknown address offers a way back', missing.status() === 404 && ways.some((label) => label.startsWith('Go to the start page')), missing.status());
  await page.close();

  // ---------- The menu without popovers (Safari and iOS before 17) ----------
  // This browser has them, so stand in for one that does not: answer "no" to the script's question,
  // drop the attribute such a browser would ignore and apply the styles it would.
  page = await open('/', {}, { width: 375, height: 740 });
  await page.evaluateOnNewDocument(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...query) => query[0] !== 'selector(:popover-open)' && supports(...query);
  });
  await page.goto(`${origin}/curriculum/level-1/`, { waitUntil: 'load' });
  await page.evaluate(() => {
    document.querySelector('#starlight__sidebar').removeAttribute('popover');
    const own = [...document.styleSheets].filter((sheet) => !sheet.href || sheet.href.startsWith(location.origin));
    const block = own.flatMap((sheet) => [...sheet.cssRules]).find((rule) => rule.conditionText === 'not selector(:popover-open)');
    const style = document.createElement('style');
    style.textContent = [...(block?.cssRules ?? [])].map((rule) => rule.cssText).join('');
    document.head.append(style);
  });
  const fallback = () => page.evaluate(() => {
    const shown = (selector) => getComputedStyle(document.querySelector(selector)).display !== 'none';
    return {
      menu: shown('#starlight__sidebar'),
      icons: `${shown('.sl-menu-button .open-menu') ? 'open' : ''}${shown('.sl-menu-button .close-menu') ? 'close' : ''}`,
      expanded: document.querySelector('.sl-menu-button').getAttribute('aria-expanded'),
      behind: document.querySelector('.main-frame').inert,
      scroll: getComputedStyle(document.body).overflow,
    };
  });
  const shut = (state) => !state.menu && state.icons === 'open' && state.expanded === 'false' && !state.behind && state.scroll !== 'hidden';
  const before = await fallback();
  await click(page, '.sl-menu-button');
  const after = await fallback();
  check('without popovers the menu stays closed until the button opens it', shut(before) && after.menu && after.icons === 'close' && after.expanded === 'true' && after.behind && after.scroll === 'hidden', { before, after });
  await click(page, '.sl-menu-button');
  const again = await fallback();
  await click(page, '.sl-menu-button');
  await page.keyboard.press('Escape');
  await sleep(100);
  const escaped = await fallback();
  check('without popovers the button and Escape close the menu', shut(again) && shut(escaped), { again, escaped });
  await page.close();
} catch (error) {
  check('test run completed', false, error.stack);
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((result) => !result.ok);
for (const { name, ok, detail } of results) console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail.slice(0, 500)}`}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
