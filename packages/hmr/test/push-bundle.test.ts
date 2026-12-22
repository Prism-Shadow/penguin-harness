/**
 * A pushed build carries its npm dependencies (scripts/push-bundle.mjs, the compile a hot push and
 * a checkout's install image share).
 *
 * A machine installed from a checkout stands on a release whose `node_modules` belongs to another
 * version — release 0.2.13 has `@prismshadow/agenthub` 0.4 and no `@prismshadow/mmsp` — and runs
 * the pushed platform and CLI on top of it. If the bundle left the gateway library to be resolved
 * at run time, a Session there would get the release's client, and a newer client type would be
 * "not supported".
 *
 * - Given an entry that imports @prismshadow/mmsp, compiled with the push's own options, the
 *   bundle imports nothing of it at run time and runs where no node_modules exists at all.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import type { Park } from "@prismshadow/penguin-core/kernel";
import { compilePushBundle, pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import { HmrHost } from "../src/host.js";
import { HMR_MANIFEST_UPGRADE_CONTENT_TYPE, HMR_UPGRADE_PATH, hmrControl } from "../src/main.js";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("a pushed bundle", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("carries the gateway library inside it, and runs with no node_modules anywhere", async () => {
    // Outside the checkout, as a data root's store is: nothing up the tree can lend a package.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-push-bundle-"));
    dirs.push(dir);
    const outfile = path.join(dir, "bundle.mjs");
    const options = pushBundleOptions("entry.mjs", outfile);
    delete options.entryPoints;
    await compilePushBundle({
      ...options,
      // Resolved from core, which depends on the gateway library, as the platform's own code is.
      stdin: {
        contents: [
          'import { AutoLLMClient } from "@prismshadow/mmsp";',
          "console.log(typeof AutoLLMClient);",
        ].join("\n"),
        resolveDir: path.join(REPO, "packages", "core"),
        loader: "js",
      },
    });

    const code = fs.readFileSync(outfile, "utf8");
    expect(code).not.toMatch(/(?:\bfrom|\bimport\(|\brequire\()\s*["']@prismshadow\/[^"']+["']/);
    const ran = execFileSync(process.execPath, [outfile], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, NODE_PATH: "" },
    });
    expect(ran.trim()).toBe("function");
  }, 120_000);

  it("admits matching resident pins, refuses stale pins, preserves classic pushes", async () => {
    interface TestPlatform extends Park {
      http(request: Request): Response;
      tag(): string;
    }
    const sri = (seed: string) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;
    const rtA = sri("runtime-a");
    const rtB = sri("runtime-b");
    const hostA = sri("host-a");
    const hostB = sri("host-b");
    const platformSource = (tag: string) => `
      const anySchema = {
        strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
        describe: () => ({ kind: "any" }),
      };
      const iface = {
        kind: "iface", name: "platform", version: 1, context: anySchema,
        methods: ["park", "http", "tag"], children: {}, migrations: {},
      };
      const impl = {
        create(_ctx, context) {
          return {
            park: () => context,
            http: () => new Response(null, { status: 400 }),
            tag: () => ${JSON.stringify(tag)},
          };
        },
      };
      export const hotPlatform = { id: "packaged", iface, impl, context: {} };
    `;
    const packaged = {
      id: "packaged",
      iface: {
        kind: "iface",
        name: "platform",
        version: 1,
        context: {
          strictParse: (doc: unknown) => ({
            ok: true as const,
            value: doc === undefined ? {} : doc,
          }),
          describe: () => ({ kind: "any" }),
        },
        methods: ["park", "http", "tag"],
        children: {},
        migrations: {},
      },
      impl: {
        create(_ctx: unknown, context: unknown) {
          return {
            park: () => context,
            http: () => new Response(null, { status: 400 }),
            tag: () => "v1",
          };
        },
      },
      context: {},
    } as never;
    const makeReq = (
      contentType: string,
      tag: string,
      resident?: { runtime: string; host: string },
    ) => {
      const indexHtml = Buffer.from(`<html>${tag}</html>`).toString("base64");
      return new Request(`http://localhost${HMR_UPGRADE_PATH}`, {
        method: "POST",
        headers: { "content-type": contentType },
        body: new Uint8Array(
          zlib.gzipSync(
            Buffer.from(
              JSON.stringify({
                platform: platformSource(tag),
                cli: `export const cli = ${JSON.stringify(tag)};\n`,
                web: { files: { "index.html": indexHtml } },
                ...(resident !== undefined ? { resident } : {}),
              }),
            ),
          ),
        ),
      });
    };

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-hmr-resident-"));
    dirs.push(root);
    const replaced: string[] = [];
    const host = new HmrHost<TestPlatform>(root, packaged, { runtime: rtA, host: hostA });
    const hmr = hmrControl(host, (inst) => {
      replaced.push(inst.api.tag());
    });
    const webHtml = () => host.resolveWebSource()?.files.get("index.html")?.toString("utf8");
    try {
      const ok = await hmr.endpoint(
        makeReq(HMR_MANIFEST_UPGRADE_CONTENT_TYPE, "v2", { runtime: rtA, host: hostA }),
      );
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ status: "ok", persisted: true });
      expect((await hmr.current()).api.tag()).toBe("v2");
      expect(webHtml()).toBe("<html>v2</html>");
      expect(replaced).toEqual(["v2"]);
      const harnessAfterOk = fs.readFileSync(path.join(root, "hmr", "harness.json"), "utf8");
      const platformStoreDir = path.join(root, "hmr", "store", "platform");
      const storedAfterOk = fs.readdirSync(platformStoreDir).sort();

      for (const stale of [
        { runtime: rtA, host: hostB },
        { runtime: rtB, host: hostA },
      ]) {
        const refused = await hmr.endpoint(
          makeReq(HMR_MANIFEST_UPGRADE_CONTENT_TYPE, "stale", stale),
        );
        expect(refused.status).toBe(409);
        expect(await refused.json()).toMatchObject({ error: { code: "resident_mismatch" } });
      }
      expect((await hmr.current()).api.tag()).toBe("v2");
      expect(webHtml()).toBe("<html>v2</html>");
      expect(replaced).toEqual(["v2"]);
      expect(fs.readFileSync(path.join(root, "hmr", "harness.json"), "utf8")).toBe(harnessAfterOk);
      expect(fs.readdirSync(platformStoreDir).sort()).toEqual(storedAfterOk);

      const badBoot = new Request(`http://localhost${HMR_UPGRADE_PATH}`, {
        method: "POST",
        headers: { "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE },
        body: new Uint8Array(
          zlib.gzipSync(
            Buffer.from(
              JSON.stringify({
                platform: platformSource("bad").replace(
                  "return {",
                  'throw new Error("bad boot"); return {',
                ),
                cli: 'export const cli = "bad";\n',
                web: {
                  files: { "index.html": Buffer.from("<html>bad</html>").toString("base64") },
                },
                resident: { runtime: rtA, host: hostA },
              }),
            ),
          ),
        ),
      });
      const failed = await hmr.endpoint(badBoot);
      expect(failed.status).toBe(400);
      expect((await hmr.current()).api.tag()).toBe("v2");
      expect(webHtml()).toBe("<html>v2</html>");
      expect(fs.readFileSync(path.join(root, "hmr", "harness.json"), "utf8")).toBe(harnessAfterOk);
      expect(replaced).toEqual(["v2", "v2"]);

      const classic = await hmr.endpoint(makeReq("application/gzip", "v3"));
      expect(classic.status).toBe(200);
      expect((await hmr.current()).api.tag()).toBe("v3");
      expect(replaced).toEqual(["v2", "v2", "v3"]);
    } finally {
      host.dispose();
    }
  });

  it("activates prepared local generations without retransmission, handles live vs disk no-op, path traversal, failure recovery, and restart", async () => {
    interface TestPlatform extends Park {
      http(request: Request): Response;
      tag(): string;
    }
    const sri = (seed: string) => `sha512-${createHash("sha512").update(seed).digest("base64")}`;
    const rtA = sri("runtime-gen-a");
    const hostA = sri("host-gen-a");
    const hostB = sri("host-gen-b");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-hmr-local-gen-"));
    dirs.push(root);
    const hmrDir = path.join(root, "hmr");
    const carriedDir = path.join(hmrDir, "store", "carried", "img1");
    fs.mkdirSync(path.join(carriedDir, "platform"), { recursive: true });
    fs.mkdirSync(path.join(carriedDir, "cli"), { recursive: true });
    fs.mkdirSync(path.join(carriedDir, "web"), { recursive: true });
    fs.mkdirSync(path.join(carriedDir, "assets", "a1"), { recursive: true });

    let createCount = 0;
    const counterFile = path.join(root, "creates.log");
    const platformSource = `
      import fs from "node:fs";
      import path from "node:path";
      const anySchema = {
        strictParse: (doc) => ({ ok: true, value: doc === undefined ? {} : doc }),
        describe: () => ({ kind: "any" }),
      };
      const iface = {
        kind: "iface", name: "platform", version: 1, context: anySchema,
        methods: ["park", "http", "tag"], children: {}, migrations: {},
      };
      const impl = {
        create(ctx, context) {
          fs.appendFileSync(${JSON.stringify(counterFile)}, "boot\\n");
          const hmr = ctx.resources.claim("test.host");
          const apDir = hmr.appPluginsDir();
          const marker = apDir ? fs.readFileSync(path.join(apDir, "marker.txt"), "utf8").trim() : "none";
          if (marker === "BOOM_C") throw new Error("broken local generation C");
          return {
            park: () => context,
            http: () => new Response(null, { status: 400 }),
            tag: () => marker,
          };
        },
      };
      export const hotPlatform = { id: "packaged", iface, impl, context: {} };
    `;
    fs.writeFileSync(path.join(carriedDir, "platform", "p1.mjs"), platformSource);
    fs.writeFileSync(path.join(carriedDir, "cli", "c1.mjs"), "export const cli = 1;\n");
    fs.writeFileSync(
      path.join(carriedDir, "web", "w1.webz"),
      zlib.gzipSync(
        Buffer.from(
          JSON.stringify({
            files: { "index.html": Buffer.from("<html>gen</html>").toString("base64") },
          }),
        ),
      ),
    );

    const writeGen = (id: string, marker: string, extra?: Record<string, unknown>) => {
      const genDir = path.join(hmrDir, "store", "generations", id);
      const apDir = path.join(genDir, "app-plugins");
      fs.mkdirSync(apDir, { recursive: true });
      fs.writeFileSync(
        path.join(apDir, "package.json"),
        JSON.stringify({ private: true, dependencies: {} }),
      );
      fs.writeFileSync(path.join(apDir, "marker.txt"), `${marker}\n`);
      fs.writeFileSync(
        path.join(genDir, "generation.json"),
        JSON.stringify(
          {
            schemaVersion: 1,
            id,
            platform: { bundle: "store/carried/img1/platform/p1.mjs" },
            cli: { bundle: "store/carried/img1/cli/c1.mjs" },
            web: { manifest: "store/carried/img1/web/w1.webz" },
            assets: { dir: "store/carried/img1/assets/a1" },
            appPlugins: { dir: `store/generations/${id}/app-plugins` },
            resident: { runtime: rtA, host: hostA },
            ...extra,
          },
          null,
          2,
        ),
      );
    };

    const genA = "a".repeat(32);
    const genB = "b".repeat(32);
    const genC = "c".repeat(32);
    const genEscape = "e".repeat(32);
    writeGen(genA, "gen-A");
    writeGen(genB, "gen-B");
    writeGen(genC, "BOOM_C");
    writeGen(genEscape, "escape", { appPlugins: { dir: "store/carried/img1/assets/a1" } });

    const packaged = {
      id: "packaged",
      iface: {
        kind: "iface",
        name: "platform",
        version: 1,
        context: {
          strictParse: (doc: unknown) => ({ ok: true, value: doc === undefined ? {} : doc }),
          describe: () => ({ kind: "any" }),
        },
        methods: ["park", "http", "tag"],
        children: {},
        migrations: {},
      },
      impl: {
        create(_ctx: unknown, context: unknown) {
          return {
            park: () => context,
            http: () => new Response(null, { status: 400 }),
            tag: () => "packaged",
          };
        },
      },
      context: {},
    } as never;

    const activateReq = (body: unknown) =>
      new Request(`http://localhost${HMR_UPGRADE_PATH}`, {
        method: "POST",
        headers: { "content-type": HMR_MANIFEST_UPGRADE_CONTENT_TYPE },
        body: new Uint8Array(zlib.gzipSync(Buffer.from(JSON.stringify(body)))),
      });

    const host = new HmrHost<TestPlatform>(root, packaged, { runtime: rtA, host: hostA });
    host.resources.register("test.host", host);
    const hmr = hmrControl(host, () => {});
    const boots = () =>
      fs.existsSync(counterFile)
        ? fs.readFileSync(counterFile, "utf8").trim().split("\n").filter(Boolean).length
        : 0;
    try {
      // 1. Activate genA.
      const resA = await hmr.endpoint(
        activateReq({ generation: genA, resident: { runtime: rtA, host: hostA } }),
      );
      expect(resA.status).toBe(200);
      expect((await hmr.current()).api.tag()).toBe("gen-A");
      expect(host.appPluginsDir()).toBe(
        path.join(hmrDir, "store", "generations", genA, "app-plugins"),
      );
      createCount = boots();
      expect(createCount).toBe(1);

      // 2. True live no-op (genA -> genA) returns 200 without re-booting or firing onLanded (no ADE reload).
      let landedCount = 0;
      const onLanded = () => {
        landedCount += 1;
      };
      const noop = await hmr.endpoint(
        activateReq({ generation: genA, resident: { runtime: rtA, host: hostA } }),
        onLanded,
      );
      expect(noop.status).toBe(200);
      expect((await noop.json()) as Record<string, unknown>).toMatchObject({
        status: "ok",
        unchanged: true,
        persisted: true,
      });
      expect(boots()).toBe(createCount);
      expect(landedCount).toBe(0);

      // 2b. Disk-repair no-op: harness.json damaged while live is still genA repairs disk without
      //     re-booting or firing onLanded.
      const savedHarnessA = fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8");
      fs.writeFileSync(path.join(hmrDir, "harness.json"), "{corrupt");
      const repair = await hmr.endpoint(
        activateReq({ generation: genA, resident: { runtime: rtA, host: hostA } }),
        onLanded,
      );
      expect(repair.status).toBe(200);
      expect((await repair.json()) as Record<string, unknown>).toMatchObject({
        status: "ok",
        unchanged: true,
        persisted: true,
      });
      expect(boots()).toBe(createCount);
      expect(landedCount).toBe(0);
      expect(
        (
          JSON.parse(fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8")) as {
            generation?: string;
          }
        ).generation,
      ).toBe(genA);
      fs.writeFileSync(path.join(hmrDir, "harness.json"), savedHarnessA);

      // 3. Disk-vs-live disagreement: harness.json on disk already points to genB while live is genA.
      //    Activation MUST NOT skip; it must switch live to genB.
      const diskHarness = JSON.parse(
        fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8"),
      ) as Record<string, unknown>;
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify(
          {
            ...diskHarness,
            generation: genB,
            appPlugins: { dir: `store/generations/${genB}/app-plugins` },
          },
          null,
          2,
        ),
      );
      const resB = await hmr.endpoint(
        activateReq({ generation: genB, resident: { runtime: rtA, host: hostA } }),
      );
      expect(resB.status).toBe(200);
      expect((await hmr.current()).api.tag()).toBe("gen-B");
      expect(boots()).toBe(createCount + 1);
      const harnessB = fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8");

      // 4. Rejects arbitrary paths, non-hex ids, hybrid payloads, escaping appPlugins, and stale pins.
      for (const badBody of [
        { generation: "../escape", resident: { runtime: rtA, host: hostA } },
        { generation: "/etc/passwd", resident: { runtime: rtA, host: hostA } },
        { generation: genB, platform: "x", resident: { runtime: rtA, host: hostA } },
        { generation: genEscape, resident: { runtime: rtA, host: hostA } },
      ]) {
        const bad = await hmr.endpoint(activateReq(badBody));
        expect(bad.status).toBe(400);
      }
      const stale = await hmr.endpoint(
        activateReq({ generation: genA, resident: { runtime: rtA, host: hostB } }),
      );
      expect(stale.status).toBe(409);

      // 5. Broken genC fails boot, recovers live genB, and preserves harness.json pointing to genB.
      const resC = await hmr.endpoint(
        activateReq({ generation: genC, resident: { runtime: rtA, host: hostA } }),
      );
      expect(resC.status).toBe(400);
      expect((await hmr.current()).api.tag()).toBe("gen-B");
      expect(host.appPluginsDir()).toBe(
        path.join(hmrDir, "store", "generations", genB, "app-plugins"),
      );
      expect(fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8")).toBe(harnessB);

      // 5b. Read-only manifest commit keeps new instance live with explicit persisted: false,
      //     preserves previous harness.json on disk, and restart restores durable genB.
      const genD = "dddddddddddddddddddddddddddddddd";
      writeGen(genD, "gen-D");
      fs.chmodSync(hmrDir, 0o555);
      try {
        const resReadOnly = await hmr.endpoint(
          activateReq({ generation: genD, resident: { runtime: rtA, host: hostA } }),
          onLanded,
        );
        expect(resReadOnly.status).toBe(200);
        expect((await resReadOnly.json()) as Record<string, unknown>).toMatchObject({
          status: "ok",
          persisted: false,
        });
        expect(landedCount).toBe(1);
        expect((await hmr.current()).api.tag()).toBe("gen-D");
        expect(fs.readFileSync(path.join(hmrDir, "harness.json"), "utf8")).toBe(harnessB);
      } finally {
        fs.chmodSync(hmrDir, 0o755);
      }
    } finally {
      host.dispose();
    }

    // 6. Restart resumes genB directly from harness.json.
    const restarted = new HmrHost<TestPlatform>(root, packaged, { runtime: rtA, host: hostA });
    restarted.resources.register("test.host", restarted);
    try {
      expect((await restarted.ensure()).api.tag()).toBe("gen-B");
      expect(restarted.appPluginsDir()).toBe(
        path.join(hmrDir, "store", "generations", genB, "app-plugins"),
      );
    } finally {
      restarted.dispose();
    }
  });
});
