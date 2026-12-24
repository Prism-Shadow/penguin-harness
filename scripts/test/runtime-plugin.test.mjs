import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import * as tar from "tar";
import { packInstaller } from "../pack-installer.mjs";

const execFileAsync = promisify(execFile);
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TARGET = `${process.platform}-${process.arch}`;
const SERVER_DIST_REL = "lib/node_modules/@prismshadow/penguin-server/dist";

async function packDirTgz(rootDir, topName) {
  const tmpFile = path.join(path.dirname(rootDir), `${topName}-${Date.now()}-${Math.random()}.tgz`);
  await tar.c({ gzip: true, cwd: path.dirname(rootDir), file: tmpFile }, [path.basename(rootDir)]);
  const bytes = await fs.readFile(tmpFile);
  await fs.rm(tmpFile, { force: true });
  const digest = createHash("sha512").update(bytes).digest();
  return { bytes, integrity: `sha512-${digest.toString("base64")}`, blobKey: digest.toString("base64url") };
}

/** Copies npm deps from pnpm virtual store into a staged fixture `lib/node_modules`. */
async function copyNpmDeps(srcNm, destNm, deps) {
  const seen = new Set();
  const walk = async (pkgPath) => {
    const real = await fs.realpath(pkgPath);
    if (seen.has(real) || !real.includes(`${path.sep}.pnpm${path.sep}`)) return;
    seen.add(real);
    const parent = path.basename(path.dirname(real)).startsWith("@") ? path.dirname(path.dirname(real)) : path.dirname(real);
    for (const entry of await fs.readdir(parent)) {
      if (entry === ".bin" || entry.startsWith("@prismshadow")) continue;
      const items = entry.startsWith("@")
        ? (await fs.readdir(path.join(parent, entry))).map((sub) => [path.join(parent, entry, sub), path.join(destNm, entry, sub)])
        : [[path.join(parent, entry), path.join(destNm, entry)]];
      for (const [src, dst] of items) {
        if (!(await fs.lstat(dst).catch(() => null))) {
          await fs.mkdir(path.dirname(dst), { recursive: true });
          await fs.cp(src, dst, { recursive: true, dereference: true });
        }
        await walk(src);
      }
    }
  };
  for (const dep of deps) await walk(path.join(srcNm, dep));
}

/**
 * Lightweight Server entry exercising the REAL `acquireRootOwner`, REAL `HmrHost` + `hmrMain`,
 * REAL `onboarding-app.js` standalone PlatformBundle, and REAL `hmr.reload()` hot-swap to the
 * release's PlatformBundle (`p1.mjs`) on the exact same PID and port — with ZERO onboarding logic!
 */
const GENERIC_HMR_HOST_INDEX = `
import http from "node:http";
import { acquireRootOwner } from "./lock.js";
import { HmrHost, hmrMain } from "@prismshadow/penguin-hmr";

const home = process.env.PENGUIN_HOME;
const claim = await acquireRootOwner(home);
if (!claim.ok) { console.error("RootInUse"); process.exit(3); }

const fallback = {
  id: "fallback",
  standalone: true,
  iface: { kind: "iface", name: "platform", version: 1, context: { strictParse: (d) => ({ ok: true, value: d ?? {} }), describe: () => ({ kind: "any" }) }, methods: ["park", "http"], children: {}, migrations: {} },
  impl: { create: () => ({ park: () => ({}), http: () => null, business: () => null }) },
  context: {},
};

let hmr;
const host = new HmrHost(home, fallback);
const srv = http.createServer(async (req, res) => {
  if (!hmr) return res.writeHead(503).end("starting");
  const url = new URL(req.url || "/", "http://" + (req.headers.host || "localhost"));
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v) headers.set(k, Array.isArray(v) ? v.join(",") : v);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => r(Buffer.concat(c))); });
  const inst = await hmr.current();
  const resp = await inst.api.http?.(new Request(url, { method: req.method, headers, body }));
  if (resp) {
    res.writeHead(resp.status, Object.fromEntries(resp.headers.entries())).end(Buffer.from(await resp.arrayBuffer()));
    return;
  }
  const web = host.resolveWebSource();
  const file = web?.kind === "mem" ? web.files.get(url.pathname === "/" ? "index.html" : url.pathname.slice(1)) : null;
  if (file) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(file);
    return;
  }
  res.writeHead(404).end("not found");
});

await new Promise((r) => srv.listen(Number(process.env.PORT || 0), process.env.HOST || "127.0.0.1", r));
const port = srv.address().port;
claim.owner.publish({ pid: process.pid, port, startedAt: new Date().toISOString() });
host.resources.register("platform.config", { root: home, host: "127.0.0.1", port });
host.resources.register("platform.hmr", host);

const shutdown = () => { host.dispose(); srv.close(() => { claim.owner.release(); process.exit(0); }); };
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await hmrMain(
  host,
  (inst) => {
    if (inst.api.business?.()) {
      console.log("HARNESS_READY port=" + port + " pid=" + process.pid + " id=" + host.currentImplId());
    }
  },
  async (ctl) => {
    hmr = ctl;
    host.resources.register("platform.hmrControl", ctl);
  },
);
`;

const REAL_RELEASE_PLATFORM_BUNDLE = `
const anySchema = { strictParse: (d) => ({ ok: true, value: d ?? {} }), describe: () => ({ kind: "any" }) };
export const hotPlatform = {
  id: "release-harness-v1",
  iface: { kind: "iface", name: "platform", version: 1, context: anySchema, methods: ["park", "http"], children: {}, migrations: {} },
  impl: {
    create(ctx) {
      const cfg = ctx.resources.claim("platform.config");
      return {
        park: () => ({ motd: "ready" }),
        business: () => ({ ok: true }),
        async http(request) {
          if (new URL(request.url).pathname === "/api/test/state") {
            return Response.json({ pid: process.pid, port: cfg.port, app: "release-harness-v1" });
          }
          return null;
        },
      };
    },
  },
  context: {},
};
`;

async function createReleaseFixture(baseDir) {
  const blobs = new Map();
  const packages = [];
  const addPkg = async (role, name, version, topDir, buildFiles) => {
    const stage = await fs.mkdtemp(path.join(baseDir, `pkg-${role}-`));
    const root = path.join(stage, topDir);
    await fs.mkdir(root, { recursive: true });
    await buildFiles(root);
    const packed = await packDirTgz(root, topDir);
    blobs.set(packed.blobKey, packed.bytes);
    packages.push({ role, name, version, integrity: packed.integrity });
    return { role, name, version, ...packed };
  };

  await addPkg("runtime", `@prismshadow/penguin-runtime-node-${TARGET}`, "24.18.0", "package", async (root) => {
    await fs.mkdir(path.join(root, "bin"), { recursive: true });
    await fs.copyFile(process.execPath, path.join(root, "bin", "node"));
    await fs.chmod(path.join(root, "bin", "node"), 0o755);
    await fs.writeFile(path.join(root, "package.json"), JSON.stringify({ name: `@prismshadow/penguin-runtime-node-${TARGET}`, version: "24.18.0" }));
  });

  const serverDistSrc = path.join(REPO, "packages/server/dist");
  const host = await addPkg("host", `@prismshadow/penguin-host-${TARGET}`, "0.2.23", "penguin", async (root) => {
    await fs.writeFile(path.join(root, "package-manifest.json"), JSON.stringify({ schemaVersion: 1, target: TARGET }));
    await fs.mkdir(path.join(root, SERVER_DIST_REL, "app-plugins"), { recursive: true });
    await fs.writeFile(path.join(root, "lib", "package.json"), JSON.stringify({ name: "penguin-host-fixture", version: "0.2.23", type: "module" }));
    await fs.writeFile(path.join(root, SERVER_DIST_REL, "app-plugins", "package.json"), JSON.stringify({ private: true, dependencies: { "@prismshadow/penguin-library-setting": "0.2.23" } }));
    for (const f of await fs.readdir(serverDistSrc)) {
      if (f !== "app-plugins" && f !== "docs") {
        await fs.cp(path.join(serverDistSrc, f), path.join(root, SERVER_DIST_REL, f), { recursive: true });
      }
    }
    await fs.writeFile(path.join(root, "lib/node_modules/@prismshadow/penguin-server/package.json"), JSON.stringify({ name: "@prismshadow/penguin-server", version: "0.2.23", type: "module" }));
    for (const ws of ["core", "hmr"]) {
      const dst = path.join(root, "lib/node_modules/@prismshadow", `penguin-${ws}`);
      await fs.mkdir(dst, { recursive: true });
      await fs.copyFile(path.join(REPO, `packages/${ws}/package.json`), path.join(dst, "package.json"));
      await fs.cp(path.join(REPO, `packages/${ws}/dist`), path.join(dst, "dist"), { recursive: true });
    }
    for (const lib of ["cli", "machine", "workbench"]) {
      const dst = path.join(root, "lib/node_modules/@prismshadow", `penguin-library-${lib}`);
      await fs.mkdir(dst, { recursive: true });
      await fs.copyFile(path.join(REPO, `library/${lib}/package.json`), path.join(dst, "package.json"));
      await fs.cp(path.join(REPO, `library/${lib}/dist`), path.join(dst, "dist"), { recursive: true });
    }
    // Ship the standard Onboarding Workbench plugin (`plugins/onboarding`).
    const onboardPluginDst = path.join(root, "lib/plugins/node_modules/@penguinharness/onboarding");
    await fs.mkdir(onboardPluginDst, { recursive: true });
    await fs.copyFile(path.join(REPO, "plugins/onboarding/package.json"), path.join(onboardPluginDst, "package.json"));
    await fs.cp(path.join(REPO, "plugins/onboarding/workbenches"), path.join(onboardPluginDst, "workbenches"), { recursive: true });
    await copyNpmDeps(path.join(REPO, "library/machine/node_modules"), path.join(root, "lib/node_modules"), ["semver", "tar"]);
    await copyNpmDeps(path.join(REPO, "packages/server/node_modules"), path.join(root, "lib/node_modules"), ["fs-native-extensions"]);
    await copyNpmDeps(path.join(REPO, "packages/core/node_modules"), path.join(root, "lib/node_modules"), ["arktype"]);
    await fs.writeFile(path.join(root, SERVER_DIST_REL, "index.js"), GENERIC_HMR_HOST_INDEX);
  });

  await addPkg("web", "@prismshadow/penguin-web", "0.2.23", "penguin", async (root) => {
    await fs.mkdir(path.join(root, "web"), { recursive: true });
    await fs.writeFile(path.join(root, "web", "index.html"), "<html>web</html>");
  });

  const setting = await addPkg("library", "@prismshadow/penguin-library-setting", "0.2.23", "package", async (root) => {
    await fs.writeFile(path.join(root, "package.json"), JSON.stringify({ name: "@prismshadow/penguin-library-setting", version: "0.2.23", type: "module", exports: { ".": "./dist/index.js" } }));
    await fs.mkdir(path.join(root, "dist"), { recursive: true });
    await fs.writeFile(path.join(root, "dist", "index.js"), "export const setting = true;\n");
  });

  await addPkg("asset", "@prismshadow/penguin-assets-hmr", "0.2.23", "penguin", async (root) => {
    const hmr = path.join(root, "lib/dist/hmr");
    for (const d of ["store/platform", "store/cli", "store/web", "store/assets/a1"]) {
      await fs.mkdir(path.join(hmr, d), { recursive: true });
    }
    await fs.writeFile(path.join(hmr, "store/platform/p1.mjs"), REAL_RELEASE_PLATFORM_BUNDLE);
    await fs.writeFile(path.join(hmr, "store/cli/c1.mjs"), "export async function cli() {}\n");
    await fs.writeFile(path.join(hmr, "store/web/w1.json.gz"), gzipSync(JSON.stringify({ files: { "index.html": Buffer.from("<html>Harness Ready</html>").toString("base64") } })));
    await fs.writeFile(path.join(hmr, "harness.json"), JSON.stringify({
      platform: { bundle: "store/platform/p1.mjs" },
      cli: { bundle: "store/cli/c1.mjs" },
      web: { manifest: "store/web/w1.json.gz" },
      assets: { dir: "store/assets/a1" },
      source: { repo: "test", revision: "rev1" },
    }));
  });

  const manifestPath = path.join(baseDir, "manifest.json");
  await fs.writeFile(manifestPath, JSON.stringify({ schemaVersion: 1, version: "0.2.23", target: TARGET, main: host.name, packages }, null, 2));
  return { manifestPath, blobs, setting };
}

async function startRegistry(blobs, onBlob) {
  const hits = new Map();
  const server = http.createServer((req, res) => {
    const match = /^\/blob\/v1\/sha512:([A-Za-z0-9_-]+)$/.exec(req.url || "");
    if (!match) return res.writeHead(404).end();
    const key = match[1];
    hits.set(key, (hits.get(key) || 0) + 1);
    if (onBlob?.(key, req, res)) return;
    const bytes = blobs.get(key);
    if (!bytes) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "application/octet-stream" }).end(bytes);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, hits, close: () => new Promise((r) => server.close(r)) };
}

const pathWithoutNode = () => (process.env.PATH || "").split(path.delimiter).filter((d) => d && !d.includes("node")).join(path.delimiter);

test("M3 clean architecture: Onboarding is an ordinary PlatformBundle swapped via HmrHost.reload()", async (t) => {
  if (process.platform === "win32") return;
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-m3-clean-"));
  t.after(() => fs.rm(work, { recursive: true, force: true }));

  const fixture = await createReleaseFixture(work);
  const { scriptPath, installerPath } = await packInstaller({ outDir: path.join(work, "packed"), manifestPath: fixture.manifestPath });

  await t.test("installer.mjs is minimal and does not bundle onboarding-app, lock, or carried-store", async () => {
    const text = await fs.readFile(installerPath, "utf8");
    assert.ok(!text.includes("completeRelease"), "installer.mjs must not bundle completeRelease");
    assert.ok(!text.includes("layCarriedStore"), "installer.mjs must not bundle carried-store");
  });

  await t.test("unattended install.sh --manifest works with no system Node and reuses blob cache", async () => {
    const reg = await startRegistry(fixture.blobs);
    t.after(() => reg.close());
    const installDir = path.join(work, "unattended-install");
    const homeDir = path.join(work, "unattended-home");
    const env = { ...process.env, PATH: pathWithoutNode(), PENGUIN_INSTALL_DIR: installDir, PENGUIN_HOME: homeDir };

    const { stdout } = await execFileAsync("sh", [scriptPath, "--manifest", fixture.manifestPath, "--registry", reg.url, "--no-modify-path"], { env });
    assert.match(stdout, /PenguinHarness 0\.2\.23 installed/);
    assert.ok(await fs.stat(path.join(installDir, "lib/dist/server.js")));
    assert.ok(await fs.stat(path.join(installDir, "lib/.install-identity.json")));
    assert.ok(await fs.stat(path.join(homeDir, "hmr/harness.json")));
    assert.equal(reg.hits.get(fixture.setting.blobKey), 1);

    await execFileAsync("sh", [scriptPath, "--manifest", fixture.manifestPath, "--registry", reg.url, "--no-modify-path"], { env });
    assert.equal(reg.hits.get(fixture.setting.blobKey), 1, "warm install must reuse blob cache");
  });

  await t.test("fresh --start boots Onboarding as ordinary PlatformBundle, retries 503, and hot-swaps via hmr.reload()", async () => {
    let failSetting = true;
    const reg = await startRegistry(fixture.blobs, (key, _req, res) => {
      if (key === fixture.setting.blobKey && failSetting) {
        res.writeHead(503).end("setting unavailable");
        return true;
      }
      return false;
    });
    t.after(() => reg.close());

    const installDir = path.join(work, "onboard-install");
    const homeDir = path.join(work, "onboard-home");
    const child = spawn("sh", [scriptPath, "--manifest", fixture.manifestPath, "--registry", reg.url, "--no-modify-path", "--start"], {
      env: { ...process.env, PATH: pathWithoutNode(), PENGUIN_INSTALL_DIR: installDir, PENGUIN_HOME: homeDir, PORT: "0", HOST: "127.0.0.1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d) => (output += d.toString()));
    child.stderr.on("data", (d) => (output += d.toString()));
    t.after(() => child.kill("SIGTERM"));

    const waitForOutput = async (re, timeoutMs = 20_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const m = re.exec(output);
        if (m) return m;
        if (child.exitCode !== null) throw new Error(`installer exited early (${child.exitCode}):\n${output}`);
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`timed out waiting for ${re}:\n${output}`);
    };

    const [, , portStr, token] = await waitForOutput(/Onboarding: (http:\/\/localhost:(\d+)\/#token=([A-Za-z0-9_-]+))/);
    const port = Number(portStr);
    const base = `http://localhost:${port}`;

    // 1. Standard Workbench `ui/index.html` is served at `/` by `library/workbench/standalone`.
    const pageRes = await fetch(`${base}/`);
    assert.equal(pageRes.status, 200);
    assert.ok((await pageRes.text()).includes("Install Penguin Harness"));

    // 2. Onboarding Workbench's `/api/status` reports 503 error; `/api/retry` recovers.
    let status;
    for (let i = 0; i < 60; i++) {
      const r = await fetch(`${base}/api/status`, { headers: { "x-penguin-bootstrap-token": token } });
      assert.equal(r.status, 200);
      status = await r.json();
      if (status.phase === "error") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(status.phase, "error");
    assert.equal(status.name, fixture.setting.name);

    failSetting = false;
    const retryRes = await fetch(`${base}/api/retry`, { method: "POST", headers: { "x-penguin-bootstrap-token": token } });
    assert.equal(retryRes.status, 202);

    // 3. `hmr.reload()` hot-swaps Onboarding Workbench out and boots `release-harness-v1` on the exact same PID & port!
    const readyMatch = await waitForOutput(/HARNESS_READY port=(\d+) pid=(\d+) id=release-harness-v1/);
    assert.equal(Number(readyMatch[1]), port);
    const state = await (await fetch(`${base}/api/test/state`)).json();
    assert.equal(state.pid, Number(readyMatch[2]));
    assert.equal(state.port, port);
    assert.equal(state.app, "release-harness-v1");

    // 4. `/` now serves the real release's web, and Onboarding Workbench's `/api/status` is completely gone (404).
    assert.equal(await (await fetch(`${base}/`)).text(), "<html>Harness Ready</html>");
    assert.equal((await fetch(`${base}/api/status`, { headers: { "x-penguin-bootstrap-token": token } })).status, 404);

    // 5. While this Server owns Home, unattended reinstall refuses cleanly.
    const busyRun = await execFileAsync("sh", [scriptPath, "--manifest", fixture.manifestPath, "--registry", reg.url, "--no-modify-path"], {
      env: { ...process.env, PATH: pathWithoutNode(), PENGUIN_INSTALL_DIR: installDir, PENGUIN_HOME: homeDir },
    }).then(() => ({ ok: true, stderr: "" }), (err) => ({ ok: false, stderr: String(err.stderr || err.message) }));
    assert.equal(busyRun.ok, false);
    assert.match(busyRun.stderr, /in use by a live PenguinHarness server/i);
  });

  await t.test("tampered blob bytes are rejected and never poison the cache", async () => {
    const badBlobs = new Map(fixture.blobs);
    badBlobs.set(fixture.setting.blobKey, Buffer.from("tampered-bytes"));
    const reg = await startRegistry(badBlobs);
    t.after(() => reg.close());
    const installDir = path.join(work, "bad-blob-install");
    const homeDir = path.join(work, "bad-blob-home");

    const res = await execFileAsync("sh", [scriptPath, "--manifest", fixture.manifestPath, "--registry", reg.url, "--no-modify-path"], {
      env: { ...process.env, PATH: pathWithoutNode(), PENGUIN_INSTALL_DIR: installDir, PENGUIN_HOME: homeDir },
    }).then(() => ({ ok: true, stderr: "" }), (err) => ({ ok: false, stderr: String(err.stderr || err.message) }));
    assert.equal(res.ok, false);
    assert.match(res.stderr, /SHA-512 mismatch/);
    await assert.rejects(fs.stat(path.join(installDir, ".cache/blobs", `sha512-${fixture.setting.blobKey}.tgz`)), { code: "ENOENT" });
  });
});
