// tests/routes.mjs
//
// Checks the parts of the built site that the Worker answers rather than a file: the Keystatic
// admin, its API and the preview endpoint, plus the "Edit page" link that leads to them and the
// security headers of both kinds of response. It serves the build with `astro preview`, which runs
// the real Workers runtime, so run `pnpm build` first.
//
// Requests are sent the way a browser sends a page navigation (`Sec-Fetch-Mode: navigate`).
// That matters: Cloudflare answers such a request for a path that is not a file with the 404
// page, without running the Worker, unless the path is listed under `run_worker_first` in
// wrangler.jsonc. A route missing from that list works with curl and breaks in the browser.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { KEYSTATIC_GITHUB_APP_SLUG, PRODUCTION_BRANCH, WORKERS_DEV_HOST } from '../site.config.mjs';
import { ROOT, startAstro } from './server.mjs';

const SITE = path.join(ROOT, 'dist/client');
if (!fs.existsSync(path.join(SITE, 'index.html'))) {
  console.error('No build found in dist/client. Run `pnpm build` first.');
  process.exit(1);
}

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });

let server;
try {
  server = await startAstro('preview');

  /** One browser-style navigation, without following redirects. */
  const navigate = (route) => new Promise((resolve, reject) => {
    http.get(server.origin + route, { headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } }, (response) => {
      let body = '';
      response.setEncoding('utf8').on('data', (chunk) => (body += chunk)).on('end', () => resolve({ status: response.statusCode, location: response.headers.location ?? '', headers: response.headers, body }));
    }).on('error', reject);
  });
  const preview = (branch, to) => navigate(`/api/preview?branch=${encodeURIComponent(branch)}&to=${encodeURIComponent(to)}`);

  // ---------- Static pages are untouched ----------
  const level = await navigate('/curriculum/level-1/');
  check('a content page is served', level.status === 200 && level.body.includes('<title>'), level.status);
  const missing = await navigate('/no-such-page/');
  check('an unknown path gets the 404 page', missing.status === 404 && missing.body.includes('404'), missing.status);

  // ---------- "Edit page" link ----------
  // A build only links to the admin once the GitHub App exists (site.config.mjs); until then
  // nobody could sign in. The link names the branch, as every admin address does in GitHub mode.
  const editHref = `/keystatic/branch/${PRODUCTION_BRANCH}/collection/curriculum/item/level-1`;
  const linked = level.body.includes(`href="${editHref}"`);
  check(KEYSTATIC_GITHUB_APP_SLUG ? 'pages link to their editor' : 'pages have no edit link while the GitHub App is not set up', linked === Boolean(KEYSTATIC_GITHUB_APP_SLUG), { linked });

  // ---------- Admin ----------
  // Either the admin itself, or, on a machine without the GitHub App's secrets, the explanation
  // from src/middleware.ts. Never the 404 page: that would mean the Worker was not reached.
  for (const route of ['/keystatic', editHref, '/api/keystatic/github/login']) {
    const admin = await navigate(route);
    const reached = admin.status !== 404 && (admin.status < 400 || admin.body.includes('The editor is not available here'));
    check(`the Worker answers ${route}`, reached, admin.status);
  }

  // ---------- Preview endpoint ----------
  const live = await preview(PRODUCTION_BRANCH, '/curriculum/level-1/');
  check('previewing the production branch opens the page itself', live.status === 302 && new URL(live.location, server.origin).pathname === '/curriculum/level-1/', live);
  const deep = await preview(PRODUCTION_BRANCH, '/reference/library/?from=test#ref-1');
  check('the query and fragment of the page are kept', deep.location === '/reference/library/?from=test#ref-1', deep.location);

  // The later ones stay on this origin when parsed, but resolve to the path "//evil.example/x",
  // which a browser reads as the site evil.example.
  const offSite = ['//evil.example/x', '/\\evil.example/x', 'https://evil.example/x', 'curriculum/level-1/', '/.//evil.example/x', '/..//evil.example/x', '/%2e//evil.example/x', '/%2E%2E//evil.example/x', '/.\\/evil.example/x', '/a/..//evil.example/x', '/.\t//evil.example/x'];
  for (const to of offSite) {
    const response = await preview(PRODUCTION_BRANCH, to);
    check(`preview refuses to redirect to ${JSON.stringify(to)}`, response.status === 400, { status: response.status, location: response.location });
  }

  // `<branch>-<worker>` is one part of a host name, which cannot be longer than 63 characters.
  if (WORKERS_DEV_HOST) {
    const longest = 63 - 1 - WORKERS_DEV_HOST.split('.')[0].length;
    const tooLong = await preview('b'.repeat(longest + 1), '/curriculum/level-1/');
    check('a branch name too long for a preview address is explained', tooLong.status === 404 && tooLong.body.includes('No preview link for this branch') && !tooLong.location, { status: tooLong.status, location: tooLong.location });
    const fits = await preview('b'.repeat(longest), '/curriculum/level-1/');
    check('the longest name that fits still has its preview looked up', !fits.body.includes('No preview link for this branch'), fits.status);
  }

  // No such branch exists, so there is no preview build of it: the editor gets an explanation.
  // (Offline, the endpoint cannot tell and sends them on to where the preview would be.)
  const unbuilt = await preview('no-such-branch-for-tests', '/curriculum/level-1/');
  const explained = unbuilt.status === 404 && /preview/i.test(unbuilt.body);
  const sentOn = unbuilt.status === 302 && unbuilt.location.startsWith('https://no-such-branch-for-tests-');
  check('a branch without a preview build is explained, not a dead end', explained || sentOn, { status: unbuilt.status, location: unbuilt.location });

  // ---------- Security headers ----------
  // Cloudflare gives the files those in public/_headers; src/middleware.ts has to add the same.
  const names = ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'content-security-policy'];
  const securityOf = (response) => JSON.stringify(names.map((name) => response.headers[name]));
  const expected = securityOf(level);
  check('pages are served with security headers', names.every((name) => level.headers[name]), expected);
  check('so is the 404 page', securityOf(missing) === expected, securityOf(missing));
  for (const [what, response] of [
    ['the admin', await navigate('/keystatic')],
    ['the admin API', await navigate('/api/keystatic/github/login')],
    ['a redirect of the preview endpoint', live],
    ['a refusal of the preview endpoint', await preview(PRODUCTION_BRANCH, 'x')],
  ]) {
    check(`${what} has the same security headers`, securityOf(response) === expected, securityOf(response));
  }
  const icon = await navigate('/favicon.svg');
  check('an SVG opened as a page is sandboxed', /(^|, *)sandbox\b/.test(icon.headers['content-security-policy'] ?? ''), icon.headers['content-security-policy']);

  // Only where the secrets exist: adding headers must not merge or drop the two cookies.
  const signOut = await navigate('/api/keystatic/github/logout');
  if (signOut.status !== 503) check('signing out clears both cookies', signOut.headers['set-cookie']?.length === 2, signOut.headers['set-cookie']);
} catch (error) {
  check('test run completed', false, error.stack);
} finally {
  server?.stop();
}

const failed = results.filter((result) => !result.ok);
for (const { name, ok, detail } of results) console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail.slice(0, 500)}`}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
