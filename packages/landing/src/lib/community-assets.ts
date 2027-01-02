/**
 * Heavy marketing media lives in the `assets/` directory of the sibling
 * `penguin-harness-community` repo rather than in this one, so that assets only the landing
 * site ever renders stay out of the clone of everyone who builds the product. Served by
 * raw.githubusercontent with `access-control-allow-origin: *` and a 5-minute cache; a GitHub
 * outage degrades the site to missing media, which is the accepted trade for not carrying the
 * bytes here.
 *
 * Pure and import-free, so the page, the tests and the scripts that fetch or stand in for the
 * blog's pictures (scripts/blog-image-sizes.mjs, scripts/check-post-jumps.mjs, run by Node
 * straight from this file) all read the one place the media is hosted.
 */
const COMMUNITY_ASSETS =
  "https://github.com/Prism-Shadow/penguin-harness-community/raw/refs/heads/main/assets";

/**
 * Blog images: a few hundred KB per post, forever, since a published post's screenshots
 * are never deleted — the one asset class whose growth is unbounded in the number of posts
 * written. Hosting them in the community repo keeps that growth out of this history.
 *
 * The post Markdown deliberately does *not* spell these URLs out. Bodies keep writing the
 * portable `/blog-assets/<name>` path (both `![alt](…)` and the raw `<img src="…">` tags
 * some posts use), and the renderer resolves it here at render time — see the `img`
 * adapter in src/pages/blog-post.tsx. One source of truth for where the images are hosted,
 * Markdown that stays readable and diffable, and moving the host again is a one-line
 * change instead of a sweep over every post.
 */
export const blogAssetUrl = (name: string): string => `${COMMUNITY_ASSETS}/blog-assets/${name}`;

/**
 * The plugin market's pictures: each plugin's screenshots (one of which it may wear as its
 * cover), their thumbnails and, for a plugin this repository does not bundle, its icon. They sit beside the market document in
 * `assets/plugins/`, which names them by paths relative to that folder (scripts/hub/market.mjs).
 */
export const pluginAssetUrl = (path: string): string => `${COMMUNITY_ASSETS}/plugins/${path}`;

/**
 * The films of the app on the home page (home-films.ts), some hundred KB each. A build fetches
 * them from one commit, so a new take there changes no page before it is pinned here.
 */
export const homeFilmUrl = (commit: string, name: string): string =>
  `${COMMUNITY_ASSETS.replace("/refs/heads/main/", `/${commit}/`)}/videos/home/${name}`;
