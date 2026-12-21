/**
 * HmrHost mechanism tests that don't fit the seam's own file: the single-flight first
 * boot, "code persists across a restart, state does not" (see host.ts's module doc),
 * a bundle missing `context` being rejected the same way a missing `hotPlatform` is,
 * the durability flag an upgrade's HTTP response carries, and the provenance a push
 * commits alongside the version it describes.
 */
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import * as tar from "tar";
import { layCarriedStore } from "@prismshadow/penguin-library-bootstrap/carried-store";
import { HmrHost, HMR_MANIFEST_UPGRADE_CONTENT_TYPE } from "@prismshadow/penguin-hmr";
import { bootAppDeps, createApp } from "../src/app.js";
import type { ServerBoot } from "../src/app.js";
import { unpackedAssetsDir } from "../src/hmr/asset-archives.js";
import type { PlatformApi } from "../src/hmr/platform.js";
import { packagedPlatform } from "../src/hmr/platform.js";
import { readHarnessInfo } from "../src/hmr/manifest.js";
import { writePushedBuild } from "../src/hmr/pushed-build.js";
import {
  apiClient,
  createTestApp,
  flattenForTests,
  loginAdmin,
  makeTempRoot,
  removeTempRoot,
  replacementsFor,
  testConfig,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** Minimal but content-distinguishable platform bundle, inline (see hmr-http-seam.test.ts). */
function platformServing(paths: string[], id: string): string {
  return `
const anySchema = {
  strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "info"],
  children: {},
  migrations: {},
};
const SERVED = ${JSON.stringify(paths)};
const impl = {
  create(ctx, context) {
    return {
      park: () => context,
      info: () => ({ impl: ${JSON.stringify(id)} }),
      http(request) {
        const { pathname } = new URL(request.url);
        // The upgrade channel every generation must carry (admitsUpgradeRoute): the mechanism's endpoint, claimed.
        if (pathname.startsWith("/api/hmr/")) return ctx.resources.claim("platform.hmrControl").endpoint(request);
        if (!SERVED.includes(pathname)) return null;
        return new Response(JSON.stringify({ servedBy: ${JSON.stringify(id)}, pathname }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    };
  },
};
export const hotPlatform = { id: ${JSON.stringify(id)}, iface, impl, context: {} };
`;
}

/**
 * A platform whose context carries one number, mutable at runtime through
 * `POST /api/demo/bump` (in memory only — nothing here ever touches disk itself). Used
 * to tell "the swap's live (migrated-forward) state" apart from "the bundle's own
 * initial context": a live push carries the PRIOR instance's doc forward through
 * migration (kernel/upgrade.ts) — it never resets to this bundle's `context` — so the
 * schema below marks any doc that didn't already look like this shape with a sentinel
 * (-1), distinguishable from both the bundle's declared initial value and anything a
 * live mutation could produce. A restart, never a live push, is what boots fresh
 * against `context`.
 */
function platformWithState(id: string, initialN: number): string {
  return `
const anySchema = {
  strictParse: (doc) => ({
    ok: true,
    value: doc && typeof doc.n === "number" ? doc : { n: -1 },
  }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "info"],
  children: {},
  migrations: {},
};
const impl = {
  create(ctx, context) {
    return {
      park: () => context,
      info: () => ({ impl: ${JSON.stringify(id)}, n: context.n }),
      http(request) {
        const { pathname } = new URL(request.url);
        // The upgrade channel every generation must carry (admitsUpgradeRoute): the mechanism's endpoint, claimed.
        if (pathname.startsWith("/api/hmr/")) return ctx.resources.claim("platform.hmrControl").endpoint(request);
        if (pathname !== "/api/demo/bump") return null;
        context.n += 1;
        return new Response(JSON.stringify({ n: context.n }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    };
  },
};
export const hotPlatform = { id: ${JSON.stringify(id)}, iface, impl, context: { n: ${initialN} } };
`;
}

/** Same shape as platformServing, except its export has no `context` at all. */
function platformMissingContext(id: string): string {
  return `
const anySchema = {
  strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "info"],
  children: {},
  migrations: {},
};
const impl = {
  create(ctx, context) {
    return { park: () => context, info: () => ({ impl: ${JSON.stringify(id)} }) };
  },
};
export const hotPlatform = { id: ${JSON.stringify(id)}, iface, impl };
`;
}

const MINIMAL_CLI = "export async function cli(argv) { return 0; }\n";
const MINIMAL_WEB = { "index.html": Buffer.from("<html>host</html>").toString("base64") };

async function pushPlatform(app: Hono<AppEnv>, cookie: string, platform: string) {
  const gz = zlib.gzipSync(
    Buffer.from(JSON.stringify({ platform, cli: MINIMAL_CLI, web: { files: MINIMAL_WEB } })),
  );
  return app.request("/api/hmr/upgrade", {
    method: "POST",
    headers: { cookie, "content-type": "application/gzip" },
    body: gz,
  });
}

describe("HmrHost.ensure(): single-flight first boot", () => {
  let t: TestApp | undefined;
  let freshRoot: string | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    if (freshRoot) await removeTempRoot(freshRoot);
    t = undefined;
    freshRoot = undefined;
  });

  it("refuses to restore a web version without index.html, and says so", async () => {
    // A push is held to "the web dist has an index.html"; a restart restoring the same
    // artifact was not, so a store file damaged after the push came back as a version
    // that 404s on every page with nothing in the log. The restore now fails the same
    // way a bad push does: a warning naming the file, and the packaged default served.
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    expect(
      (await pushPlatform(t.app, cookie, platformServing(["/api/demo/x"], "webless"))).status,
    ).toBe(200);
    const root = t.root;
    freshRoot = root;
    t.deps.hmr.dispose();
    t.deps.channels.dispose();
    t.deps.db.close();
    t = undefined;

    const webDir = path.join(root, "hmr", "store", "web");
    const [webz] = (await fs.readdir(webDir)).filter((name) => name.endsWith(".webz"));
    if (webz === undefined) throw new Error("push left no .webz in the store");
    await fs.writeFile(
      path.join(webDir, webz),
      zlib.gzipSync(Buffer.from(JSON.stringify({ files: { "app.js": "Lw==" } }))),
    );

    const warnings: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      warnings.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    const fresh = new HmrHost<PlatformApi>(root, packagedPlatform);
    try {
      // Restore refused, the host goes on to boot the packaged default — which this bare
      // host cannot (it publishes no runtime resources). That rejection is the fixture's,
      // and it comes after the refusal under test has already been logged.
      await fresh.ensure().catch(() => undefined);
      expect(fresh.resolveWebSource()).toBeNull();
      expect(warnings.join("")).toMatch(/failed to restore.*has no index\.html/s);
    } finally {
      spy.mockRestore();
      fresh.dispose();
    }
  });

  it("concurrent ensure() calls on a fresh host share one init and all resolve to the restored (pushed) instance", async () => {
    // Push a version and let it persist, then tear down that host WITHOUT touching the
    // root directory — simulating a restart of the same data root.
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const push = await pushPlatform(t.app, cookie, platformServing(["/api/demo/ping"], "pushed"));
    expect(push.status).toBe(200);
    expect(((await push.json()) as { persisted: boolean }).persisted).toBe(true);

    const root = t.root;
    freshRoot = root;
    t.deps.hmr.dispose();
    t.deps.channels.dispose();
    t.deps.db.close();
    t = undefined; // already torn down by hand; skip the normal cleanup() (it would rm(root))

    // A brand-new HmrHost over the SAME root: nothing has called ensure() yet.
    const fresh = new HmrHost<PlatformApi>(root, packagedPlatform);
    try {
      const [a, b, c] = await Promise.all([fresh.ensure(), fresh.ensure(), fresh.ensure()]);
      // Same object: only one restore()/boot ever ran.
      expect(a).toBe(b);
      expect(b).toBe(c);
      const info = (a.api as unknown as { info(): { impl: string } }).info();
      expect(info.impl).toBe("pushed");
    } finally {
      fresh.dispose();
    }
  });
});

describe("HmrHost: code persists across a restart, state does not", () => {
  let t: TestApp | undefined;
  let freshRoot: string | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    if (freshRoot) await removeTempRoot(freshRoot);
    t = undefined;
    freshRoot = undefined;
  });

  it("a pushed version's harness.json platform entry carries no `park`, and the store writes no .park.json", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const push = await pushPlatform(t.app, cookie, platformWithState("stateful", 5));
    expect(push.status).toBe(200);
    expect(((await push.json()) as { persisted: boolean }).persisted).toBe(true);

    const manifest = JSON.parse(
      await fs.readFile(path.join(t.root, "hmr", "harness.json"), "utf8"),
    ) as { platform: Record<string, unknown> };
    expect(Object.keys(manifest.platform)).toEqual(["bundle"]);

    const storeFiles = await fs.readdir(path.join(t.root, "hmr", "store", "platform"));
    expect(storeFiles.some((name) => name.endsWith(".park.json"))).toBe(false);
  });

  it("a restart resumes the pushed CODE against a FRESH initial context, not the live-mutated state", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const api = apiClient(t.app, cookie);
    const push = await pushPlatform(t.app, cookie, platformWithState("stateful", 5));
    expect(push.status).toBe(200);

    // The live push migrated FORWARD from whatever was already running (the packaged
    // default, which has no `n`) — never reset to the pushed bundle's `context` — so it
    // starts at the schema's sentinel (-1), not 5. Bumping it twice makes doubly sure a
    // restore couldn't accidentally land on either the sentinel or the bumped value.
    const live = await t.deps.hmr.ensure();
    expect((live.api as unknown as { info(): { n: number } }).info().n).toBe(-1);
    expect((await api.post("/api/demo/bump")).status).toBe(200);
    expect((await api.post("/api/demo/bump")).status).toBe(200);
    expect((live.api as unknown as { info(): { n: number } }).info().n).toBe(1);

    const root = t.root;
    freshRoot = root;
    t.deps.hmr.dispose();
    t.deps.channels.dispose();
    t.deps.db.close();
    t = undefined; // torn down by hand; skip cleanup() (it would rm(root))

    const fresh = new HmrHost<PlatformApi>(root, packagedPlatform);
    try {
      const instance = await fresh.ensure();
      const restored = (instance.api as unknown as { info(): { impl: string; n: number } }).info();
      // CODE resumed (the pushed impl id)...
      expect(restored.impl).toBe("stateful");
      // ...but state did not: it's the bundle's fresh initial context (5), never the
      // migrated-forward-then-bumped live value (1) that was running when the process
      // "exited".
      expect(restored.n).toBe(5);
    } finally {
      fresh.dispose();
    }
  });
});

describe("upgrade: a bundle missing `context` is rejected", () => {
  let t: TestApp;
  afterEach(async () => {
    await t.cleanup();
  });

  it("400s with a message naming `context`, the same rejection path as a missing `hotPlatform`", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const res = await pushPlatform(t.app, cookie, platformMissingContext("no-context"));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toContain("context");
  });
});

describe("upgrade outcome: persisted flag", () => {
  let t: TestApp;
  afterEach(async () => {
    await t.cleanup();
  });

  it("a persistVersion failure still applies the live swap but marks persisted: false", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const api = apiClient(t.app, cookie);

    // Force persistVersion's mkdir to fail without touching the live-swap path:
    // `hmr/store/web` exists as a plain FILE, so `fsp.mkdir(hmr/store/web,
    // { recursive: true })` throws EEXIST. `hmr/store/platform`, which doUpgradeAll
    // writes the bundle into before booting it, is a sibling and stays usable.
    await fs.mkdir(path.join(t.root, "hmr", "store"), { recursive: true });
    await fs.writeFile(path.join(t.root, "hmr", "store", "web"), "not a directory");

    const res = await pushPlatform(
      t.app,
      cookie,
      platformServing(["/api/demo/ping"], "unpersisted"),
    );
    expect(res.status).toBe(200);
    const outcome = (await res.json()) as { status: string; persisted: boolean };
    expect(outcome.status).toBe("ok");
    expect(outcome.persisted).toBe(false);

    // The live swap took effect regardless — "never brick" holds even when disk fails.
    const ping = await api.get("/api/demo/ping");
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ servedBy: "unpersisted", pathname: "/api/demo/ping" });
  });
});

describe("upgrade assets: an unchanged set is not copied again", () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    t = undefined;
  });

  /** One push carrying a native-module-shaped asset tree. */
  async function pushWithAssets(app: Hono<AppEnv>, cookie: string, id: string) {
    const gz = zlib.gzipSync(
      Buffer.from(
        JSON.stringify({
          platform: platformServing([`/api/demo/${id}`], id),
          cli: MINIMAL_CLI,
          web: { files: MINIMAL_WEB },
          assets: {
            files: {
              "node_modules/demo-native/package.json":
                Buffer.from('{"name":"demo-native"}').toString("base64"),
              "node_modules/demo-native/build/Release/demo.node":
                Buffer.from("\0binary").toString("base64"),
            },
            exec: ["node_modules/demo-native/build/Release/demo.node"],
          },
        }),
      ),
    );
    return app.request("/api/hmr/upgrade", {
      method: "POST",
      headers: { cookie, "content-type": "application/gzip" },
      body: gz,
    });
  }

  /** The single assets directory the pushes above content-address to. */
  async function assetsDirOf(root: string): Promise<string> {
    const base = path.join(root, "hmr", "store", "assets");
    const entries = await fs.readdir(base);
    expect(entries).toHaveLength(1); // identical content, so one directory serves both pushes
    return path.join(base, entries[0]!);
  }

  it("leaves the files untouched on a re-push, so a mapped native module cannot EBUSY", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    expect((await pushWithAssets(t.app, cookie, "first")).status).toBe(200);

    const binary = path.join(
      await assetsDirOf(t.root),
      "node_modules/demo-native/build/Release/demo.node",
    );
    const before = await fs.stat(binary);
    // Windows has no POSIX permission bits at all — stat() reports none and chmod() only
    // toggles the read-only attribute — so the exec list is a POSIX-only claim.
    if (process.platform !== "win32") expect(before.mode & 0o111).not.toBe(0);

    // Windows keeps an open handle on a loaded .node, so a second write to it fails with
    // EBUSY and takes the whole upgrade down. Read-only stands in for that lock here (on
    // Windows that IS the read-only attribute, and it refuses writes just the same).
    await fs.chmod(binary, 0o444);
    try {
      expect((await pushWithAssets(t.app, cookie, "second")).status).toBe(200);

      const after = await fs.stat(binary);
      expect(after.mtimeMs).toBe(before.mtimeMs);
    } finally {
      // Windows refuses to delete a read-only file, which would fail the temp-root cleanup.
      await fs.chmod(binary, 0o644);
    }
  });

  it("repairs a directory whose materialization was interrupted", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    expect((await pushWithAssets(t.app, cookie, "first")).status).toBe(200);

    // A push killed before it finished leaves files but no completion marker — and here,
    // one truncated file.
    const dir = await assetsDirOf(t.root);
    const manifest = path.join(dir, "node_modules/demo-native/package.json");
    await fs.rm(path.join(dir, ".materialized"));
    await fs.writeFile(manifest, "trunc");

    expect((await pushWithAssets(t.app, cookie, "second")).status).toBe(200);
    expect(await fs.readFile(manifest, "utf8")).toBe('{"name":"demo-native"}');
    expect(fsSync.existsSync(path.join(dir, ".materialized"))).toBe(true);
  });
});

/** A bundle whose create() throws — the boot-failure shape a bad push lands in. */
const BOOM_PLATFORM = `
const anySchema = {
  strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "info"],
  children: {},
  migrations: {},
};
const impl = {
  create() {
    throw new Error("boom: create failed");
  },
};
export const hotPlatform = { id: "boom", iface, impl, context: {} };
`;

/**
 * The same failing bundle under the id every REAL push carries: hmr/entry.ts re-exports
 * `packagedPlatform` as `hotPlatform`, so a bundle built by scripts/deploy.mjs is
 * indistinguishable from the compiled-in default by id alone.
 */
const BOOM_PLATFORM_PACKAGED_ID = BOOM_PLATFORM.replace('id: "boom"', 'id: "packaged"');

describe("a push is content-addressed: blobs are put raw, parts are named by hash, unreferenced blobs are collected", () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    t = undefined;
  });

  const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
  const PKG = Buffer.from('{"name":"demo-native"}');
  const BIN = Buffer.from("\0binary");
  const README = Buffer.from("# demo\n");

  const payload = (id: string, assets: unknown) => ({
    platform: platformServing([`/api/demo/${id}`], id),
    cli: MINIMAL_CLI,
    web: { files: MINIMAL_WEB },
    assets,
  });
  const push = (app: Hono<AppEnv>, cookie: string, body: unknown) =>
    app.request("/api/hmr/upgrade", {
      method: "POST",
      headers: { cookie, "content-type": "application/gzip" },
      body: zlib.gzipSync(Buffer.from(JSON.stringify(body))),
    });
  const put = (app: Hono<AppEnv>, cookie: string, sha: string, bytes: Buffer) =>
    app.request(`/api/hmr/blobs/${sha}`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/octet-stream" },
      body: bytes,
    });
  const probe = async (app: Hono<AppEnv>, cookie: string, hashes: string[]) =>
    (await (
      await app.request("/api/hmr/assets/probe", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ hashes }),
      })
    ).json()) as { missing: string[] };

  it("a blob lands only under the hash of its bytes", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const bytes = Buffer.from("\0native");
    const sha = sha256(bytes);
    const wrong = sha256(Buffer.from("other"));

    const refused = await put(t.app, cookie, wrong, bytes);
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("hashes to");
    expect((await probe(t.app, cookie, [wrong])).missing).toEqual([wrong]);

    expect(await (await put(t.app, cookie, sha, bytes)).json()).toEqual({ sha });
    expect((await probe(t.app, cookie, [wrong, sha])).missing).toEqual([wrong]);
    expect(
      await fs.readFile(path.join(t.root, "hmr", "store", "blobs", sha.slice(0, 2), sha)),
    ).toEqual(bytes);
    // Not a hash: refused before any byte is read.
    expect((await put(t.app, cookie, "latest", bytes)).status).toBe(400);
  });

  it("a second push names by hash what the first carried inline, and ships only what is new", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;

    // Nothing pushed yet: everything is missing.
    const before = await probe(t.app, cookie, [sha256(PKG), sha256(BIN)]);
    expect(before.missing.sort()).toEqual([sha256(PKG), sha256(BIN)].sort());

    // First push, inline (what a pusher without the probe sends): the blobs land in the store.
    const first = await push(
      t.app,
      cookie,
      payload("v1", {
        files: {
          "node_modules/demo-native/package.json": PKG.toString("base64"),
          "node_modules/demo-native/demo.node": BIN.toString("base64"),
        },
        exec: ["node_modules/demo-native/demo.node"],
      }),
    );
    expect(first.status).toBe(200);
    expect(
      (await probe(t.app, cookie, [sha256(PKG), sha256(BIN), sha256(README)])).missing,
    ).toEqual([sha256(README)]);

    // Second push adds one file: it is put, and every file is then named by hash.
    expect((await put(t.app, cookie, sha256(README), README)).status).toBe(200);
    const second = await push(
      t.app,
      cookie,
      payload("v2", {
        files: {
          "node_modules/demo-native/package.json": { sha: sha256(PKG) },
          "node_modules/demo-native/demo.node": { sha: sha256(BIN) },
          "node_modules/demo-native/README.md": { sha: sha256(README) },
        },
        exec: ["node_modules/demo-native/demo.node"],
      }),
    );
    expect(second.status, await second.clone().text()).toBe(200);
    const assetsRoot = path.join(t.root, "hmr", "store", "assets");
    const sets = await fs.readdir(assetsRoot);
    expect(sets).toHaveLength(2);
    const withReadme = sets.find((s) =>
      fsSync.existsSync(path.join(assetsRoot, s, "node_modules/demo-native/README.md")),
    )!;
    expect(
      await fs.readFile(path.join(assetsRoot, withReadme, "node_modules/demo-native/demo.node")),
    ).toEqual(BIN);
    // The exec bit survives a materialization that read from the blob store — a POSIX
    // contract, guarded like the inline-push case above: Windows has no such bit to restore.
    const mode = (
      await fs.stat(path.join(assetsRoot, withReadme, "node_modules/demo-native/demo.node"))
    ).mode;
    if (process.platform !== "win32") expect(mode & 0o111).not.toBe(0);
  });

  it("refuses a name the store does not hold, rather than materializing a hole", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const res = await push(
      t.app,
      cookie,
      payload("v1", { files: { "node_modules/demo-native/package.json": { sha: sha256(PKG) } } }),
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("does not hold");
  });

  it("every part may be named by hash: the bundles and the web dist too", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const platform = Buffer.from(platformServing(["/api/demo/by-hash"], "by-hash"));
    const cliBytes = Buffer.from(MINIMAL_CLI);
    const index = Buffer.from("<html>by hash</html>");
    const asset = Buffer.from("\0helper");
    const body = {
      platform: { sha: sha256(platform) },
      cli: { sha: sha256(cliBytes) },
      web: { files: { "index.html": { sha: sha256(index) } } },
      assets: { files: { "bin/helper": { sha: sha256(asset) } } },
    };

    // Nothing put yet: the push names what the store does not hold, and says which.
    const early = await push(t.app, cookie, body);
    expect(early.status).toBe(400);
    expect(await early.text()).toMatch(
      new RegExp(`platform.*${sha256(platform).slice(0, 12)}.*put it first`),
    );

    for (const bytes of [platform, cliBytes, index, asset]) {
      expect((await put(t.app, cookie, sha256(bytes), bytes)).status).toBe(200);
    }
    const landed = await push(t.app, cookie, body);
    expect(landed.status, await landed.clone().text()).toBe(200);
    // The generation, the web dist and the asset all came out of the blob store.
    expect((await t.app.request("/api/demo/by-hash")).status).toBe(200);
    expect(await (await t.app.request("/")).text()).toContain("by hash");
    const assetsRoot = path.join(t.root, "hmr", "store", "assets");
    const [set] = await fs.readdir(assetsRoot);
    expect(await fs.readFile(path.join(assetsRoot, set!, "bin", "helper"))).toEqual(asset);
    // Persisted like an inline push: a restart reads the same record.
    await expect(readHarnessInfo(t.root)).resolves.toMatchObject({
      bundles: { cli: expect.stringContaining("store/cli/") },
    });
    // The commit's sweep keeps the parts it was pushed as: the next identical push carries
    // nothing and needs no put. (This was the bug that re-sent every bundle every time.)
    const shas = [platform, cliBytes, index, asset].map(sha256);
    expect((await probe(t.app, cookie, shas)).missing).toEqual([]);
    const again = await push(t.app, cookie, body);
    expect(again.status, await again.clone().text()).toBe(200);
  });

  it("collects blobs no kept assets set records, and keeps the rest", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const blobsDir = path.join(t.root, "hmr", "store", "blobs");
    // A blob in the flat layout of an older store: nothing resolves it, so the sweep drops it.
    const legacy = path.join(blobsDir, sha256(Buffer.from("flat")));
    await fs.mkdir(blobsDir, { recursive: true });
    await fs.writeFile(legacy, "flat");
    // Four pushes with four distinct files: the store keeps current + one rollback, so the
    // two oldest sets go, and with them the blobs only they referenced.
    const contents = ["a", "b", "c", "d"].map((x) => Buffer.from(`file ${x}`));
    for (const [i, content] of contents.entries()) {
      const res = await push(
        t.app,
        cookie,
        payload(`v${i}`, { files: { "node_modules/x/f": content.toString("base64") } }),
      );
      expect(res.status).toBe(200);
    }
    // Sharded by the hash's first two hex digits; no shard holds anything but its own blobs.
    const kept: string[] = [];
    for (const shard of await fs.readdir(blobsDir)) {
      expect(shard).toMatch(/^[0-9a-f]{2}$/);
      for (const name of await fs.readdir(path.join(blobsDir, shard))) {
        expect(name.slice(0, 2)).toBe(shard);
        kept.push(name);
      }
    }
    expect(fsSync.existsSync(legacy)).toBe(false);
    expect(kept).toContain(sha256(contents[3]!));
    expect(kept).toContain(sha256(contents[2]!));
    expect(kept).not.toContain(sha256(contents[0]!));
    expect(kept).not.toContain(sha256(contents[1]!));
  });
});

describe("upgrade boot failure: the previous version is re-booted, not left half-dead", () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    t = undefined;
  });

  it("a failing push errors, and the machine keeps serving on a RE-BOOTED previous version", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const before = await t.deps.hmr.ensure();

    const res = await pushPlatform(t.app, cookie, BOOM_PLATFORM);
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/failed to boot.*boom/);

    // Recovery is a fresh boot of the previous version — a NEW instance, not the
    // disposed old one limping on through its closures (whose manager is closed and
    // whose current-App pointer is released).
    const after = await t.deps.hmr.ensure();
    expect(after).not.toBe(before);
    expect(after.api.info()).toMatchObject({ impl: "packaged" });
    // The business surface answers — the half-dead symptom this recovery exists to
    // prevent was "routes answer but the App behind them is stopped".
    const client = apiClient(t.app, cookie);
    const me = await client.get("/api/me");
    expect(me.status).toBe(200);

    // And the channel is not poisoned: the next good push lands normally.
    const good = await pushPlatform(
      t.app,
      cookie,
      platformServing(["/api/demo/after-recovery"], "recovered-push"),
    );
    expect(good.status).toBe(200);
    const served = await t.app.request("/api/demo/after-recovery", {
      headers: { cookie },
    });
    expect(served.status).toBe(200);
    expect((await served.json()) as object).toMatchObject({ servedBy: "recovered-push" });
  });
});

describe("upgrade boot failure: recovery re-boots the PUSHED version, not the packaged default", () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    t = undefined;
  });

  it("a failed push over an already-pushed version keeps that version's routes serving", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;

    // A real deploy: the pushed bundle carries the packaged id, because that is the
    // export hmr/entry.ts ships.
    const first = await pushPlatform(t.app, cookie, platformServing(["/api/demo/v1"], "packaged"));
    expect(first.status).toBe(200);
    expect((await t.app.request("/api/demo/v1", { headers: { cookie } })).status).toBe(200);

    const bad = await pushPlatform(t.app, cookie, BOOM_PLATFORM_PACKAGED_ID);
    expect(bad.status).toBe(400);

    // The version that was running before the failed push is running again — recovery
    // must not fall back to the runtime's compiled-in platform, which does not serve
    // this route at all.
    expect((await t.app.request("/api/demo/v1", { headers: { cookie } })).status).toBe(200);
  });

  it("recovers the RUNNING version even when its own push could not be persisted", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;

    // v1 lands durably; harness.json names it.
    expect(
      (await pushPlatform(t.app, cookie, platformServing(["/api/demo/v1"], "v1"))).status,
    ).toBe(200);

    // v2 boots but cannot be written: `store/web` as a plain FILE makes persistVersion's
    // `mkdir store/web` throw EEXIST after the platform bundle is already stored, so the
    // commit never happens and the manifest still names v1 while v2 serves. v1's own
    // bundle file is deliberately left readable — the point is which version recovery
    // CHOOSES, not whether it can load one at all.
    const webStore = path.join(t.root, "hmr", "store", "web");
    await fs.rm(webStore, { recursive: true, force: true });
    await fs.writeFile(webStore, "not a directory");
    const second = await pushPlatform(t.app, cookie, platformServing(["/api/demo/v2"], "v2"));
    expect(second.status).toBe(200);
    expect(((await second.json()) as { persisted: boolean }).persisted).toBe(false);
    expect((await t.app.request("/api/demo/v2", { headers: { cookie } })).status).toBe(200);

    // A failed push now recovers v2 — what was RUNNING — not v1, what was committed.
    expect((await pushPlatform(t.app, cookie, BOOM_PLATFORM_PACKAGED_ID)).status).toBe(400);
    expect((await t.app.request("/api/demo/v2", { headers: { cookie } })).status).toBe(200);
  });
});

describe("the store is the only place a pushed platform bundle lands", () => {
  let t: TestApp;
  afterEach(async () => {
    await t.cleanup();
  });

  it("keeps the bundle count bounded across many pushes and stages nothing outside the store", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;

    // A directory left by a pre-store push: it must not survive the next commit.
    const legacyUploads = path.join(t.root, "hmr", "uploads");
    await fs.mkdir(legacyUploads, { recursive: true });
    await fs.writeFile(path.join(legacyUploads, "platform-deadbeefdeadbeef.mjs"), "// stale");

    // Five distinct bundles: distinct content, so five distinct content addresses.
    for (let i = 0; i < 5; i++) {
      const res = await pushPlatform(t.app, cookie, platformServing([`/api/demo/v${i}`], `v${i}`));
      expect(res.status).toBe(200);
      expect(((await res.json()) as { persisted: boolean }).persisted).toBe(true);
    }

    expect(fsSync.existsSync(legacyUploads)).toBe(false);

    // Bounded by the store's own keep rule (current + one rollback), not by the number
    // of pushes.
    const stored = await fs.readdir(path.join(t.root, "hmr", "store", "platform"));
    expect(stored.length).toBeLessThanOrEqual(2);

    // And what the manifest names is one of the survivors.
    const manifest = JSON.parse(
      await fs.readFile(path.join(t.root, "hmr", "harness.json"), "utf8"),
    ) as { platform: { bundle: string } };
    expect(stored).toContain(path.basename(manifest.platform.bundle));

    // The last push is still the one serving.
    expect((await t.app.request("/api/demo/v4", { headers: { cookie } })).status).toBe(200);
  });
});

/**
 * Provenance is the one part of a push that describes where the code came from: the bundles
 * are content-addressed, and a pushed bundle lands outside any checkout, so unless the
 * pusher's revision is committed with the version nothing on the target can name it. These
 * assert the round trip a `penguin version --json` on the target depends on.
 */
describe("upgrade provenance: recorded with the version, or not at all", () => {
  let t: TestApp | undefined;
  afterEach(async () => {
    if (t) await t.cleanup();
    t = undefined;
  });

  async function pushWithSource(app: Hono<AppEnv>, cookie: string, source: unknown) {
    const gz = zlib.gzipSync(
      Buffer.from(
        JSON.stringify({
          platform: platformServing(["/api/demo/ping"], "pushed"),
          cli: MINIMAL_CLI,
          web: { files: MINIMAL_WEB },
          ...(source === undefined ? {} : { source }),
        }),
      ),
    );
    return app.request("/api/hmr/upgrade", {
      method: "POST",
      headers: { cookie, "content-type": "application/gzip" },
      body: gz,
    });
  }

  async function manifestOf(root: string): Promise<Record<string, unknown>> {
    return JSON.parse(await fs.readFile(path.join(root, "hmr", "harness.json"), "utf8")) as Record<
      string,
      unknown
    >;
  }

  it("commits a pusher's repo and revision, and stamps when the version landed", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    const before = Date.now();
    const push = await pushWithSource(t.app, cookie, {
      repo: "https://example.com/penguin.git",
      revision: "v0.2.3-7-gabc1234-dirty",
    });
    expect(push.status).toBe(200);
    expect(((await push.json()) as { persisted: boolean }).persisted).toBe(true);

    const manifest = await manifestOf(t.root);
    expect(manifest.source).toEqual({
      repo: "https://example.com/penguin.git",
      revision: "v0.2.3-7-gabc1234-dirty",
    });
    expect(Date.parse(manifest.pushedAt as string)).toBeGreaterThanOrEqual(before);

    // And the reader the version report uses sees exactly that.
    await expect(readHarnessInfo(t.root)).resolves.toMatchObject({
      source: { revision: "v0.2.3-7-gabc1234-dirty" },
      bundles: { cli: expect.stringContaining("store/cli/") },
    });
  });

  it("stamps the push time even when the pusher recorded no provenance", async () => {
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    expect((await pushWithSource(t.app, cookie, undefined)).status).toBe(200);

    const manifest = await manifestOf(t.root);
    expect(manifest.source).toBeUndefined();
    expect(typeof manifest.pushedAt).toBe("string");
  });

  it("drops a malformed source rather than committing it to disk", async () => {
    // A wrong-typed source would otherwise outlive the push that sent it, and every later
    // reader would have to cope with it.
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    expect((await pushWithSource(t.app, cookie, { repo: 42, revision: "" })).status).toBe(200);

    expect((await manifestOf(t.root)).source).toBeUndefined();
    await expect(readHarnessInfo(t.root)).resolves.toMatchObject({ source: null });
  });
});

/**
 * A platform that boots once and throws on every create() after that, counting on a global
 * so the count survives the cache-busted re-import recovery does. Pushing this, then a
 * bundle that cannot boot, produces the DOUBLE fault: the push fails, and re-booting the
 * previous version fails too — the state host.ts's recoverPrevious describes as "the
 * process serves a half-stopped App until a successful push or a restart".
 */
function platformFailingOnReboot(id: string, path: string): string {
  return `
const anySchema = {
  strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "info"],
  children: {},
  migrations: {},
};
const impl = {
  create(ctx, context) {
    globalThis.__doubleFaultBoots = (globalThis.__doubleFaultBoots ?? 0) + 1;
    if (globalThis.__doubleFaultBoots > 1) throw new Error("re-boot refused");
    return {
      park: () => context,
      info: () => ({ impl: ${JSON.stringify(id)} }),
      http(request) {
        const { pathname } = new URL(request.url);
        // The upgrade channel every generation must carry (admitsUpgradeRoute): the mechanism's endpoint, claimed.
        if (pathname.startsWith("/api/hmr/")) return ctx.resources.claim("platform.hmrControl").endpoint(request);
        if (pathname !== ${JSON.stringify(path)}) return null;
        return new Response(JSON.stringify({ servedBy: ${JSON.stringify(id)} }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    };
  },
};
export const hotPlatform = { id: ${JSON.stringify(id)}, iface, impl, context: {} };
`;
}

const faultGlobals = globalThis as typeof globalThis & { __doubleFaultBoots?: number };

describe("double fault: the upgrade channel survives a failed push whose recovery also fails", () => {
  let t: TestApp | undefined;
  let freshRoot: string | undefined;

  afterEach(async () => {
    if (t) await t.cleanup();
    if (freshRoot) await removeTempRoot(freshRoot);
    t = undefined;
    freshRoot = undefined;
    faultGlobals.__doubleFaultBoots = 0;
  });

  it("warns, keeps /api/hmr reachable, and lands the next good push", async () => {
    faultGlobals.__doubleFaultBoots = 0;
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;

    expect(
      (await pushPlatform(t.app, cookie, platformFailingOnReboot("brittle", "/api/demo/brittle")))
        .status,
    ).toBe(200);
    expect((await t.app.request("/api/demo/brittle", { headers: { cookie } })).status).toBe(200);

    const warnings: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      warnings.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);

    let bad;
    try {
      bad = await pushPlatform(t.app, cookie, BOOM_PLATFORM);
    } finally {
      spy.mockRestore();
    }

    // The push failed for the pushed bundle's own reason, and the second failure — the
    // previous version refusing to come back — is reported on the machine's own log, which
    // is the operator's only signal that the App behind the routes is stopped.
    expect(bad.status).toBe(400);
    expect(JSON.stringify(await bad.json())).toMatch(/failed to boot.*boom/);
    expect(warnings.join("")).toMatch(/boot-failure recovery failed too/);

    // The claim under test: the upgrade channel is the platform's now, but a platform whose
    // recovery failed is left in place, disposed, and its routes still answer out of their
    // closures — the half-dead state this warning names. The channel needs nothing of the
    // stopped App (the control object is the layer's), so a good push repairs the
    // installation without a restart.
    const good = await pushPlatform(
      t.app,
      cookie,
      platformServing(["/api/demo/repaired"], "repaired"),
    );
    expect(good.status).toBe(200);
    const served = await t.app.request("/api/demo/repaired", { headers: { cookie } });
    expect(served.status).toBe(200);
    expect((await served.json()) as object).toMatchObject({ servedBy: "repaired" });
  });

  it("leaves the committed version to be restored by a restart", async () => {
    faultGlobals.__doubleFaultBoots = 0;
    t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;

    expect(
      (await pushPlatform(t.app, cookie, platformFailingOnReboot("brittle", "/api/demo/brittle")))
        .status,
    ).toBe(200);
    const before = await t.deps.hmr.ensure();
    expect((await pushPlatform(t.app, cookie, BOOM_PLATFORM)).status).toBe(400);

    // Recovery really did fail: the disposed instance is still the one the host hands out,
    // which is the half-stopped state a restart is the other way out of. (Compare the
    // single-fault case above, where ensure() answers with a freshly booted instance.)
    expect(await t.deps.hmr.ensure()).toBe(before);

    // A failed push persists nothing, so harness.json still names the version that was
    // committed before it.
    const root = t.root;
    freshRoot = root;
    t.deps.hmr.dispose();
    t.deps.channels.dispose();
    t.deps.db.close();
    t = undefined; // torn down by hand; skip cleanup() (it would rm(root))

    // A real restart is a fresh process, so the bundle's module state starts over.
    faultGlobals.__doubleFaultBoots = 0;

    const fresh = new HmrHost<PlatformApi>(root, packagedPlatform);
    try {
      const instance = await fresh.ensure();
      expect((instance.api as unknown as { info(): { impl: string } }).info().impl).toBe("brittle");
    } finally {
      fresh.dispose();
    }
  });
});

/** Platform bundle whose GET /api/install observes the marker inside `archives/app-plugins.tgz`. */
const SETTING_PROOF_PLATFORM = `
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
const anySchema = {
  strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "info"],
  children: {},
  migrations: {},
};
const impl = {
  create(ctx, context) {
    const assetsDir = ctx.resources.claim("platform.host").assetsDir();
    if (!assetsDir) throw new Error("missing assetsDir");
    const tarText = zlib
      .gunzipSync(fs.readFileSync(path.join(assetsDir, "archives", "app-plugins.tgz")))
      .toString("utf8");
    if (tarText.includes("BROKEN_SETTING_C")) {
      throw new Error("setting plugin C failed to boot");
    }
    const m = /setting-v[A-Z]/.exec(tarText);
    const marker = m ? m[0] : "missing";
    return {
      park: () => context,
      info: () => ({ impl: "setting-proof", marker }),
      http(request) {
        const { pathname } = new URL(request.url);
        if (pathname.startsWith("/api/hmr/")) {
          return ctx.resources.claim("platform.hmrControl").endpoint(request);
        }
        if (pathname !== "/api/install") return null;
        return new Response(JSON.stringify({ installId: marker }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    };
  },
};
export const hotPlatform = { id: "setting-proof", iface, impl, context: {} };
`;

describe("manifest hot upgrade over real HTTP middleware, verified plugin precedence, and restore isolation", () => {
  const roots: string[] = [];
  let boot: ServerBoot | undefined;

  afterEach(async () => {
    if (boot !== undefined) {
      boot.hmr.dispose();
      boot.channels.dispose();
      boot.db.close();
      boot = undefined;
    }
    while (roots.length > 0) await removeTempRoot(roots.pop()!);
  });

  const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
  const sri = (seed: string) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;

  async function packTgz(
    scratch: string,
    name: string,
    files: Record<string, string>,
  ): Promise<Buffer> {
    const src = path.join(scratch, `src-${name}`);
    const rels: string[] = [];
    for (const [rel, body] of Object.entries(files)) {
      const abs = path.join(src, ...rel.split("/"));
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, body, "utf8");
      rels.push(rel);
    }
    const out = path.join(scratch, `${name}.tgz`);
    tar.createSync({ gzip: true, file: out, cwd: src, portable: true, mtime: new Date(0) }, rels);
    return fs.readFile(out);
  }

  async function readLaidAssets(laidDir: string): Promise<Record<string, Buffer>> {
    const hmr = JSON.parse(await fs.readFile(path.join(laidDir, "harness.json"), "utf8")) as {
      assets: { dir: string };
    };
    const assetsRoot = path.join(laidDir, ...hmr.assets.dir.split("/"));
    const out: Record<string, Buffer> = {};
    for (const entry of await fs.readdir(assetsRoot, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.name === ".materialized" || entry.name === ".manifest.json") {
        continue;
      }
      const abs = path.join(entry.parentPath, entry.name);
      const rel = path.relative(assetsRoot, abs).split(path.sep).join("/");
      const segs = rel.split("/");
      if (segs[0] === ".unpacked" || segs.some((s) => s.endsWith(".tmp"))) continue;
      out[rel] = await fs.readFile(abs);
    }
    return out;
  }

  it("enforces CSRF/auth/resident gates on real createApp, lets verified B beat embedded/flat A, and keeps B live after broken C", async () => {
    const root = await makeTempRoot();
    roots.push(root);
    const work = await makeTempRoot();
    roots.push(work);

    const rtA = sri("runtime-a");
    const hostA = sri("host-a");
    const hostB = sri("host-b");
    const host = new HmrHost<PlatformApi>(root, packagedPlatform, { runtime: rtA, host: hostA });
    boot = await bootAppDeps(
      testConfig(root),
      replacementsFor({ log: () => {} }, root),
      undefined,
      undefined,
      host,
    );
    await flattenForTests(boot).authService.seedAdmin();
    const app = createApp(boot);
    const token = fsSync.readFileSync(path.join(root, "api-token"), "utf8").trim();
    const auth = { authorization: `Bearer ${token}` };

    const stageInstall = async (tag: string, settingVersion: string, marker: string) => {
      const installDir = path.join(work, `install-${tag}`);
      const carriedDir = path.join(installDir, "lib", "dist", "hmr");
      const embeddedAppPlugins = await packTgz(work, `embedded-${tag}`, {
        "plugins/app-plugins/package.json": JSON.stringify({
          dependencies: { "@prismshadow/penguin-library-setting": "0.2.23" },
        }),
        "plugins/app-plugins/@prismshadow/penguin-library-setting/package.json": JSON.stringify({
          name: "@prismshadow/penguin-library-setting",
          version: "0.2.23",
        }),
        "plugins/app-plugins/@prismshadow/penguin-library-setting/dist/index.js":
          'export const settingMarker = "setting-vA";\n',
      });
      // Named `z-embedded.tgz` so lexicographical extraction would run AFTER `app-plugins.tgz`.
      const zEmbedded = await packTgz(work, `z-embedded-${tag}`, {
        "plugins/package.json": "{}",
        "plugins/app-plugins/@prismshadow/penguin-library-setting/dist/index.js":
          'export const settingMarker = "setting-vA";\n',
        "plugins/app-plugins/stale-from-z.js": 'export const stale = "setting-vA";\n',
      });
      await writePushedBuild(
        carriedDir,
        {
          platform: SETTING_PROOF_PLATFORM,
          cli: MINIMAL_CLI,
          web: { files: MINIMAL_WEB },
          assets: {
            files: {
              "archives/app-plugins.tgz": embeddedAppPlugins.toString("base64"),
              "archives/z-embedded.tgz": zEmbedded.toString("base64"),
              "plugins/app-plugins/loose-a.js": Buffer.from(
                'export const loose = "setting-vA";\n',
              ).toString("base64"),
            },
          },
        },
        new Date(0),
      );
      // Plant a stale flat `lib/dist/app-plugins/` beside `lib/dist/hmr`.
      const flatSettingDir = path.join(
        installDir,
        "lib",
        "dist",
        "app-plugins",
        "@prismshadow",
        "penguin-library-setting",
        "dist",
      );
      await fs.mkdir(flatSettingDir, { recursive: true });
      await fs.writeFile(
        path.join(installDir, "lib", "dist", "app-plugins", "package.json"),
        JSON.stringify({ dependencies: { "@prismshadow/penguin-library-setting": "0.2.23" } }),
      );
      await fs.writeFile(
        path.join(flatSettingDir, "index.js"),
        'export const settingMarker = "setting-vA";\n',
      );
      // Plant the manifest-verified server `dist/app-plugins/` containing the target Setting.
      const verifiedRoot = path.join(
        installDir,
        "lib",
        "node_modules",
        "@prismshadow",
        "penguin-server",
        "dist",
        "app-plugins",
      );
      const verifiedDist = path.join(
        verifiedRoot,
        "@prismshadow",
        "penguin-library-setting",
        "dist",
      );
      await fs.mkdir(verifiedDist, { recursive: true });
      await fs.writeFile(
        path.join(verifiedRoot, "package.json"),
        JSON.stringify({
          dependencies: { "@prismshadow/penguin-library-setting": settingVersion },
        }),
      );
      await fs.writeFile(
        path.join(verifiedRoot, "@prismshadow", "penguin-library-setting", "package.json"),
        JSON.stringify({
          name: "@prismshadow/penguin-library-setting",
          version: settingVersion,
        }),
      );
      await fs.writeFile(
        path.join(verifiedDist, "index.js"),
        `export const settingMarker = ${JSON.stringify(marker)};\n`,
      );
      const laidDir = path.join(work, `laid-${tag}`);
      await layCarriedStore(carriedDir, laidDir);
      return readLaidAssets(laidDir);
    };

    const pushManifest = async (
      assetsFiles: Record<string, Buffer>,
      resident: { runtime: string; host: string },
    ) => {
      const blobs = new Map<string, Buffer>();
      const ref = (buf: Buffer) => {
        const sha = sha256(buf);
        blobs.set(sha, buf);
        return { sha };
      };
      const payload = {
        platform: ref(Buffer.from(SETTING_PROOF_PLATFORM, "utf8")),
        cli: ref(Buffer.from(MINIMAL_CLI, "utf8")),
        web: {
          files: Object.fromEntries(
            Object.entries(MINIMAL_WEB).map(([k, v]) => [k, ref(Buffer.from(v, "base64"))]),
          ),
        },
        assets: {
          files: Object.fromEntries(Object.entries(assetsFiles).map(([k, v]) => [k, ref(v)])),
          exec: [],
        },
        resident,
      };
      const probeRes = await app.request("/api/hmr/assets/probe", {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ hashes: [...blobs.keys()] }),
      });
      expect(probeRes.status).toBe(200);
      const { missing } = (await probeRes.json()) as { missing: string[] };
      for (const sha of missing) {
        const putRes = await app.request(`/api/hmr/blobs/${sha}`, {
          method: "PUT",
          headers: { ...auth, "content-type": "application/octet-stream" },
          body: blobs.get(sha)!,
        });
        expect(putRes.status).toBe(200);
      }
      return app.request("/api/hmr/upgrade", {
        method: "POST",
        headers: { ...auth, "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE },
        body: zlib.gzipSync(Buffer.from(JSON.stringify(payload))),
      });
    };

    // Normal routes and non-POST methods still reject the manifest-upgrade media type with 415.
    const normalRoute = await app.request("/api/projects", {
      method: "POST",
      headers: { ...auth, "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE },
      body: zlib.gzipSync(Buffer.from("{}")),
    });
    expect(normalRoute.status).toBe(415);
    const wrongMethod = await app.request("/api/hmr/upgrade", {
      method: "PUT",
      headers: { ...auth, "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE },
      body: zlib.gzipSync(Buffer.from("{}")),
    });
    expect(wrongMethod.status).toBe(415);
    // Cross-origin CSRF and unauthenticated requests stay refused on POST /api/hmr/upgrade.
    const crossOrigin = await app.request("/api/hmr/upgrade", {
      method: "POST",
      headers: {
        ...auth,
        origin: "https://evil.example",
        "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE,
      },
      body: zlib.gzipSync(Buffer.from("{}")),
    });
    expect(crossOrigin.status).toBe(403);
    const unauthed = await app.request("/api/hmr/upgrade", {
      method: "POST",
      headers: { "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE },
      body: zlib.gzipSync(Buffer.from("{}")),
    });
    expect(unauthed.status).toBe(401);

    const assetsB = await stageInstall("b", "0.2.24", "setting-vB");
    expect(Object.keys(assetsB).some((k) => k.startsWith("plugins/app-plugins/"))).toBe(false);

    // Stale resident pin is refused with 409 before any swap.
    const staleRes = await pushManifest(assetsB, { runtime: rtA, host: hostB });
    expect(staleRes.status).toBe(409);

    // Matching resident pin hot-activates B over the real HTTP stack without 415.
    const resB = await pushManifest(assetsB, { runtime: rtA, host: hostA });
    expect(resB.status, await resB.clone().text()).toBe(200);
    expect(await resB.json()).toMatchObject({ status: "ok", persisted: true });

    const installAfterB = await app.request("/api/install");
    expect(installAfterB.status).toBe(200);
    expect(await installAfterB.json()).toEqual({ installId: "setting-vB" });

    // Unpacking archives puts dedicated `app-plugins.tgz` last over `z-embedded.tgz`.
    const assetsDirB = boot.hmr.assetsDir();
    expect(assetsDirB).not.toBeNull();
    const unpackedB = unpackedAssetsDir(assetsDirB!);
    expect(
      await fs.readFile(
        path.join(
          unpackedB,
          "plugins",
          "app-plugins",
          "@prismshadow",
          "penguin-library-setting",
          "dist",
          "index.js",
        ),
        "utf8",
      ),
    ).toContain("setting-vB");
    expect(
      fsSync.existsSync(path.join(unpackedB, "plugins", "app-plugins", "stale-from-z.js")),
    ).toBe(false);
    const harnessAfterB = await fs.readFile(path.join(root, "hmr", "harness.json"), "utf8");

    // Broken Setting C fails to boot and leaves B observable and durable.
    const assetsC = await stageInstall("c", "0.2.25", "BROKEN_SETTING_C");
    const resC = await pushManifest(assetsC, { runtime: rtA, host: hostA });
    expect(resC.status).toBe(400);
    expect(await resC.text()).toContain("setting plugin C failed to boot");

    const installAfterC = await app.request("/api/install");
    expect(installAfterC.status).toBe(200);
    expect(await installAfterC.json()).toEqual({ installId: "setting-vB" });
    expect(boot.hmr.assetsDir()).toBe(assetsDirB);
    expect(await fs.readFile(path.join(root, "hmr", "harness.json"), "utf8")).toBe(harnessAfterB);
  });

  it("does not publish rejected assets when HmrHost.restore() fails during validation or boot", async () => {
    for (const fault of ["missing-index", "boot-throws"] as const) {
      const root = await makeTempRoot();
      roots.push(root);
      await writePushedBuild(
        path.join(root, "hmr"),
        {
          platform:
            fault === "boot-throws"
              ? BOOM_PLATFORM
              : platformServing(["/api/demo/x"], "with-assets"),
          cli: MINIMAL_CLI,
          web: { files: MINIMAL_WEB },
          assets: {
            files: {
              "node_modules/demo-native/package.json":
                Buffer.from('{"name":"demo-native"}').toString("base64"),
            },
          },
        },
        new Date(0),
      );
      if (fault === "missing-index") {
        const webDir = path.join(root, "hmr", "store", "web");
        const [webz] = (await fs.readdir(webDir)).filter((name) => name.endsWith(".webz"));
        await fs.writeFile(
          path.join(webDir, webz!),
          zlib.gzipSync(Buffer.from(JSON.stringify({ files: { "app.js": "Lw==" } }))),
        );
      }

      const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      const fresh = new HmrHost<PlatformApi>(root, packagedPlatform);
      try {
        await fresh.ensure().catch(() => undefined);
        expect(fresh.resolveWebSource()).toBeNull();
        expect(fresh.assetsDir()).toBeNull();
      } finally {
        spy.mockRestore();
        fresh.dispose();
      }
    }
  });
});
