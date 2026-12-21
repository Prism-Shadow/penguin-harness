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
});
