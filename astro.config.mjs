import { defineConfig, sessionDrivers } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { unified } from '@astrojs/markdown-remark';
import react from '@astrojs/react';
import starlight from '@astrojs/starlight';
import keystatic from '@keystatic/astro';
import contentGuard from './integrations/content-guard.mjs';
import mdxComponents from './integrations/mdx-components.mjs';
import { GITHUB_REPO, KEYSTATIC_GITHUB_APP_SLUG, PACKAGE_COMPONENTS, SECTIONS, SITE_URL } from './site.config.mjs';

// `astro dev` runs on Node, without the adapter: there the Keystatic admin edits the files on
// disk, which needs a real filesystem. Builds use the Cloudflare adapter; the admin they contain
// works through GitHub instead (see keystatic.config.ts).
const isDev = process.argv.includes('dev');

// Keystatic reads the slug of its GitHub App from this variable when the admin is bundled.
// It is kept in site.config.mjs rather than in an untracked .env file so that every build has
// it, including the ones Cloudflare runs.
if (KEYSTATIC_GITHUB_APP_SLUG) process.env.PUBLIC_KEYSTATIC_GITHUB_APP_SLUG = KEYSTATIC_GITHUB_APP_SLUG;

const GOOGLE_FONTS =
	'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;1,400;1,700&family=Space+Grotesk:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap';

// https://astro.build/config
export default defineConfig({
	site: SITE_URL || undefined,
	// Astro 7 reads Markdown with Sätteri unless told otherwise. The site stays on remark: the
	// component auto-imports are a remark plugin, and the content guard is built on the same parser,
	// so that it reads a page the way the build does (see integrations/).
	markdown: { processor: unified() },
	// Astro 7's default ('jsx') drops the line breaks between elements, which can run words together.
	compressHTML: true,
	// Scoped styles add no specificity, and a parent's scope travels with the `class` it hands a child.
	// The components are written for that. Starlight set this itself until 0.43.
	scopedStyleStrategy: 'where',
	// Nothing here uses Astro sessions (the admin keeps its sign-in in cookies). Naming a driver
	// stops the adapter from defaulting to a Cloudflare KV store that would have to be created.
	session: { driver: sessionDrivers.memory() },
	vite: {
		// The Workers build pre-bundles server dependencies, a step that could not resolve the
		// virtual module Keystatic's routes import the config through. Left out of pre-bundling,
		// the package goes through Vite's own plugins, which can.
		optimizeDeps: { exclude: isDev ? [] : ['@keystatic/astro'] },
		// Vite 8 raised its default browser targets, which drops `-webkit-backdrop-filter` and writes media
		// queries Safari 16.0 cannot read. These are the targets the CSS was built for before (Vite 7's).
		build: { cssTarget: ['chrome107', 'edge107', 'firefox104', 'safari16'] },
		plugins: [
			{
				// The home page takes Starlight's cards from the barrel file that also holds Tabs, Steps and
				// FileTree, and those use Sätteri, so it lands in the Worker's module graph. Sätteri's
				// WebAssembly build is not installed, and the Worker renders no content (every page is
				// prerendered), so the import is left unresolved instead of stopping the build.
				name: 'satteri-wasm-external',
				enforce: 'pre',
				resolveId: (id) => (id === '@bruits/satteri-wasm32-wasi' ? { id, external: true } : undefined),
			},
		],
	},
	// Every page is prerendered to static HTML (Astro's default `output: 'static'`). The adapter lets
	// individual routes opt out with `export const prerender = false` and run on Cloudflare Workers:
	// the Keystatic admin and its API, and src/pages/api/preview.ts.
	adapter: isDev
		? undefined
		: cloudflare({
				// Optimise images at build time; nothing here needs Cloudflare's runtime image service.
				imageService: 'compile',
				// Prerender in Node, as a plain static build would: Starlight's build-time dependencies
				// (expressive-code, postcss) need Node APIs that the default `workerd` prerenderer lacks.
				prerenderEnvironment: 'node',
			}),
	integrations: [
		starlight({
			title: 'The Complete Pianist',
			components: {
				Head: './src/components/overrides/Head.astro',
				EditLink: './src/components/overrides/EditLink.astro',
			},
			customCss: [
				'./src/styles/custom.css',
			],
			// Adds the section titles that components render to each page's "On this page" list.
			routeMiddleware: './src/routeData.ts',
			social: [
				{ icon: 'github', label: 'GitHub', href: `https://github.com/${GITHUB_REPO}` }
			],
			head: [
				// Bypasses Dark Reader extension to prevent theme-switching conflicts
				{ tag: 'meta', attrs: { name: 'darkreader-lock' } },
				// The logo is public/favicon.svg (Starlight links it by default); these are its
				// fallbacks for clients that don't take SVG icons.
				{ tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '32x32' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
				// Web fonts: linked here (not @import-ed from CSS) so the browser discovers them immediately
				{ tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
				{ tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: true } },
				{ tag: 'link', attrs: { rel: 'stylesheet', href: GOOGLE_FONTS } },
			],
			// Each group lists the pages of one folder in src/content/docs/. A page's place and
			// name come from its own frontmatter (`sidebar.order`, `sidebar.label`), so a page
			// created in Keystatic shows up here without touching this file.
			sidebar: [
				{ label: 'Home', link: '/' },
				...SECTIONS.map(({ label, directory }) => ({ label, items: [{ autogenerate: { directory } }] })),
			],
		}),
		mdxComponents({ external: PACKAGE_COMPONENTS }),
		// Stops the build when a content page would run code, inject HTML or link to a script.
		contentGuard({ external: PACKAGE_COMPONENTS }),
		// The admin is a React app; nothing else on the site uses React.
		react(),
		keystatic(),
	],
});
