// integrations/content-guard.mjs
//
// Content pages come from contributors, through the Keystatic admin or a pull request, and MDX is
// a programming language: an `import` or `{expression}` in a page runs on the machine that builds
// the site, and HTML or a `javascript:` link runs in the reader's browser, where it can take the
// GitHub token of a signed-in editor. So every file in src/content, and every picture uploaded to
// public/uploads, is checked before anything is built from it. `astro build` and `astro sync` stop
// if there is a problem; `astro dev` only warns, so that the page can still be opened and fixed.
//
// The rules are an allow-list: what is not named here is refused.
//   - Files: pages are `.mdx`. The build renders the other Markdown formats differently (from the
//     trimmed text, with HTML passed through), so this check could not vouch for them.
//   - Body: Markdown plus the site's components, with only the props they declare. No `import` or
//     `export`, no `{expressions}` (a prop may have a written-out value such as `cols={2}`), no
//     HTML, no `{...spread}`, and only safe addresses (integrations/content-rules.mjs).
//   - Pictures: a web address, a path on the site, or ./ or ../ to a picture that is in the
//     project. The build imports that last kind, and runs whatever it turns out to be.
//   - Frontmatter: title, description, sidebar.order and sidebar.label. The pages directly in
//     docs/ (home, 404) may also set a template and a hero, without HTML or extra attributes.
//
// It only reads and reports. tests/content-guard.mjs has examples of both outcomes.

import { isUnifiedProcessor, parseFrontmatter } from '@astrojs/markdown-remark';
import { createProcessor } from '@mdx-js/mdx';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import { hasHtml, isSafeUrl, isUrlProp, propProblem } from './content-rules.mjs';
import { readComponents } from './mdx-components.mjs';

/** Every extension Starlight's docs loader reads; only `.mdx` is allowed. */
const MARKDOWN = /\.(md|mdx|markdown|mdown|mkdn|mkd|mdwn)$/i;
/**
 * A relative image is imported by the build and an upload is served as it is, so both have to be
 * pictures and not, say, `.env` or a web page. `.svg` must be lower case: the header that stops an
 * SVG from running script (public/_headers) matches by exact case.
 */
const IMAGE_FILE = /\.(avif|gif|jpe?g|png|svg|webp)$/i;
const isPicture = (name) => IMAGE_FILE.test(name) && (!/\.svg$/i.test(name) || name.endsWith('.svg'));

/**
 * May a page show this image? The build imports every image address that is neither a web address
 * nor starts with "/", and it runs whatever that turns out to be. So such an address has to be the
 * plain path of a picture that is there (`hasPicture`):
 *   - it starts with ./ or ../ (a bare name is looked up in the installed packages);
 *   - it has no "#" or "?": the build follows a "/../" after them to any file on the machine;
 *   - it names a real file: for a missing `a.png` the build takes `a.png.mjs`, and a link named
 *     like a picture can point at a script.
 */
function isImageAllowed(url, hasPicture) {
  if (/^(https?:\/\/|\/)/i.test(url)) return isSafeUrl(url);
  try {
    // The build imports `decodeURI(url)`. A "%" left after that is an encoded "#", "?" or "/".
    const file = decodeURI(url);
    return /^\.\.?\//.test(file) && !/[#?%\\\0]/.test(file) && isPicture(file) && hasPicture(file);
  } catch {
    return false;
  }
}

/** Is `file`, as written in a page in `folder`, a file of the project itself, with no link on the way? */
function isProjectFile(root, folder, file) {
  const target = path.resolve(folder, file);
  const inside = path.relative(root, target);
  if (inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return false;
  return Boolean(lstatSync(target, { throwIfNoEntry: false })?.isFile()) && realpathSync(target) === path.join(realpathSync(root), inside);
}

/** The names pages may use as tags, each with the props it declares. */
export function allowedComponents(root, external = {}) {
  return new Map([
    ...readComponents(root).map((component) => [component.name, new Set(component.props.map((prop) => prop.name))]),
    ...Object.entries(external).map(([name, { props = [] }]) => [name, new Set(props)]),
  ]);
}

function* nodesOf(node) {
  yield node;
  for (const child of node.children ?? []) yield* nodesOf(child);
}

/**
 * The strings inside a prop's `{value}` when it is written out in full, or null if anything in it
 * would be computed. Each comes as `[name, text]`, where the name is the key it is filed under
 * (`label` in `filterOptions={[{ label: 'A' }]}`), else the prop's.
 */
function literalStrings(program, prop) {
  const [statement, ...more] = program?.body ?? [];
  if (statement?.type !== 'ExpressionStatement' || more.length) return null;
  const strings = [];
  const isLiteral = (node, name) => {
    switch (node?.type) {
      case 'Literal':
        if (typeof node.value === 'string') strings.push([name, node.value]);
        return true;
      case 'UnaryExpression':
        return node.operator === '-' && typeof node.argument.value === 'number';
      case 'ArrayExpression':
        return node.elements.every((element) => isLiteral(element, name));
      case 'ObjectExpression':
        return node.properties.every((property) => property.type === 'Property' && property.kind === 'init' && !property.computed && !property.method && !property.shorthand && isLiteral(property.value, String(property.key.name ?? property.key.value)));
      default:
        return false;
    }
  };
  return isLiteral(statement.expression, prop) ? strings : null;
}

/** Problems in the parsed body of one page, as `{ line, message }`. */
function bodyProblems(tree, components, hasPicture) {
  const problems = [];
  const report = (node, message) => problems.push({ line: node.position?.start.line, message });
  const nodes = [...nodesOf(tree)];
  const imageReferences = new Set(nodes.filter((node) => node.type === 'imageReference').map((node) => node.identifier));

  const checkLink = (node) => {
    if (!isSafeUrl(node.url)) report(node, `the link "${node.url}" is not allowed`);
  };
  const checkImage = (node) => {
    if (!isImageAllowed(node.url, hasPicture)) report(node, `the image "${node.url}" is not allowed: use an upload (/uploads/…), a web address, or ./picture.png for a file that is there`);
  };
  const checkElement = (node) => {
    const props = components.get(node.name);
    if (!props) return report(node, `<${node.name ?? ''}> is not one of the site's components (pages may not contain HTML)`);
    for (const attribute of node.attributes) {
      if (attribute.type !== 'mdxJsxAttribute') {
        report(node, `<${node.name} {...}> is not allowed`);
        continue;
      }
      const { name, value } = attribute;
      // This also keeps out `set:html`, which would put a string into any component as HTML.
      if (!props.has(name)) {
        report(node, `<${node.name}> has no "${name}" prop`);
        continue;
      }
      if (value == null) continue; // `bordered`
      const written = typeof value === 'string';
      const strings = written ? [[name, value]] : literalStrings(value.data?.estree, name);
      if (!strings || (!written && isUrlProp(name))) {
        report(node, `<${node.name} ${name}={…}> must be ${isUrlProp(name) ? 'plain text' : 'a written-out value, not code'}`);
        continue;
      }
      for (const [key, text] of strings) {
        const problem = propProblem(key, text);
        if (problem) report(node, `<${node.name} ${name}> ${problem}`);
      }
    }
  };

  for (const node of nodes) {
    switch (node.type) {
      case 'mdxjsEsm':
        report(node, '`import` and `export` are not allowed');
        break;
      case 'mdxFlowExpression':
      case 'mdxTextExpression':
        report(node, '{expressions} and {/* comments */} are not allowed');
        break;
      case 'html':
        report(node, 'HTML is not allowed');
        break;
      case 'link':
        checkLink(node);
        break;
      case 'image':
        checkImage(node);
        break;
      case 'definition':
        (imageReferences.has(node.identifier) ? checkImage : checkLink)(node);
        break;
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement':
        checkElement(node);
        break;
    }
  }
  return problems;
}

/** Every string anywhere in the frontmatter, with the setting it belongs to. */
function* stringsOf(value, where = '') {
  if (typeof value === 'string') yield [where, value];
  else if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) yield* stringsOf(inner, where ? `${where}.${key}` : key);
}

/** Problems in a page's frontmatter. `atRoot`: the page lies directly in docs/. */
function frontmatterProblems(data, atRoot) {
  const problems = [];
  /** Reports the settings of `value` that are not in `keys`, and returns `value` as an object. */
  const only = (value, where, keys) => {
    if (value == null) return {};
    if (typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`"${where}" must be a group of settings`);
      return {};
    }
    for (const key of Object.keys(value)) if (!keys.includes(key)) problems.push(`the setting "${where && `${where}.`}${key}" is not allowed`);
    return value;
  };
  only(data, '', ['title', 'description', 'sidebar', ...(atRoot ? ['template', 'tableOfContents', 'pagefind', 'editUrl', 'hero'] : [])]);
  only(data.sidebar, 'sidebar', ['order', 'label']);
  if (atRoot) {
    if (data.editUrl !== undefined && data.editUrl !== false) problems.push('"editUrl" may only be false');
    const { actions } = only(data.hero, 'hero', ['title', 'tagline', 'actions']);
    for (const action of Array.isArray(actions) ? actions : []) {
      const { link } = only(action, 'hero.actions', ['text', 'link', 'icon', 'variant']);
      if (link !== undefined && !(typeof link === 'string' && isSafeUrl(link))) problems.push(`the hero link "${link}" is not allowed`);
    }
  }
  // Starlight writes titles, taglines and icons into the page as HTML.
  for (const [where, text] of stringsOf(data)) if (hasHtml(text)) problems.push(`"${where}" must not contain HTML`);
  return problems.map((message) => ({ line: 1, message }));
}

/**
 * Returns a function that lists the problems of one `.mdx` page, given its text.
 * `remarkPlugins` are the syntax extensions of the build besides GitHub-flavoured Markdown, so
 * that the guard reads a page the way the build does. `hasPicture` says whether the page has a
 * relative picture beside it; without it, relative images are refused.
 */
export function pageChecker({ components, remarkPlugins = [remarkDirective] }) {
  const parser = createProcessor({ format: 'mdx', remarkPlugins: [remarkGfm, ...remarkPlugins] });
  return (source, { atRoot = false, hasPicture = () => false } = {}) => {
    try {
      // The frontmatter is blanked rather than cut off, so line numbers stay those of the file.
      const { frontmatter, content } = parseFrontmatter(source, { frontmatter: 'empty-with-spaces' });
      const tree = parser.parse(content);
      return [...frontmatterProblems(frontmatter, atRoot), ...bodyProblems(tree, components, hasPicture)];
    } catch (error) {
      return [{ line: error.line, message: `cannot be read: ${error.reason ?? error.message}` }];
    }
  };
}

/**
 * Checks every file under src/content of the project at `root`, and the pictures uploaded through
 * the editor to public/uploads: `{ file, line, message }` per problem.
 */
export function checkContent(root, options) {
  const content = path.join(root, 'src/content');
  const check = pageChecker(options);
  const problems = [];
  const report = (file, message) => problems.push({ file, message });
  const visit = (directory, onFile) => {
    const stats = lstatSync(directory, { throwIfNoEntry: false });
    if (!stats) return;
    // A link could point anywhere on the build machine and publish what it finds there.
    if (stats.isSymbolicLink()) return report(directory, 'symbolic links are not allowed in content');
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() || entry.isSymbolicLink()) visit(file, onFile);
      else onFile(file, entry.name);
    }
  };
  visit(content, (file, name) => {
    if (!MARKDOWN.test(name)) return;
    if (!name.endsWith('.mdx')) return report(file, 'only .mdx pages are allowed (rename the file)');
    const folder = path.dirname(file);
    const where = { atRoot: folder === path.join(content, 'docs'), hasPicture: (picture) => isProjectFile(root, folder, picture) };
    for (const problem of check(readFileSync(file, 'utf8'), where)) problems.push({ file, ...problem });
  });
  visit(path.join(root, 'public/uploads'), (file, name) => {
    if (name !== '.gitkeep' && name !== '.DS_Store' && !isPicture(name)) report(file, 'only pictures may be uploaded (avif, gif, jpg, jpeg, png, svg or webp)');
  });
  return problems;
}

/**
 * The Astro integration.
 * @param {object} [options]
 * @param {Record<string, { props?: string[] }>} [options.external] The components from packages
 *   that pages may use, as given to `mdxComponents` (see astro.config.mjs).
 */
export default function contentGuard({ external = {} } = {}) {
  let command;
  return {
    name: 'content-guard',
    hooks: {
      'astro:config:setup': (params) => {
        command = params.command;
      },
      // The last hook before the build reads any content.
      'astro:config:done': ({ config, logger }) => {
        if (command === 'preview') return; // serves what an earlier build made
        const root = fileURLToPath(config.root);
        const { processor } = config.markdown;
        // Another processor (Astro's default is Sätteri) reads pages its own way, so this check could
        // not vouch for what such a build would run.
        if (!isUnifiedProcessor(processor)) throw new Error('content-guard needs the unified() Markdown processor.');
        const remarkPlugins = [remarkDirective, ...processor.options.remarkPlugins.filter((plugin) => typeof plugin !== 'string')];
        const problems = checkContent(root, { components: allowedComponents(root, external), remarkPlugins });
        if (!problems.length) return;
        const report = [
          `Content guard: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'} in the content. Pages may not run code, contain HTML or use unsafe links (integrations/content-guard.mjs).`,
          ...problems.map(({ file, line, message }) => `  ${path.relative(root, file)}${line ? `:${line}` : ''}  ${message}`),
        ].join('\n');
        if (command === 'dev') logger.warn(report);
        else throw new Error(report);
      },
    },
  };
}
