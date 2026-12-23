/** Carried-store lookup and reconciliation across npm, tarball and Docker layouts. */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import * as tar from "tar";
import { afterEach, describe, expect, it } from "vitest";
import { readHarnessInfo } from "../src/hmr/manifest.js";
import { readHarnessMeta } from "../src/harness-meta.js";
import {
  activateCarriedImage,
  carriedBody,
  CLI_EXIT_UNCOMMITTED,
  runCarriedImageCli,
  syncCarriedImage,
} from "../src/carried-image.js";
import { bootstrap } from "@prismshadow/penguin-library-bootstrap";
import { carriedStoreImageId } from "@prismshadow/penguin-library-bootstrap/carried-store";
import { HmrHost } from "@prismshadow/penguin-hmr";
import { compilePushBundle, pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import { readPushedBuild, writePushedBuild } from "../src/hmr/pushed-build.js";
import type { PushedBuild } from "../src/hmr/pushed-build.js";
import { ShippedImage } from "../src/machines/shipped-image.js";
import { shippedImage } from "@prismshadow/penguin-library-machine/install-server";
import { resolveCli } from "../src/services/cli-shim.js";
import type { Manifest } from "@prismshadow/penguin-hmr/manifest";

const made: string[] = [];

async function tmp(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  while (made.length > 0) {
    const dir = made.pop();
    if (dir !== undefined) await fs.rm(dir, { recursive: true, force: true });
  }
});

const CLI = "export async function cli(argv) { return 0; }\n";
const WEB = { "index.html": Buffer.from("<html></html>").toString("base64") };

/**
 * A minimal but bootable platform: hand-rolled any-schema context, park as the only
 * method — the least a bundle needs to pass the mechanism's floor. It travels as source
 * (what a push carries) and as the in-process object (the packaged default a fresh host
 * boots before any push), so the push's upgrade() sees the same method set on both sides.
 */
const PLATFORM_SOURCE = `
const anySchema = {
  strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" }),
};
const iface = {
  kind: "iface",
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park"],
  children: {},
  migrations: {},
};
const impl = {
  create(_ctx, context) {
    return { park: () => context };
  },
};
export const hotPlatform = { id: "packaged", iface, impl, context: {} };
`;

const PACKAGED = {
  id: "packaged",
  iface: {
    kind: "iface",
    name: "platform",
    version: 1,
    context: {
      strictParse: (doc: unknown) => ({ ok: true as const, value: doc === undefined ? {} : doc }),
      describe: () => ({ kind: "any" }),
    },
    methods: ["park"],
    children: {},
    migrations: {},
  },
  impl: {
    create(_ctx: unknown, context: unknown) {
      return { park: () => context };
    },
  },
  context: {},
} as never;

/** A hot push through the layer's own host: the provisioning every pushed root has run. */
async function pushThroughHost(root: string, cli = CLI, persisted = true): Promise<void> {
  const { HmrHost } = await import("@prismshadow/penguin-hmr");
  const host = new HmrHost(root, PACKAGED);
  try {
    const outcome = await host.upgradeAll({ platform: PLATFORM_SOURCE, cli, web: WEB });
    expect(outcome).toMatchObject({ status: "ok", persisted });
  } finally {
    host.dispose();
  }
}

const BUILD: PushedBuild = {
  platform: PLATFORM_SOURCE,
  cli: CLI,
  web: { files: WEB },
  source: { repo: "https://github.com/Prism-Shadow/penguin-harness.git", revision: "vTEST" },
};

/** The store layout emitted by the packer's compiled writePushedBuild. */
async function packImage(dir: string, build = BUILD): Promise<string> {
  const store = path.join(dir, "hmr");
  await writePushedBuild(store, build, new Date(0));
  return store;
}

/** The answers every channel's provisioned root must satisfy. */
async function expectRecordAndAnswer(root: string): Promise<void> {
  const meta = await readHarnessMeta(root);
  expect(meta.kind).toBe("meta");
  if (meta.kind !== "meta") return;
  expect(meta.manifest.cli?.bundle).toMatch(/^store\/carried\/[0-9a-f]+\/cli\/[0-9a-f]+\.mjs$/);
  expect(meta.manifest.source).toMatchObject({ channel: "shipped-image" });

  const bundlePath = path.join(root, "hmr", meta.manifest.cli!.bundle!);
  expect(await fs.readFile(bundlePath, "utf8")).toBe(CLI);
  expect(await readHarnessInfo(root)).toMatchObject({ bundles: { cli: expect.any(String) } });

  const answer = await resolveCli({ callerEntry: "/install/dist/penguin.js", root });
  expect(answer).toEqual({
    kind: "entry",
    // The resolver resolves the caller's entry, so the expectation is the same resolution
    // — a literal POSIX string would not hold on Windows (drive letter, path separators).
    entry: path.resolve("/install/dist/penguin.js"),
    reason: "own-entry",
    bundle: bundlePath,
  });
}

describe("every channel's carried image provisions the root it serves", () => {
  for (const channel of ["npm", "tarball", "docker"] as const) {
    it(`${channel} ships a body its program finds, and a start copies it into any root`, async () => {
      // The body sits where that channel's packer put it; carriedBody() resolves it the
      // way the channel's own entry would — npm through the server package, the other
      // three beside their entry in dist/.
      const dist = await tmp(`penguin-channel-${channel}-dist-`);
      const body = await packImage(dist);
      const root = await tmp(`penguin-channel-${channel}-root-`);

      const outcome = await syncCarriedImage(root, body);
      expect(outcome).toMatchObject({ kind: "copied" });
      await expectRecordAndAnswer(root);

      // A different PENGUIN_HOME: the same program copies there too — the root is the
      // copy's address, not a fact learned at install time.
      const other = await tmp(`penguin-channel-${channel}-other-`);
      await expect(syncCarriedImage(other, body)).resolves.toMatchObject({ kind: "copied" });
      await expectRecordAndAnswer(other);
    });

    // The lookup that finds the body: a real layout on disk, the way each channel's
    // program is laid out — the entry beside its dist/, npm through the server package.
    it(`${channel} 's program layout resolves the body the packer wrote`, async () => {
      const program = await tmp(`penguin-channel-${channel}-program-`);
      const dist =
        channel === "npm"
          ? path.join(program, "node_modules", "@prismshadow", "penguin-cli", "dist")
          : path.join(program, channel === "docker" ? "opt/penguin/lib" : "lib", "dist");
      await fs.mkdir(dist, { recursive: true });
      await fs.writeFile(path.join(dist, "penguin.js"), "// entry\n");
      const server = path.join(program, "node_modules", "@prismshadow", "penguin-server");
      if (channel === "npm") {
        await fs.mkdir(path.join(server, "dist"), { recursive: true });
        await fs.writeFile(
          path.join(server, "package.json"),
          JSON.stringify({
            name: "@prismshadow/penguin-server",
            exports: { ".": "./dist/index.js" },
          }),
        );
        await fs.writeFile(path.join(server, "dist", "index.js"), "// server\n");
      }
      const store = await packImage(channel === "npm" ? path.join(server, "dist") : dist);
      expect(carriedBody(path.join(dist, "penguin.js"))).toBe(store);
      const root = await tmp(`penguin-layout-${channel}-root-`);
      await expect(
        syncCarriedImage(root, carriedBody(path.join(dist, "penguin.js"))),
      ).resolves.toMatchObject({ kind: "copied" });
      await expectRecordAndAnswer(root);

      // No body beside the entry: the lookup says so rather than guessing elsewhere.
      const bare = path.join(program, "lib", "bare");
      await fs.mkdir(bare, { recursive: true });
      await fs.writeFile(path.join(bare, "penguin.js"), "// entry\n");
      expect(carriedBody(path.join(bare, "penguin.js"))).toBeNull();
    });
  }
});

describe("unified Home selection on ordinary launch", () => {
  it("a second start over the same root copies nothing", async () => {
    const dist = await tmp("penguin-sync-current-dist-");
    const body = await packImage(dist);
    const root = await tmp("penguin-sync-current-root-");

    await expect(syncCarriedImage(root, body)).resolves.toMatchObject({ kind: "copied" });
    const record = path.join(root, "hmr", "harness.json");
    const before = await fs.stat(record);
    const bytes = await fs.readFile(record);
    await expect(syncCarriedImage(root, body)).resolves.toMatchObject({
      kind: "kept",
      reason: "existing",
    });
    expect(await fs.readFile(record)).toEqual(bytes);
    expect((await fs.stat(record)).mtimeMs).toBe(before.mtimeMs);
    await expectRecordAndAnswer(root);
  });

  it("ordinary launch keeps an existing selection even with a newer or older carrier", async () => {
    const distA = await tmp("penguin-sync-keep-a-");
    const bodyA = await packImage(distA);
    const distB = await tmp("penguin-sync-keep-b-");
    const bodyB = await packImage(distB, { ...BUILD, cli: CLI + "// v2\n" });

    const rootA = await tmp("penguin-sync-keep-root-a-");
    await expect(syncCarriedImage(rootA, bodyA)).resolves.toMatchObject({ kind: "copied" });
    const bytesA = await fs.readFile(path.join(rootA, "hmr", "harness.json"));
    await expect(syncCarriedImage(rootA, bodyB)).resolves.toMatchObject({
      kind: "kept",
      reason: "existing",
    });
    expect(await fs.readFile(path.join(rootA, "hmr", "harness.json"))).toEqual(bytesA);

    const rootB = await tmp("penguin-sync-keep-root-b-");
    await expect(syncCarriedImage(rootB, bodyB)).resolves.toMatchObject({ kind: "copied" });
    const bytesB = await fs.readFile(path.join(rootB, "hmr", "harness.json"));
    await expect(syncCarriedImage(rootB, bodyA)).resolves.toMatchObject({
      kind: "kept",
      reason: "existing",
    });
    expect(await fs.readFile(path.join(rootB, "hmr", "harness.json"))).toEqual(bytesB);
  });

  it("broken existing selection fails closed without overwriting (missing artifact or unreadable JSON)", async () => {
    const dist = await tmp("penguin-sync-broken-dist-");
    const body = await packImage(dist);
    const root = await tmp("penguin-sync-broken-ptr-root-");
    await syncCarriedImage(root, body);

    const record = path.join(root, "hmr", "harness.json");
    const manifest = JSON.parse(await fs.readFile(record, "utf8")) as Manifest;
    manifest.cli!.bundle = "store/carried/foreign-image/cli/0123456789abcdef.mjs";
    const brokenText = JSON.stringify(manifest);
    await fs.writeFile(record, brokenText);

    await expect(syncCarriedImage(root, body)).resolves.toMatchObject({ kind: "broken" });
    await expect(syncCarriedImage(root, null)).resolves.toMatchObject({ kind: "broken" });
    expect(await fs.readFile(record, "utf8")).toBe(brokenText);

    const corruptRoot = await tmp("penguin-sync-broken-json-root-");
    await fs.mkdir(path.join(corruptRoot, "hmr"), { recursive: true });
    await fs.writeFile(path.join(corruptRoot, "hmr", "harness.json"), "{ not json");
    await expect(syncCarriedImage(corruptRoot, body)).resolves.toMatchObject({ kind: "broken" });
    await expect(syncCarriedImage(corruptRoot, null)).resolves.toMatchObject({ kind: "broken" });
    expect((await readHarnessMeta(corruptRoot)).kind).toBe("broken");
    expect(await fs.readFile(path.join(corruptRoot, "hmr", "harness.json"), "utf8")).toBe(
      "{ not json",
    );

    const emptyRoot = await tmp("penguin-sync-empty-root-");
    await expect(syncCarriedImage(emptyRoot, null)).resolves.toMatchObject({
      kind: "absent",
      reason: "no-body",
    });
  });

  it("rejects linked Home storage chains before reading or writing into another Home", async () => {
    const dist = await tmp("penguin-sync-link-dist-");
    const body = await packImage(dist);
    const homeA = await tmp("penguin-sync-link-a-");
    const homeB = await tmp("penguin-sync-link-b-");
    await fs.mkdir(path.join(homeB, "hmr"), { recursive: true });
    await fs.symlink(path.join(homeB, "hmr"), path.join(homeA, "hmr"));

    await expect(syncCarriedImage(homeA, body)).resolves.toMatchObject({ kind: "broken" });
    expect(await fs.readdir(path.join(homeB, "hmr"))).toEqual([]);
  });

  it("a hot-pushed root keeps its record on ordinary launch", async () => {
    const dist = await tmp("penguin-sync-pushed-dist-");
    const body = await packImage(dist);
    const root = await tmp("penguin-sync-pushed-root-");
    await pushThroughHost(root, "export async function cli() { return 42; }\n");

    const bytes = await fs.readFile(path.join(root, "hmr", "harness.json"));
    const before = await readHarnessMeta(root);
    expect(before.kind).toBe("meta");

    await expect(syncCarriedImage(root, body)).resolves.toMatchObject({
      kind: "kept",
      reason: "existing",
    });

    const after = await readHarnessMeta(root);
    expect(after).toEqual(before);
    expect(await fs.readFile(path.join(root, "hmr", "harness.json"))).toEqual(bytes);
    if (after.kind === "meta") {
      const bundle = await fs.readFile(path.join(root, "hmr", after.manifest.cli!.bundle!), "utf8");
      expect(bundle).toBe("export async function cli() { return 42; }\n");
    }
  });

  it("a peer's copied state provisions the receiving root as-is, no copy of ours over it", async () => {
    const senderRoot = await tmp("penguin-channel-peer-sender-");
    await pushThroughHost(senderRoot);
    const peerRoot = await tmp("penguin-channel-peer-receiver-");
    await fs.cp(path.join(senderRoot, "hmr"), path.join(peerRoot, "hmr"), { recursive: true });

    const sender = await readHarnessMeta(senderRoot);
    const peer = await readHarnessMeta(peerRoot);
    expect(peer.kind).toBe("meta");
    if (peer.kind !== "meta" || sender.kind !== "meta") return;
    expect(peer.manifest).toEqual(sender.manifest);

    const answer = await resolveCli({
      callerEntry: "/install/lib/dist/penguin.js",
      root: peerRoot,
    });
    expect(answer).toMatchObject({
      kind: "entry",
      reason: "own-entry",
      bundle: path.join(peerRoot, "hmr", peer.manifest.cli!.bundle!),
    });

    const bytes = await fs.readFile(path.join(peerRoot, "hmr", "harness.json"));
    const dist = await tmp("penguin-channel-peer-body-");
    await expect(syncCarriedImage(peerRoot, await packImage(dist))).resolves.toMatchObject({
      kind: "kept",
      reason: "existing",
    });
    expect(await fs.readFile(path.join(peerRoot, "hmr", "harness.json"))).toEqual(bytes);
  });

  it("a record laid down as a checkout/release install image is a meta the CLI answers", async () => {
    // The writer an install (writePushedBuild) uses is the one the copy uses, so a root
    // provisioned by any writer answers the same. This is the release-tarball-installs-
    // from-image path machines-api exercises end to end.
    const root = await tmp("penguin-channel-image-");
    await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0));
    const meta = await readHarnessMeta(root);
    expect(meta.kind).toBe("meta");
    if (meta.kind === "meta") {
      expect(await fs.readFile(path.join(root, "hmr", meta.manifest.cli!.bundle!), "utf8")).toBe(
        CLI,
      );
    }
    const answer = await resolveCli({ callerEntry: "/install/lib/dist/penguin.js", root });
    expect(answer).toMatchObject({ kind: "entry", reason: "own-entry" });
  });
});

describe("store image consumers", () => {
  it("source checkout lookup has no carried store", async () => {
    const checkout = await tmp("penguin-channel-checkout-");
    expect(carriedBody(path.join(checkout, "src", "index.ts"))).toBeNull();
  });

  it("machine installs use the shared carried-store lay-down", async () => {
    const program = await tmp("penguin-store-machine-");
    const lib = path.join(program, "lib");
    const store = await packImage(path.join(lib, "dist"));
    await fs.writeFile(path.join(lib, "package.json"), JSON.stringify({ version: "0.2.16" }));
    expect(shippedImage(path.join(lib, "dist", "penguin.js"))).toEqual({
      baseVersion: "0.2.16",
      body: store,
    });
    const root = await tmp("penguin-store-machine-root-");
    const image = new ShippedImage(
      path.join(root, "release-image"),
      "0.2.16",
      store,
      () => new Date(),
      writePushedBuild,
    );
    const ready = await image.ready();
    expect(ready.ok).toBe(true);
    if (!ready.ok || ready.plan.hmrDir === null) return;
    await expectRecordAndAnswer(path.dirname(ready.plan.hmrDir));
    expect(await image.ready()).toEqual(ready);
  });
});

async function holdRootOwnerInChild(root: string): Promise<() => Promise<void>> {
  const nativeMod = createRequire(import.meta.url).resolve("fs-native-extensions");
  await fs.mkdir(root, { recursive: true });
  const script = String.raw`const fs = require("node:fs"); const { tryLock } = require(process.argv[1]); const fd = fs.openSync(process.argv[2], "a+"); if (!tryLock(fd)) process.exit(2); process.stdout.write("LOCKED\n"); process.stdin.resume(); process.stdin.on("end", () => { try { fs.closeSync(fd); } catch {} process.exit(0); });`;
  const ownerPath = path.join(root, "server.owner");
  const child = spawn(process.execPath, ["-e", script, nativeMod, ownerPath], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      if (out.includes("LOCKED\n")) resolve();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.once("exit", (code) => reject(new Error(`lock holder exited ${code}: ${err}`)));
  });
  return () =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once("exit", () => resolve());
      child.stdin.end();
    });
}

describe("explicit carried-image activation", () => {
  it("keeps hot-upgraded selection B on ordinary launch, refuses live Home and broken bodies, and activates A when stopped", async () => {
    const cliA = "export async function cli() { return 11; }\n";
    const cliB = "export async function cli() { return 22; }\n";
    const bodyA = await packImage(await tmp("penguin-activate-a-"), { ...BUILD, cli: cliA });
    const root = await tmp("penguin-activate-root-");
    const harnessFile = path.join(root, "hmr", "harness.json");

    await pushThroughHost(root, cliB);
    const beforeBytes = await fs.readFile(harnessFile);

    // Ordinary launch with old carrier A keeps hot-upgraded selection B.
    await expect(syncCarriedImage(root, bodyA)).resolves.toMatchObject({
      kind: "kept",
      reason: "existing",
    });
    expect(await fs.readFile(harnessFile)).toEqual(beforeBytes);

    // Live Home refuses preflight and explicit activation, leaving B untouched.
    const releaseOwner = await holdRootOwnerInChild(root);
    try {
      await expect(activateCarriedImage(root, bodyA)).resolves.toMatchObject({ kind: "busy" });
      await expect(runCarriedImageCli(["check", root, bodyA])).resolves.toBe(1);
      await expect(runCarriedImageCli(["activate", root, bodyA])).resolves.toBe(1);
      expect(await fs.readFile(harnessFile)).toEqual(beforeBytes);
    } finally {
      await releaseOwner();
    }

    // Broken carried bodies (missing bundle, corrupt web archive, symlink) fail closed without disturbing B.
    for (const sabotage of [
      async (body: string) => {
        await fs.rm(path.join(body, "store", "cli"), { recursive: true, force: true });
      },
      async (body: string) => {
        const webDir = path.join(body, "store", "web");
        const [first] = await fs.readdir(webDir);
        await fs.writeFile(path.join(webDir, first!), "not-gzip");
      },
      async (body: string) => fs.symlink(root, path.join(body, "store", "escape-link")),
    ]) {
      const badBody = await packImage(await tmp("penguin-activate-bad-"), { ...BUILD, cli: cliA });
      await sabotage(badBody);
      await expect(activateCarriedImage(root, badBody)).resolves.toMatchObject({ kind: "broken" });
      await expect(runCarriedImageCli(["check", root, badBody])).resolves.toBe(1);
      expect(await fs.readFile(harnessFile)).toEqual(beforeBytes);
    }

    // Before switch: uncommitted with an activation id; missing id is refused.
    await expect(runCarriedImageCli(["verify-committed", root, bodyA])).resolves.toBe(1);
    await expect(runCarriedImageCli(["verify-committed", root, bodyA, "act-a"])).resolves.toBe(
      CLI_EXIT_UNCOMMITTED,
    );
    await expect(runCarriedImageCli(["check", root, bodyA])).resolves.toBe(0);
    expect(await fs.readFile(harnessFile)).toEqual(beforeBytes);

    // Once stopped: explicit activation switches Home to A, writes commit marker, and verifies committed.
    const commitMarker = path.join(await tmp("penguin-activate-marker-"), ".committed");
    await expect(
      runCarriedImageCli(["activate", root, bodyA, commitMarker, "act-a"]),
    ).resolves.toBe(0);
    await expect(fs.readFile(commitMarker, "utf8")).resolves.toBe("1\n");
    await expect(runCarriedImageCli(["verify-committed", root, bodyA, "act-a"])).resolves.toBe(0);
    const meta = await readHarnessMeta(root);
    expect(meta.kind).toBe("meta");
    if (meta.kind === "meta") {
      expect(await fs.readFile(path.join(root, "hmr", meta.manifest.cli!.bundle!), "utf8")).toBe(
        cliA,
      );
    }

    // Simulate death before .committed: an unreadable harness.json must not be overwritten, and a
    // subsequent legitimate hot push preserves the receipt without labeling the push as shipped.
    await fs.rm(commitMarker);
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      const activatedBytes = await fs.readFile(harnessFile);
      await fs.chmod(harnessFile, 0o000);
      try {
        await pushThroughHost(root, cliB, false);
      } finally {
        await fs.chmod(harnessFile, 0o644);
      }
      expect(await fs.readFile(harnessFile)).toEqual(activatedBytes);
    }
    await pushThroughHost(root, cliB);
    const pushedMeta = await readHarnessMeta(root);
    expect(pushedMeta.kind).toBe("meta");
    if (pushedMeta.kind === "meta") {
      expect(pushedMeta.manifest.source).toBeUndefined();
      expect(
        await fs.readFile(path.join(root, "hmr", pushedMeta.manifest.cli!.bundle!), "utf8"),
      ).toBe(cliB);
    }
    await expect(runCarriedImageCli(["verify-committed", root, bodyA, "act-a"])).resolves.toBe(0);
    await expect(runCarriedImageCli(["verify-committed", root, bodyA, "act-next"])).resolves.toBe(
      CLI_EXIT_UNCOMMITTED,
    );

    // Ordinary startup keeps the existing selection without paying full web gzip decompression.
    if (pushedMeta.kind === "meta") {
      await fs.writeFile(path.join(root, "hmr", pushedMeta.manifest.web!.manifest!), "not-gzip");
      await expect(syncCarriedImage(root, bodyA)).resolves.toMatchObject({
        kind: "kept",
        reason: "existing",
      });
    }
  });

  it("validates pre-existing carried namespaces, repairing corrupt files and rejecting symlinks", async () => {
    const cliA = "export async function cli() { return 33; }\n";
    const cliB = "export async function cli() { return 44; }\n";
    const bodyA = await packImage(await tmp("penguin-repair-a-"), { ...BUILD, cli: cliA });
    const root = await tmp("penguin-repair-root-");

    const first = await activateCarriedImage(root, bodyA);
    expect(first.kind).toBe("activated");
    if (first.kind !== "activated") return;
    const nsDir = path.join(root, "hmr", "store", "carried", first.source.image);

    await pushThroughHost(root, cliB);
    const webDir = path.join(nsDir, "web");
    const [webName] = await fs.readdir(webDir);
    const webFile = path.join(webDir, webName!);
    await fs.writeFile(webFile, "corrupt-web-archive");

    await expect(activateCarriedImage(root, bodyA)).resolves.toMatchObject({ kind: "activated" });
    const decoded = JSON.parse(zlib.gunzipSync(await fs.readFile(webFile)).toString("utf8")) as {
      files: Record<string, string>;
    };
    expect(typeof decoded.files["index.html"]).toBe("string");

    await pushThroughHost(root, cliB);
    const beforeB = await fs.readFile(path.join(root, "hmr", "harness.json"));
    await fs.symlink(root, path.join(nsDir, "bad-link"));
    await expect(activateCarriedImage(root, bodyA)).resolves.toMatchObject({ kind: "broken" });
    expect(await fs.readFile(path.join(root, "hmr", "harness.json"))).toEqual(beforeB);
  });

  it("refuses symlinked Home paths without touching another Home or creating lock files", async () => {
    const body = await packImage(await tmp("penguin-activate-link-dist-"));
    const parent = await tmp("penguin-activate-link-parent-");
    const homeB = await tmp("penguin-activate-link-b-");
    await fs.mkdir(path.join(homeB, "hmr"), { recursive: true });

    const linkedRoot = path.join(parent, "home-a-link");
    await fs.symlink(homeB, linkedRoot);
    await expect(activateCarriedImage(linkedRoot, body)).resolves.toMatchObject({ kind: "broken" });
    await expect(syncCarriedImage(linkedRoot, body)).resolves.toMatchObject({ kind: "broken" });
    await expect(runCarriedImageCli(["check", linkedRoot, body])).resolves.toBe(1);
    await expect(runCarriedImageCli(["activate", linkedRoot, body])).resolves.toBe(1);
    await expect(
      runCarriedImageCli(["verify-committed", linkedRoot, body, "act-link"]),
    ).resolves.toBe(1);
    expect(await fs.readdir(path.join(homeB, "hmr"))).toEqual([]);
    await expect(fs.lstat(path.join(homeB, "server.owner"))).rejects.toThrow();

    // Preflight on a fresh unused Home succeeds without creating server.owner.
    const unusedHome = await tmp("penguin-activate-unused-");
    await expect(runCarriedImageCli(["check", unusedHome, body])).resolves.toBe(0);
    await expect(fs.lstat(path.join(unusedHome, "server.owner"))).rejects.toThrow();
  });

  it("does not treat an existing same-image selection A as committed after a pre-commit refusal", async () => {
    const bodyA = await packImage(await tmp("penguin-same-a-"));
    const root = await tmp("penguin-same-root-");
    const harnessFile = path.join(root, "hmr", "harness.json");
    const markerDir = await tmp("penguin-same-markers-");
    const marker1 = path.join(markerDir, "m1.committed");
    const marker2 = path.join(markerDir, "m2.committed");
    const cli = (...args: string[]) => runCarriedImageCli(args);

    expect(await cli("activate", root, bodyA, marker1, "act-1")).toBe(0);
    const beforeBytes = await fs.readFile(harnessFile);

    // Same carried image A with a new activation id must stay uncommitted when Home becomes busy.
    const releaseOwner = await holdRootOwnerInChild(root);
    try {
      expect(await cli("activate", root, bodyA, marker2, "act-2")).toBe(1);
      expect(await cli("verify-committed", root, bodyA, "act-2")).toBe(CLI_EXIT_UNCOMMITTED);
      await expect(fs.lstat(marker2)).rejects.toThrow();
      expect(await fs.readFile(harnessFile)).toEqual(beforeBytes);
    } finally {
      await releaseOwner();
    }

    // Once stopped, same-image activation commits act-2 and supports post-commit recovery,
    // while a subsequent uncommitted token still reports uncommitted.
    expect(await cli("activate", root, bodyA, marker2, "act-2")).toBe(0);
    await expect(fs.readFile(marker2, "utf8")).resolves.toBe("1\n");
    expect(await cli("verify-committed", root, bodyA, "act-2")).toBe(0);
    expect(await cli("verify-committed", root, bodyA, "act-3")).toBe(CLI_EXIT_UNCOMMITTED);
    expect(await cli("verify-committed", root, bodyA)).toBe(1);
  });

  it("reports uncommitted over broken or symlinked old selections and retries cleanly without weakening post-commit protection", async () => {
    const bodyA = await packImage(await tmp("penguin-broken-old-a-"));
    const markerDir = await tmp("penguin-broken-old-markers-");
    const cli = (...args: string[]) => runCarriedImageCli(args);

    const runBrokenOldCase = async (
      tag: string,
      setup: (root: string) => Promise<() => Promise<void>>,
    ): Promise<string> => {
      const root = await tmp(`penguin-broken-old-${tag}-`);
      const assertPreserved = await setup(root);
      expect(await cli("check", root, bodyA)).toBe(0);
      const release = await holdRootOwnerInChild(root);
      try {
        expect(
          await cli("activate", root, bodyA, path.join(markerDir, `${tag}1`), `${tag}-1`),
        ).toBe(1);
        expect(await cli("verify-committed", root, bodyA, `${tag}-1`)).toBe(CLI_EXIT_UNCOMMITTED);
        await assertPreserved();
      } finally {
        await release();
      }
      expect(await cli("activate", root, bodyA, path.join(markerDir, `${tag}2`), `${tag}-2`)).toBe(
        0,
      );
      expect(await cli("verify-committed", root, bodyA, `${tag}-2`)).toBe(0);
      return root;
    };

    const corruptRoot = await runBrokenOldCase("json", async (root) => {
      await fs.mkdir(path.join(root, "hmr"), { recursive: true });
      await fs.writeFile(path.join(root, "hmr", "harness.json"), "{ not json");
      return async () => {
        expect(await fs.readFile(path.join(root, "hmr", "harness.json"), "utf8")).toBe(
          "{ not json",
        );
      };
    });

    await runBrokenOldCase("link", async (root) => {
      await pushThroughHost(root);
      const oldMeta = await readHarnessMeta(root);
      expect(oldMeta.kind).toBe("meta");
      const oldCliPath = path.join(
        root,
        "hmr",
        oldMeta.kind === "meta" ? oldMeta.manifest.cli!.bundle! : "",
      );
      await fs.rm(oldCliPath);
      await fs.symlink(path.join(bodyA, "harness.json"), oldCliPath);
      return async () => {
        expect((await fs.lstat(oldCliPath)).isSymbolicLink()).toBe(true);
      };
    });

    // Post-commit damage to a committed activation stays indeterminate (1), never uncommitted (10).
    const committedMeta = await readHarnessMeta(corruptRoot);
    expect(committedMeta.kind).toBe("meta");
    if (committedMeta.kind === "meta") {
      await fs.rm(path.join(corruptRoot, "hmr", committedMeta.manifest.cli!.bundle!));
      expect(await cli("verify-committed", corruptRoot, bodyA, "json-2")).toBe(1);
    }
  });

  it.skipIf(process.platform === "win32")(
    "materializes selected main bytes once in staged lib/dist/hmr so cold boot, M4 host pointers, directory moves, and peer copies agree",
    async () => {
      const dir = await tmp("penguin-canonical-main-");
      const target = `${process.platform}-${process.arch}`;
      const runtimeName = `@prismshadow/penguin-runtime-node-${target}`;

      // Compile a real multi-file second server entry via scripts/push-bundle.mjs.
      const srcDir = path.join(dir, "alt-src");
      await fs.mkdir(srcDir, { recursive: true });
      await fs.writeFile(
        path.join(srcDir, "work.ts"),
        [
          `import { createHash } from "node:crypto";`,
          `export function tagWork(input: string): string {`,
          `  return \`alt-main-app:\${createHash("sha256").update(input).digest("hex").slice(0, 12)}\`;`,
          `}`,
          "",
        ].join("\n"),
      );
      const entrySrc = path.join(srcDir, "entry.ts");
      await fs.writeFile(
        entrySrc,
        [
          `import { tagWork } from "./work.js";`,
          `const anySchema = {`,
          `  strictParse: (doc: unknown) => ({ ok: true as const, value: doc === undefined ? {} : doc }),`,
          `  describe: () => ({ kind: "any" }),`,
          `};`,
          `const iface = {`,
          `  kind: "iface",`,
          `  name: "platform",`,
          `  version: 1,`,
          `  context: anySchema,`,
          `  methods: ["park", "who", "work"],`,
          `  children: {},`,
          `  migrations: {},`,
          `};`,
          `const impl = {`,
          `  create: (_ctx: unknown, context: unknown) => ({`,
          `    park: () => context,`,
          `    who: () => "alt-main-app",`,
          `    work: (input: string) => tagWork(input),`,
          `  }),`,
          `};`,
          `export const hotPlatform = { id: "alt-main-app", iface, impl, context: {} };`,
          "",
        ].join("\n"),
      );
      const compiledBundle = path.join(dir, "alt-platform.mjs");
      await compilePushBundle(pushBundleOptions(entrySrc, compiledBundle));
      const bundleBytes = await fs.readFile(compiledBundle);

      const packTree = async (
        name: string,
        top: string,
        files: Record<string, string | Buffer>,
        execPaths: string[] = [],
      ): Promise<Buffer> => {
        const treeDir = path.join(dir, `src-${name}`);
        for (const [rel, body] of Object.entries(files)) {
          const abs = path.join(treeDir, ...rel.split("/"));
          await fs.mkdir(path.dirname(abs), { recursive: true });
          await fs.writeFile(abs, body);
          if (execPaths.includes(rel)) await fs.chmod(abs, 0o755);
        }
        const out = path.join(dir, `${name}.tgz`);
        await tar.c({ gzip: true, cwd: treeDir, file: out }, [top]);
        return fs.readFile(out);
      };

      const rtTgz = await packTree(
        "rt",
        "package",
        {
          "package/bin/node": `#!/bin/sh\nexec "${process.execPath}" "$@"\n`,
          "package/package.json": JSON.stringify({
            name: runtimeName,
            version: "1.0.0",
            os: [process.platform],
            cpu: [process.arch],
            penguin: {
              kind: "runtime",
              runtime: "node",
              executable: "bin/node",
              os: [process.platform],
              arch: [process.arch],
            },
          }),
        },
        ["package/bin/node"],
      );

      const hostStage = path.join(dir, "src-host");
      await fs.mkdir(path.join(hostStage, "penguin", "bin"), { recursive: true });
      await fs.mkdir(path.join(hostStage, "penguin", "lib", "dist"), { recursive: true });
      await fs.writeFile(path.join(hostStage, "penguin", "bin", "penguin"), "#!/bin/sh\nexit 0\n");
      await fs.chmod(path.join(hostStage, "penguin", "bin", "penguin"), 0o755);
      await fs.writeFile(
        path.join(hostStage, "penguin", "lib", "package.json"),
        JSON.stringify({ name: "penguin-host", version: "1.0.0" }),
      );
      await fs.writeFile(
        path.join(hostStage, "penguin", "lib", "dist", "penguin.js"),
        "export {};\n",
      );
      await writePushedBuild(
        path.join(hostStage, "penguin", "lib", "dist", "hmr"),
        BUILD,
        new Date(0),
      );
      const origHostHarness = JSON.parse(
        await fs.readFile(
          path.join(hostStage, "penguin", "lib", "dist", "hmr", "harness.json"),
          "utf8",
        ),
      ) as Manifest;
      const hostTgzPath = path.join(dir, "host.tgz");
      await tar.c({ gzip: true, cwd: hostStage, file: hostTgzPath }, ["penguin"]);
      const hostTgz = await fs.readFile(hostTgzPath);

      const webTgz = await packTree("web", "penguin", {
        "penguin/web/index.html": "<!doctype html>\n",
      });
      const altPkgTgz = await packTree("alt", "package", {
        "package/package.json": JSON.stringify({
          name: "@acme/alt-app",
          version: "1.0.0",
          type: "module",
          main: "./dist/index.js",
        }),
        "package/dist/index.js": bundleBytes,
      });

      const blobs = new Map<string, Buffer>();
      const putBlob = (bytes: Buffer) => {
        const digest = createHash("sha512").update(bytes).digest();
        const key = digest.toString("base64url");
        blobs.set(key, bytes);
        return `sha512-${digest.toString("base64")}`;
      };
      const manifestPath = path.join(dir, "manifest.json");
      await fs.writeFile(
        manifestPath,
        JSON.stringify({
          schemaVersion: 1,
          version: "1.0.0",
          target,
          main: "@acme/alt-app",
          packages: [
            { role: "runtime", name: runtimeName, version: "1.0.0", integrity: putBlob(rtTgz) },
            {
              role: "host",
              name: "@prismshadow/penguin-host",
              version: "1.0.0",
              integrity: putBlob(hostTgz),
            },
            {
              role: "web",
              name: "@prismshadow/penguin-web",
              version: "1.0.0",
              integrity: putBlob(webTgz),
            },
            {
              role: "plugin",
              name: "@acme/alt-app",
              version: "1.0.0",
              integrity: putBlob(altPkgTgz),
            },
          ],
        }),
      );

      const server = http.createServer((req, res) => {
        const m = /^\/blob\/v1\/sha512:([A-Za-z0-9_-]+)$/.exec(req.url ?? "");
        const body = m ? blobs.get(m[1]!) : undefined;
        if (!body) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "content-type": "application/octet-stream" }).end(body);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const { port } = server.address() as { port: number };
        const regUrl = `http://127.0.0.1:${port}`;
        const cacheDir = path.join(dir, "cache");

        const stageA = await bootstrap(manifestPath, regUrl, path.join(dir, "stage-a"), cacheDir);
        const stageB = await bootstrap(manifestPath, regUrl, path.join(dir, "stage-b"), cacheDir);
        const carriedA = path.join(stageA.penguinDir, "lib", "dist", "hmr");
        const carriedB = path.join(stageB.penguinDir, "lib", "dist", "hmr");

        // 1. Canonical platform bytes live directly in staged lib/dist/hmr with identical image IDs.
        expect(carriedStoreImageId(carriedA)).toBe(carriedStoreImageId(carriedB));
        const installHarness = JSON.parse(
          await fs.readFile(path.join(carriedA, "harness.json"), "utf8"),
        ) as Manifest;
        expect(installHarness.platform!.bundle).not.toBe(origHostHarness.platform!.bundle);
        await expect(
          fs.lstat(path.join(carriedA, origHostHarness.platform!.bundle)),
        ).rejects.toThrow(/ENOENT/);
        expect(
          (await fs.readFile(path.join(carriedA, installHarness.platform!.bundle))).equals(
            bundleBytes,
          ),
        ).toBe(true);

        // 2. Activating Home preserves the exact platform pointer suffix expected by M4 resident checks.
        const homeDir = path.join(dir, "home");
        const act = await activateCarriedImage(homeDir, carriedA, { activation: "act-alt-main" });
        expect(act.kind).toBe("activated");
        const homeHarness = JSON.parse(
          await fs.readFile(path.join(homeDir, "hmr", "harness.json"), "utf8"),
        ) as Manifest;
        const image = (homeHarness.source as { image?: string }).image!;
        expect(homeHarness.platform!.bundle).toBe(
          `store/carried/${image}/${installHarness.platform!.bundle.slice("store/".length)}`,
        );

        // 3. Relocating BOTH stopped install and stopped Home (and deleting install) still boots alt-main-app.
        const relocated = path.join(dir, "portable-copy");
        await fs.mkdir(relocated);
        const movedInstall = path.join(relocated, "install");
        const movedHome = path.join(relocated, "home");
        await fs.rename(stageA.penguinDir, movedInstall);
        await fs.rename(homeDir, movedHome);
        await fs.rm(movedInstall, { recursive: true, force: true });

        const hmr = new HmrHost<{
          park(): Record<string, never>;
          who(): string;
          work(s: string): string;
        }>(movedHome, PACKAGED as never);
        try {
          const booted = await hmr.ensure();
          expect(hmr.currentImplId()).toBe("alt-main-app");
          expect(booted.api.who()).toBe("alt-main-app");
          expect(booted.api.work("portable-bytes")).toMatch(/^alt-main-app:[0-9a-f]{12}$/);
        } finally {
          hmr.dispose();
        }

        // 4. Peer hand-over via readPushedBuild -> writePushedBuild boots the exact same carried app.
        const forwarded = readPushedBuild(movedHome);
        expect(forwarded).not.toBeNull();
        const peerBody = JSON.parse(zlib.gunzipSync(forwarded!).toString("utf8")) as PushedBuild;
        const peerHome = path.join(dir, "peer-home");
        await writePushedBuild(path.join(peerHome, "hmr"), peerBody, new Date(0));
        const peerHmr = new HmrHost<{
          park(): Record<string, never>;
          who(): string;
          work(s: string): string;
        }>(peerHome, PACKAGED as never);
        try {
          const peerBooted = await peerHmr.ensure();
          expect(peerHmr.currentImplId()).toBe("alt-main-app");
          expect(peerBooted.api.who()).toBe("alt-main-app");
          expect(peerBooted.api.work("peer-copy")).toMatch(/^alt-main-app:[0-9a-f]{12}$/);
        } finally {
          peerHmr.dispose();
        }
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );
});
