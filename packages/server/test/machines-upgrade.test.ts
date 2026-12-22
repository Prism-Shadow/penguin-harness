/**
 * A build handed over to a machine (machines/upgrade.ts) is sent as one already accepted:
 * whether to run it was decided on this server, so the machine is not left on another build
 * for a plugin of its own that this one cannot run (hmr/push-plugins.ts).
 */
import fs from "node:fs";
import { readPushedBuild } from "../src/hmr/pushed-build.js";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LEAVE_OUT, UNSATISFIED_PLUGINS_HEADER } from "../src/hmr/push-plugins.js";
import { RESIDENT_HOST_RESOURCE_ID, residentTag } from "../src/hmr/capabilities.js";
import { upgradeRemote } from "../src/machines/upgrade.js";
import { createTestApp, loginAdmin } from "./helpers.js";

describe("handing a build over to a machine", () => {
  let root: string;
  let server: http.Server;
  let seen: { url: string; headers: http.IncomingHttpHeaders }[];
  let answer: { status: number; body: unknown };

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-handover-"));
    const hmr = path.join(root, "hmr");
    fs.mkdirSync(hmr, { recursive: true });
    fs.writeFileSync(path.join(hmr, "platform.mjs"), "export const hotPlatform = {};\n");
    fs.writeFileSync(path.join(hmr, "cli.mjs"), "export async function cli() { return 0; }\n");
    fs.writeFileSync(path.join(hmr, "web.json.gz"), zlib.gzipSync(JSON.stringify({ files: {} })));
    fs.writeFileSync(
      path.join(hmr, "harness.json"),
      JSON.stringify({
        platform: { bundle: "platform.mjs" },
        cli: { bundle: "cli.mjs" },
        web: { manifest: "web.json.gz" },
      }),
    );
    seen = [];
    answer = { status: 200, body: { status: "ok", persisted: true } };
    server = http.createServer((req, res) => {
      seen.push({ url: req.url ?? "", headers: req.headers });
      req.resume();
      req.on("end", () => {
        res.writeHead(answer.status, { "content-type": "application/json" });
        res.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  });

  const handOver = () =>
    upgradeRemote({
      agent: new http.Agent(),
      port: (server.address() as AddressInfo).port,
      cookie: "penguin_session=x",
      dataRoot: root,
      readBuild: readPushedBuild,
    });

  it("sends the push with the acceptance on it", async () => {
    const outcome = await handOver();
    expect(outcome.kind).toBe("upgraded");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("/api/hmr/upgrade");
    expect(seen[0]!.headers[UNSATISFIED_PLUGINS_HEADER]).toBe(LEAVE_OUT);
    expect(seen[0]!.headers.cookie).toBe("penguin_session=x");
  });

  it("still reads a machine's refusal in its own words", async () => {
    answer = {
      status: 409,
      body: { error: { code: "plugins_unsatisfied", message: "This build cannot fully run …" } },
    };
    expect(await handOver()).toEqual({
      kind: "refused",
      detail: "This build cannot fully run …",
    });
  });
});

describe("shipping the installers", () => {
  /**
   * The push copies these files out of dist/; they are never imported, so nothing in the
   * module graph would notice one going missing from a built package. The build copies them
   * in (tsup.config.ts's onSuccess), and that copy is worth an assertion rather than a comment.
   */
  it.each(["install.sh", "install.ps1"])("%s is copied into dist at build time", (name) => {
    const serverEntry = path.resolve(__dirname, "..", "dist", "index.js");
    if (!fs.existsSync(serverEntry)) return; // Server not built in this run; `pnpm build` covers it in CI.
    const built = path.resolve(__dirname, "..", "dist", name);
    expect(fs.existsSync(built)).toBe(true);
    const source = path.resolve(__dirname, "..", "..", "..", name);
    expect(fs.readFileSync(built, "utf8")).toBe(fs.readFileSync(source, "utf8"));
  });
});

describe("readPushedBuild", () => {
  it("hands on the native assets and the provenance, not only the three bundles", () => {
    // A platform resolves node-pty out of its assets directory and nowhere else; a hand-over
    // without them left every terminal on the machine failing with "no assets directory".
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-handover-"));
    try {
      const hmr = path.join(root, "hmr");
      const assets = path.join(hmr, "store", "assets", "abc");
      fs.mkdirSync(path.join(assets, "node_modules", "node-pty", "prebuilds", "darwin-arm64"), {
        recursive: true,
      });
      fs.mkdirSync(path.join(hmr, "store", "platform"), { recursive: true });
      fs.mkdirSync(path.join(hmr, "store", "cli"), { recursive: true });
      fs.mkdirSync(path.join(hmr, "store", "web"), { recursive: true });
      fs.writeFileSync(path.join(hmr, "store", "platform", "p.mjs"), "platform");
      fs.writeFileSync(path.join(hmr, "store", "cli", "c.mjs"), "cli");
      fs.writeFileSync(
        path.join(hmr, "store", "web", "w.webz"),
        zlib.gzipSync(Buffer.from(JSON.stringify({ files: { "index.html": "aGk=" } }))),
      );
      const helper = path.join(
        assets,
        "node_modules",
        "node-pty",
        "prebuilds",
        "darwin-arm64",
        "spawn-helper",
      );
      fs.writeFileSync(helper, "bin");
      fs.chmodSync(helper, 0o755);
      fs.writeFileSync(path.join(assets, "node_modules", "node-pty", "package.json"), "{}");
      fs.writeFileSync(path.join(assets, ".materialized"), "");
      fs.writeFileSync(
        path.join(hmr, "harness.json"),
        JSON.stringify({
          platform: { bundle: "store/platform/p.mjs" },
          cli: { bundle: "store/cli/c.mjs" },
          web: { manifest: "store/web/w.webz" },
          assets: { dir: "store/assets/abc" },
          source: { repo: "https://example.com/r.git", revision: "v1-3-gabc" },
        }),
      );

      const body = readPushedBuild(root);
      if (body === null) throw new Error("no body");
      const payload = JSON.parse(zlib.gunzipSync(body).toString("utf8")) as {
        platform: string;
        assets?: { files: Record<string, string>; exec: string[] };
        source?: { repo: string; revision: string };
      };
      expect(payload.platform).toBe("platform");
      expect(Object.keys(payload.assets?.files ?? {}).sort()).toEqual([
        "node_modules/node-pty/package.json",
        "node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper",
      ]);
      // The marker is the host's bookkeeping, not an asset; the exec bit travels as a list —
      // and the spawn-helper is on it by NAME, so a Windows sender, which has no exec bit to
      // read, hands it over runnable too (the chmod above is a no-op there).
      expect(payload.assets?.exec).toEqual([
        "node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper",
      ]);
      expect(payload.source).toEqual({ repo: "https://example.com/r.git", revision: "v1-3-gabc" });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("still hands on a build that was pushed without assets", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-handover-"));
    try {
      const hmr = path.join(root, "hmr");
      fs.mkdirSync(path.join(hmr, "s"), { recursive: true });
      fs.writeFileSync(path.join(hmr, "s", "p.mjs"), "p");
      fs.writeFileSync(path.join(hmr, "s", "c.mjs"), "c");
      fs.writeFileSync(
        path.join(hmr, "s", "w.webz"),
        zlib.gzipSync(Buffer.from(JSON.stringify({ files: {} }))),
      );
      fs.writeFileSync(
        path.join(hmr, "harness.json"),
        JSON.stringify({
          platform: { bundle: "s/p.mjs" },
          cli: { bundle: "s/c.mjs" },
          web: { manifest: "s/w.webz" },
        }),
      );
      const body = readPushedBuild(root);
      if (body === null) throw new Error("no body");
      const payload = JSON.parse(zlib.gunzipSync(body).toString("utf8")) as Record<string, unknown>;
      expect("assets" in payload).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("If-Match resident guard and local receipt preservation on /api/hmr/upgrade", () => {
  it("returns 412 on runtime/host mismatch and preserves the receiver's installActivation on match", async () => {
    const t = await createTestApp();
    try {
      const { cookie } = await loginAdmin(t.app);
      const pin = `sha512-${"A".repeat(86)}==`;
      t.deps.hmr.resources.register(RESIDENT_HOST_RESOURCE_ID, {
        stamp: {
          runtime: pin,
          host: pin,
          main: "@prismshadow/penguin-host",
          web: pin,
          assets: {},
          plugins: {},
        },
        pointers: [],
        digest: "0".repeat(64),
      });
      const tag = residentTag(t.deps.hmr.resources);
      expect(tag).toMatch(/^[0-9a-f]{64}$/);

      const hmrDir = path.join(t.root, "hmr");
      fs.mkdirSync(hmrDir, { recursive: true });
      const receipt = { image: "0123456789abcdef", id: "receiver-own-receipt" };
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({ installActivation: receipt }),
      );

      const bundle = fs.readFileSync(
        path.resolve(__dirname, "fixtures/platform-http.bundle.mjs"),
        "utf8",
      );
      const gz = zlib.gzipSync(
        Buffer.from(
          JSON.stringify({
            platform: bundle,
            cli: "export async function cli() { return 0; }\n",
            web: { files: { "index.html": Buffer.from("<html>ok</html>").toString("base64") } },
          }),
        ),
      );

      // Mismatched If-Match -> HTTP 412, existing harness.json untouched.
      const mismatched = await t.app.request("/api/hmr/upgrade", {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/gzip",
          "if-match": `"${"0".repeat(64)}"`,
        },
        body: gz,
      });
      expect(mismatched.status).toBe(412);
      expect(await mismatched.json()).toMatchObject({
        error: { code: "resident_mismatch" },
      });

      // Matching If-Match -> 200 persisted, and receiver's own installActivation is preserved.
      const matched = await t.app.request("/api/hmr/upgrade", {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/gzip",
          "if-match": `"${tag}"`,
        },
        body: gz,
      });
      expect(matched.status).toBe(200);
      expect(await matched.json()).toMatchObject({ status: "ok", persisted: true });
      const saved = JSON.parse(fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8")) as {
        installActivation?: unknown;
        platform?: { bundle?: string };
      };
      expect(saved.installActivation).toEqual(receipt);

      // Overwriting harness.json on disk without swapping must not make GET /api/version
      // claim the unbooted disk version is live (nor emit loadedAssets as durable).
      const { versionReport } = await import("../src/version-report.js");
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({
          platform: { bundle: "store/platform/0123456789abcdef.mjs" },
          cli: { bundle: "store/cli/0123456789abcdef.mjs" },
          web: { manifest: "store/web/0123456789abcdef.webz" },
        }),
      );
      const report = await versionReport(t.root, {
        loadedAssets: null,
        resident: tag!,
        manifest: t.deps.hmr.liveManifest(),
      });
      expect(report.harness?.bundles.platform).toBe(saved.platform?.bundle);
      expect(report.loadedAssets).toBeUndefined();
      expect(report.resident).toBe(tag);
    } finally {
      await t.cleanup();
    }
  });
});
