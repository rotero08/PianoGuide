// tests/content-guard.mjs
//
// The content guard (integrations/content-guard.mjs) is what keeps a contributed page from running
// code during the build or a script in readers' browsers. This checks that it refuses the known
// ways of doing either, accepts what pages really use, stops a build, and that the Keystatic forms
// never accept what it refuses. It needs no build and no browser.

import { unified } from '@astrojs/markdown-remark';
import { createProcessor } from '@mdx-js/mdx';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import contentGuard, { allowedComponents, checkContent, pageChecker } from '../integrations/content-guard.mjs';
import { fieldPattern, propProblem } from '../integrations/content-rules.mjs';
import { PACKAGE_COMPONENTS } from '../site.config.mjs';
import { ROOT } from './server.mjs';

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
const components = allowedComponents(ROOT, PACKAGE_COMPONENTS);
const problemsOf = pageChecker({ components });
const page = (body, frontmatter = 'title: Test') => `---\n${frontmatter}\n---\n\n${body}\n`;

// ---------- The pages of the site ----------
const real = checkContent(ROOT, { components });
check('every page of the site passes', real.length === 0, real.map(({ file, line, message }) => `${path.relative(ROOT, file)}:${line} ${message}`).join('\n'));

// ---------- What must be refused: [source, part of the message, options] ----------
const body = (text, expected, options) => [page(text), expected, options];
const frontmatter = (text, expected, options) => [page('Text.', text), expected, options];
const atRoot = { atRoot: true };
const hostile = [
  // Code that would run during the build
  body("import fs from 'node:fs'", '`import` and `export`'),
  body('export const key = process.env.KEYSTATIC_SECRET', '`import` and `export`'),
  body('{process.env.HOME}', '{expressions}'),
  body('Text {(() => 1)()} text.', '{expressions}'),
  body('{/* a comment */}', '{expressions}'),
  body('<Callout title={process.env.HOME} />', 'written-out value'),
  body('<Callout title={`${process.env.HOME}`} />', 'written-out value'),
  body('<Grid filterOptions={[{ value: "a", label: String(1) }]} />', 'written-out value'),
  body('<Callout {...{ title: "x" }} />', '{...}'),
  // HTML
  body('<script>alert(1)</script>', "not one of the site's components"),
  body('<img src="x" onerror="alert(1)" />', "not one of the site's components"),
  body('<a href="javascript:alert(1)">x</a>', "not one of the site's components"),
  body('<iframe src="https://example.com" />', "not one of the site's components"),
  body('<Fragment set:html="<b>x</b>" />', "not one of the site's components"),
  body('<Callout set:html="<img src=x onerror=alert(1)>" />', 'no "set:html" prop'),
  body('<Callout set:html={"<b>x</b>"} />', 'no "set:html" prop'),
  body(':::note[<img src="x" onerror="alert(1)" />]\nText.\n:::', "not one of the site's components"),
  body('<Callout client:load />', 'no "client:load" prop'),
  body('<Callout title="<img src=x onerror=alert(1)>" />', 'must not contain HTML'),
  body('<StarlightCard title="<img src=x onerror=alert(1)>">x</StarlightCard>', 'must not contain HTML'),
  body('<Grid filterOptions={[{ value: "a", label: "<img src=x onerror=alert(1)>" }]} />', 'must not contain HTML'),
  body('<Callout textColor="red; position: fixed" />', 'single CSS value'),
  body('<Grid gap="1px;background:url(https://example.com/x)" />', 'single CSS value'),
  // Links that run a script
  body('[x](javascript:alert(1))', 'the link'),
  body('[x](JaVaScRiPt:alert(1))', 'the link'),
  body('[x](&#106;avascript:alert(1))', 'the link'),
  body('[x](<javascript:alert(1)>)', 'the link'),
  body('[x](data:text/html,x)', 'the link'),
  body('[x][y]\n\n[y]: javascript:alert(1)', 'the link'),
  body('<Card link="javascript:alert(1)" />', 'must be a site path'),
  body('<Card link="&#106;avascript:alert(1)" />', 'must be a site path'),
  body('<Card link={"javascript:alert(1)"} />', 'must be plain text'),
  body('<Resource id="x" title="x" sheetUrl=" javascript:alert(1)" />', 'must be a site path'),
  body('<Resource id="x" title="x" audioUrl="java\tscript:alert(1)" />', 'must be a site path'),
  body('<UnlockBanner link="vbscript:x">x</UnlockBanner>', 'must be a site path'),
  body('<ResourceColumn title="x" subtitle="[y](javascript:alert(1))" />', 'link that is not allowed'),
  body('<ResourceColumn title="x" subtitle=\'[y](" onmouseover="alert(1))\' />', 'link that is not allowed'),
  // Images that are not pictures or not from the web
  body('![x](javascript:alert(1))', 'the image'),
  body('![x](../../../.env)', 'the image'),
  // The build runs what it imports, and follows the path on past "#" and "?"
  body('![x](./a.png#/../../x.mjs)', 'the image'),
  body('![x](./a.png?/../../x.mjs)', 'the image'),
  body('![x][y]\n\n[y]: ./a.png&#35;/../../x.mjs', 'the image'),
  body('![x](<https:#/../../x.mjs>)', 'the image'),
  body('![x](../x.mjs%23.png)', 'the image'),
  // A bare name is looked up in the installed packages
  body('![x](some-package/photo.png)', 'the image'),
  // Without a file to point at, a relative image is refused (see "In the build")
  body('![x](./photo.png)', 'the image'),
  body('![x](file:///etc/passwd)', 'the image'),
  body('![x][y]\n\n[y]: ../../../.env', 'the image'),
  // The sandbox header for .svg files matches by case (public/_headers)
  body('![x](./drawing.SVG)', 'the image'),
  body('![x][y]\n\n[y]: ./drawing.Svg', 'the image'),
  // Frontmatter
  frontmatter('title: x\nhead:\n  - tag: script\n    content: alert(1)', '"head" is not allowed'),
  frontmatter('title: x\nbanner:\n  content: <img src=x onerror=alert(1)>', '"banner" is not allowed'),
  frontmatter('title: x\nslug: ../../x', '"slug" is not allowed'),
  frontmatter('title: x\ntemplate: splash', '"template" is not allowed'),
  frontmatter('title: x\nsidebar:\n  attrs:\n    onclick: alert(1)', '"sidebar.attrs" is not allowed'),
  frontmatter("title: 'x</title><script>alert(1)</script>'", 'must not contain HTML'),
  frontmatter("title: x\ndescription: '<script>alert(1)</script>'", 'must not contain HTML'),
  frontmatter("title: x\nsidebar:\n  label: '<b>x</b>'", 'must not contain HTML'),
  frontmatter('title: x\neditUrl: javascript:alert(1)', '"editUrl" may only be false', atRoot),
  frontmatter('title: x\nhero:\n  image:\n    html: <b>x</b>', '"hero.image" is not allowed', atRoot),
  frontmatter("title: x\nhero:\n  actions:\n    - { text: a, link: 'javascript:alert(1)' }", 'the hero link', atRoot),
  frontmatter('title: x\nhero:\n  actions:\n    - { text: a, link: /x, attrs: { onclick: x } }', '"hero.actions.attrs" is not allowed', atRoot),
  frontmatter("title: x\nhero:\n  actions:\n    - { text: a, link: /x, icon: '<svg onload=alert(1)>' }", 'must not contain HTML', atRoot),
  frontmatter('title: [x', 'cannot be read'),
  ['+++\ntitle = "x"\nslug = "y"\n+++\n\nText.\n', '"slug" is not allowed'],
];
const accepted = hostile.filter(([source, expected, options]) => !problemsOf(source, options).some(({ message }) => message.includes(expected)));
check(`${hostile.length} hostile pages are refused, each for the right reason`, accepted.length === 0, accepted.map(([source, expected, options]) => ({ source, expected, got: problemsOf(source, options) })));

// ---------- What pages may use ----------
const benign = [
  '| a | b |\n|---|---|\n| 1 | 2 |\n\nA note.[^1] ~~Old~~\n\n[^1]: The footnote.\n\n- [ ] Task list',
  'Play at < 60 BPM, then [write](mailto:someone@example.com), see [8](/reference/library/#ref-8), [up](../technique-1/) and https://example.com/a?b=1&c=2.',
  '![icon](/favicon.svg) ![photo](./photo.PNG) ![drawing](./drawing.svg) ![remote](https://example.com/a.png)',
  '![spaced](<./my photo.png>) ![up](../shared/hand%20position.jpg) ![sized](https://example.com/a.png?w=100#top)',
  '```html\n<script>alert(1)</script>\n{process.env.HOME}\n[x](javascript:alert(1))\n```\n\nInline `<img onerror>` and `import x`.',
  ':::note\nAn aside.\n:::',
  '<Callout title="Goal" bordered textColor="var(--text-main)">Text</Callout>',
  '<Grid cols={2} minWidth="200px" filterOptions={[{ value: "a", label: "A & B" }]}>\n  <Card title="x" link="/curriculum/pre-staff/" />\n</Grid>',
  '<ResourceColumn id="technique" title="x" subtitle="See [T1](/technique/technique-1/) and [more](https://example.com/a_(b))" />',
  '<CardGrid stagger>\n  <StarlightCard title="x" icon="star">Text</StarlightCard>\n</CardGrid>',
  '<Task id="t1" trackId="x" link="https://example.com/">Practise</Task>\n\n<InteractivePiano />',
];
for (const source of benign) {
  const problems = problemsOf(page(source), { hasPicture: () => true });
  check(`accepts ${JSON.stringify(source.split('\n')[0].slice(0, 60))}`, problems.length === 0, problems);
}
const splash = problemsOf(page('Text.', "title: Not found\ntemplate: splash\neditUrl: false\npagefind: false\ntableOfContents: false\nhero:\n  title: '404'\n  tagline: Check the address.\n  actions:\n    - { text: Home, link: /, icon: right-arrow, variant: primary }"), atRoot);
check('accepts the settings of the home and 404 pages', splash.length === 0, splash);

// ---------- In the build ----------
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'content-guard-'));
try {
  fs.cpSync(path.join(ROOT, 'src/components'), path.join(temp, 'src/components'), { recursive: true });
  fs.mkdirSync(path.join(temp, 'src/content/docs/skills'), { recursive: true });
  fs.writeFileSync(path.join(temp, 'src/content/docs/skills/bad.mdx'), page('{process.env.HOME}'));
  fs.writeFileSync(path.join(temp, 'secret.md'), page('Not a page.'));
  fs.symlinkSync(path.join(temp, 'secret.md'), path.join(temp, 'src/content/docs/skills/linked.md'));

  // The formats the build renders in its own way: an indented tag is code to a check of the file
  // as written, and live HTML on the site. So the formats themselves are refused.
  const formats = ['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn'];
  for (const format of formats) fs.writeFileSync(path.join(temp, `src/content/docs/skills/trim.${format}`), '---\ntitle: x\n---\n\n    <script>alert(1)</script>\n');
  // Uploaded pictures are served as they are.
  const uploads = path.join(temp, 'public/uploads/skills');
  fs.mkdirSync(uploads, { recursive: true });
  for (const name of ['photo.png', 'PHOTO.JPG', 'drawing.svg', 'script.SVG', 'page.html']) fs.writeFileSync(path.join(uploads, name), '');
  fs.symlinkSync(path.join(temp, 'secret.md'), path.join(uploads, 'linked.png'));

  const found = checkContent(temp, { components });
  const at = (file) => found.filter((problem) => path.relative(temp, problem.file) === file).map((problem) => problem.message).join();
  check('only .mdx pages are let in', formats.every((format) => at(`src/content/docs/skills/trim.${format}`).includes('only .mdx')), found);
  check(
    'uploads may only be pictures',
    ['photo.png', 'PHOTO.JPG', 'drawing.svg'].every((name) => !at(`public/uploads/skills/${name}`)) &&
      ['script.SVG', 'page.html'].every((name) => at(`public/uploads/skills/${name}`).includes('only pictures')) &&
      at('public/uploads/skills/linked.png').includes('symbolic links'),
    found,
  );

  // A relative image is imported by the build, which runs what it finds: it must be a real file.
  const lessons = path.join(temp, 'src/content/docs/lessons');
  fs.mkdirSync(path.join(lessons, 'folder.png'), { recursive: true });
  fs.mkdirSync(path.join(temp, 'src/assets'), { recursive: true });
  for (const file of ['src/content/docs/lessons/there.png', 'src/assets/my photo.png']) fs.writeFileSync(path.join(temp, file), '');
  fs.writeFileSync(path.join(lessons, 'folder.png/index.mjs'), '');
  fs.writeFileSync(path.join(lessons, 'missing.png.mjs'), '');
  fs.symlinkSync(path.join(temp, 'secret.md'), path.join(temp, 'src/assets/linked.png'));
  fs.symlinkSync(path.join(temp, 'src/assets'), path.join(temp, 'src/linked'));
  const images = {
    good: '![a](./there.png) ![b](../../../assets/my%20photo.png) ![c](<../../../assets/my photo.png>)',
    bad: ['./missing.png', './folder.png', './not-there.png', '../../../assets/linked.png', '../../../linked/my%20photo.png'],
  };
  // A picture that exists, but in another folder than the project's
  images.bad.push(encodeURI(path.relative(lessons, path.join(ROOT, 'public/apple-touch-icon.png')).replaceAll(path.sep, '/')));
  fs.writeFileSync(path.join(lessons, 'good.mdx'), page(images.good));
  fs.writeFileSync(path.join(lessons, 'bad.mdx'), page(images.bad.map((url) => `![x](${url})`).join('\n\n')));
  const pictured = checkContent(temp, { components }).filter((problem) => path.dirname(problem.file) === lessons);
  check('a relative image may be a picture that is in the project', !pictured.some((problem) => problem.file.endsWith('good.mdx')), pictured);
  const refusedImages = images.bad.filter((url) => pictured.some((problem) => problem.file.endsWith('bad.mdx') && problem.message.includes(`"${url}"`)));
  check('not a missing file, a folder, a link or a file outside it', refusedImages.length === images.bad.length, { refusedImages, pictured });

  /** What the integration does at the start of `astro <command>`. */
  const run = (command, processor = unified()) => {
    const warnings = [];
    const guard = contentGuard({ external: PACKAGE_COMPONENTS });
    guard.hooks['astro:config:setup']({ command });
    try {
      guard.hooks['astro:config:done']({ config: { root: pathToFileURL(`${temp}/`), markdown: { processor } }, logger: { warn: (message) => warnings.push(message) } });
    } catch (error) {
      return { error: error.message, warnings };
    }
    return { warnings };
  };
  const build = run('build');
  check('a build stops, naming the file and line', build.error?.includes('src/content/docs/skills/bad.mdx:5') && build.error.includes('symbolic links'), build);
  check('so does astro sync', run('sync').error, run('sync'));
  const dev = run('dev');
  check('the dev server only warns, so the page can still be fixed', !dev.error && dev.warnings.join().includes('bad.mdx'), dev);
  check('preview serves what was built', !run('preview').error && run('preview').warnings.length === 0);
  const other = run('build', { name: 'satteri', options: {} });
  check('a build with a Markdown processor the guard cannot follow is refused', other.error?.includes('unified()'), other);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

// ---------- The Keystatic forms ----------
const samples = ['', 'plain text', 'a < b', '<b>', '</p>', '<!--', 'x<script', 'one\ntwo <b>', '/a/b/', '#ref-1', 'https://example.com/a', 'mailto:a@example.com', '//example.com', 'www.example.com', 'javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', '1rem', '1px; color: red', 'url(x)', '[a](/b/)', '[a](javascript:x)', '[a](" onclick="x)', '[a](/b', '[a](https://example.com/a_(b))'];
const loose = ['title', 'link', 'sheetUrl', 'subtitle', 'gap', 'textColor', 'icon'].flatMap((prop) => samples.filter((value) => fieldPattern(prop).regex.test(value) && propProblem(prop, value)).map((value) => `${prop}: ${JSON.stringify(value)}`));
check('no form accepts what the build refuses', loose.length === 0, loose);

/** Every text an editor finds in the fields of the existing pages: the forms must accept it all. */
const parser = createProcessor({ format: 'mdx' });
const written = (directory) => fs.readdirSync(directory, { recursive: true }).filter((name) => name.endsWith('.mdx')).flatMap((name) => {
  const found = [];
  const walk = (node) => {
    for (const { name: prop, value } of node.attributes ?? []) if (typeof value === 'string') found.push({ name, prop, value });
    node.children?.forEach(walk);
  };
  walk(parser.parse(fs.readFileSync(path.join(directory, name), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '')));
  return found;
});
const refused = written(path.join(ROOT, 'src/content')).filter(({ prop, value }) => !fieldPattern(prop).regex.test(value));
check('the forms accept every value pages have now', refused.length === 0, refused.slice(0, 5));

const failed = results.filter((result) => !result.ok);
for (const { name, ok, detail } of results) console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail.slice(0, 2000)}`}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
