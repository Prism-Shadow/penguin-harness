/**
 * The plugin market's curation document (schema 1): which plugins the maintainers selected, in
 * display order; which of those may lead the selected carousel, in turn order; and the art of the
 * plugins that have any — a raster icon and screenshots with their captions — keyed by npm
 * package name, with an opt-in screenshot cover (`coverShot`, the `src` of one of the entry's
 * screenshots). Picture paths are relative to the document's own directory, the community
 * repository's `assets/plugins/`; the pages resolve them (src/lib/community-assets.ts). A
 * document's legacy `cover` is ignored.
 *
 * The rules are the plugin WebUI package's (plugins/webui/plugin/src/market.ts, `parseMarketDocument`),
 * restated here because a build script cannot import the package's TypeScript: a document that
 * breaks one is not used at all. Where the document comes from is published.mjs.
 *
 * Optional popularity figures remain part of the shared market document. A package the
 * document names that the site doesn't carry is skipped.
 */
import fs from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The repository's root, found by walking up from this module's own URL until a directory that
 * has `pnpm-workspace.yaml`. A fixed hop count breaks when vite bundles the config chain into
 * one temporary file under `.vite-temp/`: `import.meta.url` then names that file, and the three
 * hops that end at the repository root from `scripts/hub/` end at `packages/` from there. The
 * workspace marker is the anchor that holds for the direct run and the bundle alike.
 */
function repoRoot() {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (; ; dir = dirname(dir)) {
    if (fs.existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) {
      throw new Error(`could not locate the repository root above ${import.meta.url}`);
    }
  }
}

/** The document embedded beside the server, copied from the community master at release time. */
export const EMBEDDED_MARKET_DOC = join(
  repoRoot(),
  "plugins",
  "webui",
  "plugin",
  "src",
  "builtin-market.json",
);

const HERO_MAX = 5;
const SELECTED_MAX = 12;
const SCREENSHOTS_MAX = 6;

/** Lower-case, relative, a raster extension; the segment rule below adds no empty, `.` or `..`. */
const PICTURE_PATH = /^[a-z0-9._/-]+\.(?:webp|png|jpg)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** A count the popularity block gives: a whole number, not negative. */
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

/**
 * A market document as the site reads it, or an error naming `source` and the rule it breaks:
 * schema 1; an `updated` date; `hero` and `selected` lists of distinct names within their caps,
 * every hero also selected; `plugins` whose pictures are paths by the rule above, whose tones are
 * `#rrggbb`, whose captions are strings, with at most six screenshots each. An optional
 * `popularity` block is kept when it reads and dropped when it does not, never failing the
 * document (readPopularity). Keys schema 1 does not define are dropped.
 */
export function parseMarketDocument(data, source) {
  const fail = (rule) => {
    throw new Error(`market document from ${source} ${rule}`);
  };
  const picture = (value, at) => {
    if (
      typeof value !== "string" ||
      !PICTURE_PATH.test(value) ||
      value.split("/").some((part) => part === "" || part === "." || part === "..")
    ) {
      fail(`has ${at} that is not a picture path (lower-case, relative, .webp/.png/.jpg)`);
    }
    return value;
  };
  const text = (value, at) =>
    typeof value === "string" ? value : fail(`has ${at} that is not a string`);
  const names = (value, field, max) => {
    if (!Array.isArray(value)) fail(`has no \`${field}\` list`);
    if (value.length > max) fail(`names ${value.length} plugins in \`${field}\`, over ${max}`);
    const seen = new Set();
    for (const name of value) {
      if (typeof name !== "string" || name === "")
        fail(`has a \`${field}\` entry that is not a name`);
      if (seen.has(name)) fail(`names ${name} twice in \`${field}\``);
      seen.add(name);
    }
    return [...seen];
  };

  if (!isRecord(data)) fail("is not a JSON object");
  if (data.schema !== 1)
    fail(`has schema ${JSON.stringify(data.schema)}; this site reads schema 1`);
  if (typeof data.updated !== "string" || !DATE.test(data.updated)) {
    fail("has no `updated` date (YYYY-MM-DD)");
  }
  const selected = names(data.selected, "selected", SELECTED_MAX);
  const hero = names(data.hero, "hero", HERO_MAX);
  if (hero.length === 0) fail("names no plugin in `hero`");
  for (const name of hero) {
    if (!selected.includes(name)) fail(`leads with ${name}, which \`selected\` does not name`);
  }
  if (!isRecord(data.plugins)) fail("has no `plugins` object");

  const plugins = new Map();
  for (const [name, raw] of Object.entries(data.plugins)) {
    const at = `plugins[${JSON.stringify(name)}]`;
    if (name === "") fail("names a plugin with an empty name");
    if (!isRecord(raw)) fail(`has ${at} that is not an object`);
    const entry = {};
    // Backward compatibility: a document may still carry `cover`; it is ignored without a word
    // (a cover is drawn by the page, or is a screenshot `coverShot` names). Remove this note once
    // the community document no longer carries `cover`, at the latest by 1.0
    // (changelog/0.2.22/2026-12-08-backward-compatibility.md).
    if (raw.icon !== undefined) entry.icon = picture(raw.icon, `${at}.icon`);
    if (raw.screenshots !== undefined) {
      if (!Array.isArray(raw.screenshots)) fail(`has ${at}.screenshots that is not a list`);
      if (raw.screenshots.length > SCREENSHOTS_MAX) {
        fail(`has ${raw.screenshots.length} screenshots in ${at}, over ${SCREENSHOTS_MAX}`);
      }
      const shots = raw.screenshots.map((rawShot, i) => {
        const shotAt = `${at}.screenshots[${i}]`;
        if (!isRecord(rawShot)) fail(`has ${shotAt} that is not an object`);
        const shot = { src: picture(rawShot.src, `${shotAt}.src`) };
        if (rawShot.thumb !== undefined) shot.thumb = picture(rawShot.thumb, `${shotAt}.thumb`);
        if (rawShot.caption !== undefined)
          shot.caption = text(rawShot.caption, `${shotAt}.caption`);
        if (rawShot.captionZh !== undefined) {
          shot.captionZh = text(rawShot.captionZh, `${shotAt}.captionZh`);
        }
        return shot;
      });
      if (shots.length > 0) entry.screenshots = shots;
    }
    // The opt-in screenshot cover: one of the entry's own screenshots, named by its `src`.
    if (raw.coverShot !== undefined) {
      const shot = entry.screenshots?.find((s) => s.src === raw.coverShot);
      if (shot === undefined) fail(`has ${at}.coverShot that names none of its screenshots`);
      entry.coverShot = {
        src: shot.src,
        ...(shot.thumb !== undefined ? { thumb: shot.thumb } : {}),
      };
    }
    plugins.set(name, entry);
  }
  return { hero, selected, plugins, popularity: readPopularity(data.popularity) };
}

/**
 * The document's `popularity` block as its `source` and `items`, package name →
 * `{ installs, weekly }`, or undefined when it has none or one that does not read: `source`
 * "placeholder" or "live", a `generatedAt` date, and
 * `items` by package name, each whole, non-negative counts with `weekly` at most `installs`.
 * Lenient where the rest is strict, as on the server: a block that breaks a rule is dropped whole
 * and the document still stands. The numbers published today are placeholders (`source:
 * "placeholder"`), to be replaced by a real install count with `source: "live"`.
 */
function readPopularity(block) {
  if (!isRecord(block) || (block.source !== "placeholder" && block.source !== "live")) {
    return undefined;
  }
  if (typeof block.generatedAt !== "string" || !DATE.test(block.generatedAt)) return undefined;
  if (!isRecord(block.items)) return undefined;
  const items = new Map();
  for (const [name, item] of Object.entries(block.items)) {
    if (name === "" || !isRecord(item)) return undefined;
    const { installs, weekly } = item;
    if (!isCount(installs) || !isCount(weekly) || weekly > installs) return undefined;
    items.set(name, { installs, weekly });
  }
  return { source: block.source, items };
}

/**
 * The curation as the pages use it, over the plugins the site lists (`packageName` → `id`):
 * `market` names the selected plugins and the carousel's leads by id — the ids the pages route
 * by — in the document's order, keeping only those listed; `artOf` answers a plugin's
 * `{ icon?, screenshots?, coverShot? }` by id, and `popularityOf` its `{ installs, weekly }` or
 * undefined. `market.popularitySource` says where the counts come from ("placeholder" or "live")
 * when the document carries any. Without a document nothing is selected, dressed or counted.
 */
export function marketFor(doc, plugins) {
  const idOf = new Map(plugins.map((plugin) => [plugin.packageName, plugin.id]));
  const ids = (list) => list.map((name) => idOf.get(name)).filter((id) => id !== undefined);
  const art = new Map();
  for (const [name, entry] of doc?.plugins ?? []) {
    const id = idOf.get(name);
    if (id !== undefined) art.set(id, entry);
  }
  const counts = new Map();
  for (const [name, item] of doc?.popularity?.items ?? []) {
    const id = idOf.get(name);
    if (id !== undefined) counts.set(id, item);
  }
  return {
    market: {
      hero: ids(doc?.hero ?? []),
      selected: ids(doc?.selected ?? []),
      ...(doc?.popularity !== undefined ? { popularitySource: doc.popularity.source } : {}),
    },
    artOf: (id) => art.get(id) ?? {},
    popularityOf: (id) => counts.get(id),
  };
}
