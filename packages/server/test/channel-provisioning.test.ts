/** Carried-store lookup and reconciliation across npm, tarball and Docker layouts. */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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
import { HmrHost } from "@prismshadow/penguin-hmr";
import { writePushedBuild } from "../src/hmr/pushed-build.js";
import type { PushedBuild } from "../src/hmr/pushed-build.js";
import { ShippedImage } from "../src/machines/shipped-image.js";
import { shippedImage } from "@prismshadow/penguin-library-machine/install-server";
import { resolveCli } from "../src/services/cli-shim.js";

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

  it("repairs missing files only from the selected image, preserving the receipt", async () => {
    const root = await tmp("penguin-repair-");
    const dist = path.join(await tmp("penguin-body-"), "dist");
    const body = await packImage(dist);
    const apps = path.join(dist, "app-plugins");
    await fs.mkdir(path.join(apps, "setting"), { recursive: true });
    await fs.writeFile(path.join(apps, "package.json"), '{"dependencies":{"setting":"1"}}');
    const entry = path.join(apps, "setting/index.js");
    await fs.writeFile(entry, "initial");
    const other = await packImage(await tmp("penguin-other-"), { ...BUILD, cli: CLI + "// newer" });
    await activateCarriedImage(root, body, { activation: "original" });
    const record = path.join(root, "hmr", "harness.json");
    const bytes = await fs.readFile(record, "utf8");
    const cli = path.join(root, "hmr", JSON.parse(bytes).cli.bundle);

    await syncCarriedImage(root, other);
    expect(await fs.readFile(record, "utf8")).toBe(bytes);
    const libraries = path.join(root, "hmr", JSON.parse(bytes).assets.dir, "plugins/app-plugins");
    await fs.rm(libraries, { recursive: true });
    await fs.writeFile(entry, "different bytes, same version");
    await syncCarriedImage(root, body);
    await expect(fs.stat(libraries)).rejects.toMatchObject({ code: "ENOENT" });
    await fs.writeFile(entry, "initial");
    await syncCarriedImage(root, body);
    expect(await fs.readFile(path.join(libraries, "setting/index.js"), "utf8")).toBe("initial");

    await fs.unlink(cli);
    await syncCarriedImage(root, other);
    await expect(fs.stat(cli)).rejects.toMatchObject({ code: "ENOENT" });
    await syncCarriedImage(root, body);
    expect(await fs.readFile(cli, "utf8")).toBe(CLI);
    expect(await fs.readFile(record, "utf8")).toBe(bytes);
    expect(await runCarriedImageCli(["verify-committed", root, body, "original"])).toBe(0);
  });

  it("does not mistake a corrupt record for an empty Home", async () => {
    const root = await tmp("penguin-corrupt-");
    const body = await packImage(await tmp("penguin-body-"));
    const record = path.join(root, "hmr", "harness.json");
    await fs.mkdir(path.dirname(record));
    const receipt = { installActivation: { image: "old-image", id: "old-install" } };
    for (const damaged of ["{not json", JSON.stringify(receipt)]) {
      await fs.writeFile(record, damaged);
      await syncCarriedImage(root, body);
      expect(await fs.readFile(record, "utf8")).toBe(damaged);
    }
    expect(await runCarriedImageCli(["verify-committed", root, body, "new"])).toBe(
      CLI_EXIT_UNCOMMITTED,
    );
    expect((await activateCarriedImage(root, body)).kind).toBe("activated");
  });

  it("does not give a failed release's assets to the packaged platform", async () => {
    const root = await tmp("penguin-assets-");
    await packImage(root, {
      ...BUILD,
      platform: 'throw new Error("cannot start");',
      assets: { files: { "native.dat": "b2s=" } },
    });
    const host = new HmrHost(root, PACKAGED);
    try {
      await host.ensure();
      expect(host.assetsDir()).toBeNull();
      expect(host.resolveWebSource()).toBeNull();
    } finally {
      host.dispose();
    }
  });

  it("a missing bundle cannot hide a later link into another Home", async () => {
    const root = await tmp("penguin-linked-");
    const body = await packImage(await tmp("penguin-body-"));
    await syncCarriedImage(root, body);
    const dir = path.join(root, "hmr");
    const raw = await fs.readFile(path.join(dir, "harness.json"), "utf8");
    const { platform, cli } = JSON.parse(raw);
    await fs.unlink(path.join(dir, platform.bundle));
    await fs.unlink(path.join(dir, cli.bundle));
    await fs.symlink(path.join(body, "harness.json"), path.join(dir, cli.bundle));
    expect((await syncCarriedImage(root, body)).kind).toBe("broken");
    expect((await activateCarriedImage(root, body)).kind).toBe("broken");
    expect(await fs.readFile(path.join(dir, "harness.json"), "utf8")).toBe(raw);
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
      const cli = path.join(root, "hmr", after.manifest.cli!.bundle!);
      expect(await fs.readFile(cli, "utf8")).toBe("export async function cli() { return 42; }\n");
      await fs.unlink(cli);
      expect((await syncCarriedImage(root, body)).kind).toBe("kept");
      expect(await fs.readFile(path.join(root, "hmr", "harness.json"))).toEqual(bytes);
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

describe("explicit carried-image activation", () => {
  it("rejects a broken release before replacing the working selection", async () => {
    const root = await tmp("penguin-working-");
    await pushThroughHost(root);
    const record = path.join(root, "hmr", "harness.json");
    const before = await fs.readFile(record);
    for (const fault of ["cli", "web", "link"]) {
      const body = await packImage(await tmp("penguin-bad-body-"));
      const { cli, web } = JSON.parse(await fs.readFile(path.join(body, "harness.json"), "utf8"));
      if (fault === "cli") await fs.unlink(path.join(body, cli.bundle));
      if (fault === "web") await fs.writeFile(path.join(body, web.manifest), "not-gzip");
      if (fault === "link") await fs.symlink(root, path.join(body, "store", "link"));
      expect(await runCarriedImageCli(["check", root, body])).toBe(1);
      expect((await activateCarriedImage(root, body)).kind).toBe("broken");
      expect(await fs.readFile(record)).toEqual(before);
    }
  });

  it("distinguishes a committed install from a same-image retry, even after a hot push", async () => {
    const root = await tmp("penguin-receipt-");
    const body = await packImage(await tmp("penguin-body-"));
    const marker = path.join(root, ".committed");
    const verify = (id: string) => runCarriedImageCli(["verify-committed", root, body, id]);
    expect(await runCarriedImageCli(["check", root, body])).toBe(0);
    expect(await fs.readdir(root)).toEqual([]);
    await pushThroughHost(root, CLI + "// pushed");
    expect(await runCarriedImageCli(["activate", root, body, marker, "first"])).toBe(0);
    await expectRecordAndAnswer(root);
    expect(await fs.readFile(marker, "utf8")).toBe("1\n");
    await fs.unlink(marker);
    expect(await verify("first")).toBe(0);
    expect(await verify("second")).toBe(CLI_EXIT_UNCOMMITTED);
    await pushThroughHost(root, CLI + "// newer");
    expect(await verify("first")).toBe(0);
    expect(await verify("second")).toBe(CLI_EXIT_UNCOMMITTED);
    const record = path.join(root, "hmr", "harness.json");
    const pushed = JSON.parse(await fs.readFile(record, "utf8"));
    expect(pushed.source).toBeUndefined();
    await fs.unlink(path.join(root, "hmr", pushed.cli.bundle));
    expect(await verify("first")).toBe(1); // Damage after commit is not proof of rollback.
  });

  it("does not overwrite an unreadable installation receipt", async () => {
    if (process.platform === "win32" || process.getuid?.() === 0) return;
    const root = await tmp("penguin-unreadable-");
    const body = await packImage(await tmp("penguin-body-"));
    await activateCarriedImage(root, body, { activation: "installed" });
    const file = path.join(root, "hmr", "harness.json");
    const before = await fs.readFile(file);
    await fs.chmod(file, 0);
    try {
      expect((await syncCarriedImage(root, body)).kind).toBe("kept");
      await pushThroughHost(root, CLI + "// push", false);
    } finally {
      await fs.chmod(file, 0o644);
    }
    expect(await fs.readFile(file)).toEqual(before);
  });

  it("does not create locks or write through a linked Home", async () => {
    const body = await packImage(await tmp("penguin-body-"));
    const other = await tmp("penguin-other-");
    const link = path.join(await tmp("penguin-links-"), "home");
    await fs.symlink(other, link);
    expect(await runCarriedImageCli(["check", link, body])).toBe(1);
    expect((await activateCarriedImage(link, body)).kind).toBe("broken");
    expect(await fs.readdir(other)).toEqual([]);
  });
});
