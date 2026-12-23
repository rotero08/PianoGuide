// src/middleware.ts
//
// Works on what the Worker itself answers on a built site (the admin, its API and /api/preview):
//
//   - Adds the security headers that public/_headers gives the static files. Cloudflare applies
//     that file to files only, so the two lists must be the same (tests/routes.mjs compares them).
//   - Answers for the admin where it has no credentials. It signs people in through a GitHub App,
//     whose credentials are secrets of the Worker (KEYSTATIC_GITHUB_CLIENT_ID,
//     KEYSTATIC_GITHUB_CLIENT_SECRET, KEYSTATIC_SECRET). Where they are missing, which is the case
//     on every branch preview, Keystatic's own routes fail with a bare error.

import { getSecret } from 'astro:env/server';
import { defineMiddleware } from 'astro:middleware';
import { GITHUB_REPO } from '../site.config.mjs';
import { notice } from './utils/notice';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  // No `script-src`: the pages have inline scripts. `script-src-attr` still stops `onerror=` and
  // the other handler attributes, which nothing here uses.
  'Content-Security-Policy': "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; script-src-attr 'none'",
};

function secure(response: Response): Response {
  const set = (target: Response) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) target.headers.set(name, value);
    return target;
  };
  try {
    return set(response);
  } catch {
    // The headers of some responses (Response.redirect, fetch) are read-only.
    return set(new Response(response.body, response));
  }
}

/** Keystatic fails without all three, and requires 32 characters of KEYSTATIC_SECRET. */
const hasCredentials = () => !!getSecret('KEYSTATIC_GITHUB_CLIENT_ID') && !!getSecret('KEYSTATIC_GITHUB_CLIENT_SECRET') && (getSecret('KEYSTATIC_SECRET')?.length ?? 0) >= 32;

const editorUnavailable = () =>
  notice(
    503,
    'The editor is not available here',
    [
      'Editing has not been set up at this address. If this is a preview of a branch, open the editor on the live site instead.',
      'Maintainers: this Worker needs all three secrets of the GitHub App the editor signs in with, and KEYSTATIC_SECRET must be at least 32 characters long.',
    ],
    [
      { text: 'Back to the site', href: '/' },
      { text: 'Repository', href: `https://github.com/${GITHUB_REPO}` },
    ],
  );

export const onRequest = defineMiddleware(async (context, next) => {
  // Pages are prerendered; only the on-demand routes of a built site are of interest. On the
  // dev server Keystatic handles missing credentials itself, with its setup screen.
  if (context.isPrerendered || import.meta.env.DEV) return next();

  const isAdmin = /^\/(api\/)?keystatic(\/|$)/.test(context.url.pathname);
  return secure(isAdmin && !hasCredentials() ? editorUnavailable() : await next());
});
