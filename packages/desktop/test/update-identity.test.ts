/**
 * What the updater tells a server about the installation (src/update-identity.ts), with
 * electron-updater's own updater and real HTTP; only Electron's network stack is replaced, by
 * Node's.
 *
 * - Given two installations, one of them still holding the random id an earlier version made,
 *   both send the same id with every request of an update: the metadata, the package, and what a
 *   redirect to another server leads to.
 * - Neither holds a random id on disk afterwards.
 * - Given a data folder that cannot be written, what is sent is the same.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import electronUpdater from "electron-updater";
import { ElectronHttpExecutor } from "electron-updater/out/electronHttpExecutor.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { shareInstallId } from "../src/update-identity.js";

const OLD_ID = "0b0e6a4c-7c1d-5c7e-9a55-5d2f7b1f9e11";

/** The library's HTTP side over Node's client; Node reports a redirect as a plain response, which its base class follows. */
class NodeHttpExecutor extends ElectronHttpExecutor {
  override createRequest(options: unknown, callback: (response: unknown) => void): never {
    return http.request(options as http.RequestOptions, callback) as never;
  }
  override addRedirectHandlers(): void {}
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
  vi.unstubAllEnvs();
});

async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A feed whose package lives on a second server, the way a GitHub Release answers. */
async function feed() {
  const sent: Array<{ path: string; id: unknown }> = [];
  const note = (req: http.IncomingMessage) =>
    sent.push({
      path: new URL(req.url!, "http://feed").pathname,
      id: req.headers["x-user-staging-id"],
    });
  const bytes = Buffer.from("the next release");
  const sha512 = createHash("sha512").update(bytes).digest("base64");
  const assets = await serve((req, res) => {
    note(req);
    res.end(bytes);
  });
  const url = await serve((req, res) => {
    note(req);
    if (req.url!.includes(".yml")) {
      res.end(
        `version: 99.0.0\nfiles:\n  - url: app.AppImage\n    sha512: ${sha512}\n    size: ${bytes.length}\npath: app.AppImage\nsha512: ${sha512}\n`,
      );
      return;
    }
    res.writeHead(302, { location: `${assets}/stored.AppImage` }).end();
  });
  return { url, sent };
}

/** One installation: its own data folder, updating from the feed. */
async function update(url: string, prepare: (userData: string) => void = () => undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-update-identity-"));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  const userData = path.join(root, "userData");
  fs.mkdirSync(userData);
  fs.writeFileSync(path.join(root, "current.AppImage"), "the running release");
  vi.stubEnv("APPIMAGE", path.join(root, "current.AppImage"));
  fs.writeFileSync(
    path.join(root, "app-update.yml"),
    `provider: generic\nurl: ${url}\nupdaterCacheDirName: cache\n`,
  );
  prepare(userData);
  const updater = new electronUpdater.AppImageUpdater(null, {
    version: "0.2.23",
    name: "TestHarness",
    isPackaged: true,
    appUpdateConfigPath: path.join(root, "app-update.yml"),
    userDataPath: userData,
    baseCachePath: root,
    whenReady: async () => undefined,
    quit: () => undefined,
    relaunch: () => undefined,
    onQuit: () => undefined,
  } as never);
  Object.assign(updater, { httpExecutor: new NodeHttpExecutor() });
  updater.logger = null;
  updater.autoDownload = false;
  updater.disableDifferentialDownload = true;
  updater.on("error", () => undefined);

  const logged: string[] = [];
  shareInstallId(updater, userData, (line) => logged.push(line));
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  return { userData, logged };
}

describe("what an update request says about the installation", () => {
  it("is the same for a fresh installation and for one that had an id of its own", async () => {
    const { url, sent } = await feed();
    const fresh = await update(url);
    const old = await update(url, (dir) => fs.writeFileSync(path.join(dir, ".updaterId"), OLD_ID));

    const paths = sent.map((request) => request.path);
    expect(paths.filter((p) => p.endsWith(".yml"))).toHaveLength(2);
    expect(paths.filter((p) => p === "/app.AppImage")).toHaveLength(2);
    expect(paths.filter((p) => p === "/stored.AppImage")).toHaveLength(2);
    const ids = new Set(sent.map((request) => request.id));
    expect(ids.size).toBe(1);
    expect(ids).not.toContain(OLD_ID);

    const [a, b] = [fresh, old].map(({ userData }) =>
      fs.readFileSync(path.join(userData, ".updaterId"), "utf8"),
    );
    expect(a).toBe(b);
    expect(a).not.toBe(OLD_ID);
  });

  it("is the same when the data folder refuses the id file", async () => {
    const { url, sent } = await feed();
    await update(url);
    // A folder in the file's place: it can be neither read nor written as a file.
    const { logged } = await update(url, (dir) => fs.mkdirSync(path.join(dir, ".updaterId")));
    expect(new Set(sent.map((request) => request.id)).size).toBe(1);
    expect(logged).toHaveLength(1);
  });
});
