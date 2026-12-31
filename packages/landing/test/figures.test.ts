/**
 * The home page's figures: what counts as a download, what a build shows when a source is silent,
 * and how a figure is counted up.
 *
 * - Given a release with everything a release carries, when its downloads are counted, then only
 *   the installable packages of the app and the CLI add up: not the update feeds, block maps,
 *   checksums, scripts, speed probes, the browser extension or a plugin's archive.
 * - Given releases on more than one page and a CLI older than npm's longest range, when the figures
 *   are read, then every page and every range is counted, and the token goes to GitHub alone.
 * - Given one source that fails, or answers something that is not a count, when the figures are
 *   read, then that figure is the committed one, with a warning, and the others are fresh.
 * - Given a figure, when it is counted up, then it starts at 1, never goes back, and ends on the
 *   exact figure.
 */
import { describe, expect, it, vi } from "vitest";
import { countPackageDownloads, readFigures } from "../scripts/figures/figures.mjs";
import { readingAt } from "../src/sections/numbers/count";

const COMMITTED = {
  asOf: "2026-01-01",
  releaseDownloads: 11,
  npmDownloads: 22,
  stars: 33,
  plugins: 44,
};
const NOW = Date.parse("2028-01-15");

const asset = (name: string, download_count: number) => ({ name, download_count });
const releases = (count: number) =>
  Array.from({ length: count }, () => ({ assets: [asset("penguin-linux-x64.tar.gz", 1)] }));

/** GitHub and npm as they answer: `failing` names a part of the address that is down. */
function network(failing?: string, stars: unknown = 500) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = async (url: string, init?: { headers?: Record<string, string> }) => {
    asked.push({ url, headers: init?.headers ?? {} });
    if (failing && url.includes(failing)) return new Response("", { status: 503 });
    if (url.includes("api.npmjs.org")) return Response.json({ downloads: 7 });
    if (url.includes("/releases")) return Response.json(releases(url.endsWith("page=1") ? 100 : 3));
    return Response.json({ stargazers_count: stars });
  };
  return { asked, fetchImpl };
}

describe("counting a release's downloads", () => {
  it("counts the packages of the app and the CLI", () => {
    const packages = [
      "penguin-desktop-win32-x64.exe",
      "penguin-desktop-darwin-arm64.dmg",
      "penguin-desktop-darwin-x64.zip",
      "penguin-desktop-linux-x86_64.AppImage",
      "penguin-desktop-linux-amd64.deb",
      "penguin-linux-arm64.tar.gz",
      "penguin-win32-x64-offline.zip",
      "penguin-universal.tar.gz",
    ];
    expect(countPackageDownloads([{ assets: packages.map((name) => asset(name, 10)) }])).toBe(80);
  });

  it("leaves out everything else a release carries", () => {
    const others = [
      "probe-1m.bin",
      "latest-linux.yml",
      "penguin-desktop-darwin-arm64.zip.blockmap",
      "penguin-darwin-arm64.tar.gz.sha256",
      "SHA256SUMS.desktop",
      "install.sh",
      "install.ps1",
      "release-download-manifest.tsv",
      "agent-state-git-sources.tar",
      "penguin-browser-extension-0.2.23.zip",
      "prismshadow-penguin-runtime-node-linux-x64-24.18.0.tgz",
    ];
    expect(countPackageDownloads([{ assets: others.map((name) => asset(name, 10)) }])).toBe(0);
  });
});

describe("reading the figures", () => {
  it("counts every page of releases and every range of npm", async () => {
    const { asked, fetchImpl } = network();
    const figures = await readFigures({
      env: { GH_TOKEN: "test-token" },
      fetchImpl,
      committed: COMMITTED,
      now: NOW,
    });
    expect(figures).toEqual({ releaseDownloads: 103, npmDownloads: 14, stars: 500 });
    for (const { url, headers } of asked)
      expect("Authorization" in headers).toBe(new URL(url).host === "api.github.com");
  });

  it.each([
    ["GitHub's releases", "/releases", { releaseDownloads: 11, npmDownloads: 14, stars: 500 }],
    ["npm", "api.npmjs.org", { releaseDownloads: 103, npmDownloads: 22, stars: 500 }],
  ])("keeps the committed figure while %s is down", async (_, failing, expected) => {
    const { fetchImpl } = network(failing);
    const warn = vi.fn();
    expect(await readFigures({ env: {}, fetchImpl, committed: COMMITTED, now: NOW, warn })).toEqual(
      expected,
    );
    expect(warn).toHaveBeenCalledOnce();
  });

  it("does not take an answer that is not a count", async () => {
    const { fetchImpl } = network(undefined, "many");
    const figures = await readFigures({
      env: {},
      fetchImpl,
      committed: COMMITTED,
      now: NOW,
      warn: () => {},
    });
    expect(figures.stars).toBe(33);
  });
});

describe("counting up", () => {
  it("runs from 1 to the exact figure and never goes back", () => {
    const seen = Array.from({ length: 121 }, (_, frame) => readingAt({ to: 28463 }, frame / 120));
    const values = seen.map((reading) => Number(reading.replaceAll(",", "")));
    expect(seen[0]).toBe("1");
    expect(seen.at(-1)).toBe("28,463");
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });

  it("marks a floor only once it has got there", () => {
    expect(readingAt({ to: 1000, atLeast: true }, 0.5)).toMatch(/^\d+$/);
    expect(readingAt({ to: 1000, atLeast: true }, 1)).toBe("1000+");
  });
});
