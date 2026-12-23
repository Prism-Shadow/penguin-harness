/**
 * The feed the real electron-updater asks (src/updater.ts), for an app on a release and for one
 * on a release candidate, with GitHub and the mirror answered from a list of published releases.
 *
 * - An app on a release asks for GitHub's latest release and is offered no candidate.
 * - An app on a candidate is offered the next candidate, and the release once that is out.
 * - When the release list cannot be read, an app on a candidate is still offered a newer release,
 *   and never an older one.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { AppAdapter } from "electron-updater/out/AppAdapter.js";

const REPO = "https://github.com/Prism-Shadow/penguin-harness";
const LIST = "https://api.github.com/repos/Prism-Shadow/penguin-harness/releases?per_page=20";

const edge = vi.hoisted(() => ({
  version: "0.0.0",
  updater: null as unknown as import("electron-updater").AppUpdater,
  fetch: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { isPackaged: true, getVersion: () => edge.version },
  dialog: { showMessageBox: vi.fn(async () => ({ response: 1 })) },
  net: { fetch: edge.fetch },
  shell: { openExternal: vi.fn() },
}));
vi.mock("electron-updater", async () => {
  const { AppUpdater } = await import("electron-updater/out/AppUpdater.js");
  const { NsisUpdater } = await import("electron-updater/out/NsisUpdater.js");
  return {
    default: {
      get autoUpdater() {
        return edge.updater;
      },
      AppUpdater,
      NsisUpdater,
    },
  };
});

const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** GitHub as it answers with `tags` published, newest first; `list` false: the API is out. */
function github(tags: string[], list: boolean) {
  const releases = tags.map((tag) => ({ tag_name: tag, prerelease: tag.includes("-rc.") }));
  const latest = releases.find((r) => !r.prerelease)!.tag_name;
  const entries = tags.map(
    (t) => `<entry><link href="${REPO}/releases/tag/${t}"/><title>${t}</title></entry>`,
  );
  const asked: string[] = [];
  const answer = (url: string): string | null => {
    asked.push(url);
    if (url === LIST) return list ? JSON.stringify(releases) : null;
    if (url === `${REPO}/releases.atom`) return `<feed>${entries.join("")}</feed>`;
    if (url === `${REPO}/releases/latest`) return JSON.stringify({ tag_name: latest });
    const asset = /\/releases\/download\/v([^/]+)\/latest[^/]*\.yml/.exec(url);
    return asset && tags.includes(`v${asset[1]}`)
      ? `version: ${asset[1]}\nfiles:\n  - url: app.zip\n    sha512: AAAA\n    size: 1\npath: app.zip\nsha512: AAAA\n`
      : null;
  };
  return { asked, answer };
}

/** What a packaged app at `version` is offered on the GitHub source; null for nothing. */
async function offered(version: string, tags: string[], list = true) {
  const { AppUpdater } = await import("electron-updater/out/AppUpdater.js");
  const { ElectronHttpExecutor } = await import("electron-updater/out/electronHttpExecutor.js");
  const dir = await mkdtemp(path.join(os.tmpdir(), "penguin-candidate-"));
  dirs.push(dir);
  const config = path.join(dir, "app-update.yml");
  await writeFile(config, "provider: github\nowner: Prism-Shadow\nrepo: penguin-harness\n");
  const app: AppAdapter = {
    version,
    name: "TestHarness",
    isPackaged: true,
    appUpdateConfigPath: config,
    userDataPath: dir,
    baseCachePath: dir,
    whenReady: async () => {},
    quit() {},
    relaunch() {},
    onQuit() {},
  };
  class TestUpdater extends AppUpdater {
    constructor() {
      super(null, app);
    }
    protected doDownloadUpdate(): Promise<string[]> {
      return Promise.resolve([]);
    }
    quitAndInstall(): void {}
  }
  const updater = new TestUpdater();
  const executor = new ElectronHttpExecutor();
  Object.assign(updater, { httpExecutor: executor });
  const { asked, answer } = github(tags, list);
  vi.spyOn(executor, "request").mockImplementation(async (options) => {
    const body = answer(`https://${options.hostname}${options.path}`.replace(/\?noCache=.*$/, ""));
    if (body === null) throw new Error("HttpError: 404");
    return body;
  });
  edge.fetch.mockReset().mockImplementation(async (url: string) => {
    const body = answer(url);
    return new Response(body ?? "missing", { status: body === null ? 404 : 200 });
  });
  edge.version = version;
  edge.updater = updater;
  vi.resetModules();
  vi.stubEnv("PENGUIN_UPDATE_SOURCE", "github");
  vi.stubEnv("PENGUIN_UPDATE_FEED_URL", "");
  vi.stubEnv("APPIMAGE", "/tmp/PenguinHarness.AppImage");
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const found = new Promise<string | null>((resolve) => {
    updater.on("update-available", (info) => resolve(info.version));
    updater.on("update-not-available", () => resolve(null));
    updater.on("error", (error) => resolve(`error: ${error.message}`));
  });
  const api = await import("../src/updater.js");
  api.initUpdater(() => null);
  await api.checkForUpdatesManually();
  return { version: await found, asked };
}

// On Windows the shell builds its own updater (src/windows-updater.ts) around the same two
// settings; the provider is the library's on every platform.
const run = it.skipIf(process.platform === "win32");

run("a release is offered the newest release and never hears of a candidate", async () => {
  const upToDate = await offered("0.2.24", ["v0.3.0-rc.1", "v0.2.24"]);
  expect(upToDate.version).toBeNull();
  expect(upToDate.asked).not.toContain(LIST);
  expect((await offered("0.2.23", ["v0.3.0-rc.1", "v0.2.24"])).version).toBe("0.2.24");
});

run("a candidate is offered the next one, and the release that ends them", async () => {
  expect((await offered("0.3.0-rc.1", ["v0.3.0-rc.2", "v0.2.24"])).version).toBe("0.3.0-rc.2");
  expect((await offered("0.3.0-rc.2", ["v0.3.0", "v0.3.0-rc.2"])).version).toBe("0.3.0");
  expect((await offered("0.3.0-rc.2", ["v0.3.0-rc.2", "v0.2.24"])).version).toBeNull();
});

run(
  "a candidate that cannot read the list still finds a newer release, and no older one",
  async () => {
    expect((await offered("0.3.0-rc.2", ["v0.3.0", "v0.3.0-rc.2"], false)).version).toBe("0.3.0");
    expect((await offered("0.3.0-rc.2", ["v0.3.0-rc.2", "v0.2.24"], false)).version).toBeNull();
  },
);
