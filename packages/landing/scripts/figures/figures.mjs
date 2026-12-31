/**
 * The home page's figures, each counted from a public source anyone can check:
 *
 * - downloads: the app's packages on GitHub Releases, plus the CLI on npm. Updates count, so the
 *   page says "downloads" and never "users"; nothing here can tell how many people there are.
 * - stars: the repository's, which the page refreshes in the browser.
 *
 * A source that does not answer keeps its committed value (committed.json), on its own: the others
 * are still read. `node scripts/figures/refresh.mjs` renews the committed values.
 */
import { readFileSync } from "node:fs";

const REPO_API = "https://api.github.com/repos/Prism-Shadow/penguin-harness";
const NPM_API = "https://api.npmjs.org/downloads/point";
const CLI_PACKAGE = "@prismshadow/penguin-cli";
/** The first day npm could have counted a download of the CLI. */
const CLI_SINCE = "2026-07-01";
/** npm answers at most eighteen months at a time and silently shortens a longer range. */
const NPM_WINDOW_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 15_000;
const PAGE = 100;

/** The values a build shows when it cannot read a source: `asOf` is the day they were read. */
export const COMMITTED = JSON.parse(
  readFileSync(new URL("./committed.json", import.meta.url), "utf8"),
);

/**
 * An installable package of the app or the CLI. The rest of a release is not a download of the
 * product: the update feeds and block maps every running app polls, checksums, install scripts,
 * the installer's speed probes, the browser extension and plugin packages.
 */
export function isAppPackage(name) {
  return /^penguin-(desktop-(darwin|win32|linux)-|(darwin|win32|linux)-|universal\.).*(exe|dmg|zip|AppImage|deb|tar\.gz)$/.test(
    name,
  );
}

/** Downloads of the app's packages over all releases, as GitHub's releases API lists them. */
export function countPackageDownloads(releases) {
  return releases
    .flatMap((release) => release.assets)
    .filter((asset) => isAppPackage(asset.name))
    .reduce((sum, asset) => sum + asset.download_count, 0);
}

async function readJson(url, { fetchImpl, headers }) {
  const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** A count from the network: anything but a positive whole number is a source that failed. */
function counted(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`not a count: ${value}`);
  return value;
}

async function readReleaseDownloads(options) {
  const releases = [];
  for (let page = 1; ; page += 1) {
    const batch = await readJson(`${REPO_API}/releases?per_page=${PAGE}&page=${page}`, options);
    releases.push(...batch);
    if (batch.length < PAGE) return counted(countPackageDownloads(releases));
  }
}

async function readNpmDownloads(options, now) {
  const day = (time) => new Date(time).toISOString().slice(0, 10);
  let sum = 0;
  for (let from = Date.parse(CLI_SINCE); from <= now; from += NPM_WINDOW_DAYS * DAY_MS) {
    const to = Math.min(now, from + (NPM_WINDOW_DAYS - 1) * DAY_MS);
    sum += (await readJson(`${NPM_API}/${day(from)}:${day(to)}/${CLI_PACKAGE}`, options)).downloads;
  }
  return counted(sum);
}

async function readStars(options) {
  return counted((await readJson(REPO_API, options)).stargazers_count);
}

/**
 * Reads the network's figures, each falling back to `committed` with a warning. `env.GH_TOKEN`
 * raises GitHub's hourly limit, which a shared CI address would otherwise often have used up; it
 * is sent to GitHub alone.
 */
export async function readFigures({
  env = process.env,
  fetchImpl = fetch,
  committed = COMMITTED,
  now = Date.now(),
  warn = console.warn,
} = {}) {
  const github = {
    fetchImpl,
    headers: {
      Accept: "application/vnd.github+json",
      ...(env.GH_TOKEN ? { Authorization: `Bearer ${env.GH_TOKEN}` } : {}),
    },
  };
  const npm = { fetchImpl, headers: {} };
  const sources = {
    releaseDownloads: () => readReleaseDownloads(github),
    npmDownloads: () => readNpmDownloads(npm, now),
    stars: () => readStars(github),
  };
  const entries = await Promise.all(
    Object.entries(sources).map(async ([key, read]) => {
      try {
        return [key, await read()];
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        warn(
          `[penguin:figures] could not read ${key}: ${reason}; using the committed ${committed[key]} of ${committed.asOf}.`,
        );
        return [key, committed[key]];
      }
    }),
  );
  return Object.fromEntries(entries);
}
