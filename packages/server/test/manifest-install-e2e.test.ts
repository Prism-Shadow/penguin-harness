/**
 * End-to-end test driving the REAL shipped server entry (`packages/server/dist/index.js`)
 * against an empty `PENGUIN_HOME` using an immutable `manifest.json` composed by M1
 * (`scripts/pack-harness-release.mjs`) and real `npm pack` tarballs (including real
 * `@prismshadow/penguin-library-setting`, real `@penguinharness/onboarding`, real
 * `@prismshadow/penguin-web`, and real `@prismshadow/penguin-server`).
 *
 * Proves:
 * 1. Invalid/unsupported `manifest.main` (e.g. a library role) fails loudly at cold start.
 * 2. Empty `PENGUIN_HOME` reaches Onboarding through the single `#2239` listener / `HmrHost`
 *    (no duplicate server, no `HMR_TEST_PLUGINS_RESOURCE_ID`, no `PENGUIN_ALLOW_CORE_BOOT`).
 * 3. Ordinary auth holds (`/api/onboarding/status` -> 401 without cookie, real `/api/auth/claim`
 *    mints `HttpOnly` cookie, cross-origin retry -> 403, same-origin retry -> 202 after 503).
 * 4. In-place `reassemble()` promotes to full `PlatformModule` on the same PID, port, Home,
 *    and session cookie, provisioning `default_project` and serving the installed Web App.
 * 5. Restarting `dist/index.js` on the same Home skips Onboarding and keeps the session valid.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { packageTarballUrl } from "../src/install/fetch.js";
import { libraryPluginPackages } from "../../../scripts/lib/app-plugins.mjs";
import { packHarnessRelease } from "../../../scripts/pack-harness-release.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const SERVER_ENTRY = path.join(REPO_ROOT, "packages", "server", "dist", "index.js");
const CLI_ENTRY = path.join(REPO_ROOT, "packages", "cli", "dist", "penguin.js");
const WEB_MARKER = "<!-- manifest-web-marker -->";
const APP_MARKER = "manifest-setting";
const APP_MARKER_V2 = "manifest-setting-v2";

interface PackedResult {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
  readonly filePath: string;
  readonly bytes: Buffer;
}

function npmPack(pkgDir: string, outDir: string): PackedResult {
  const stdout = execFileSync("npm", ["pack", "--json", "--pack-destination", outDir], {
    cwd: pkgDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = JSON.parse(stdout) as Array<{
    name: string;
    version: string;
    filename: string;
    integrity: string;
  }>;
  const entry = parsed[0];
  if (!entry) throw new Error(`npm pack returned no entry for ${pkgDir}`);
  const filePath = path.join(outDir, entry.filename);
  const bytes = fs.readFileSync(filePath);
  const integrity =
    entry.integrity || `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return { name: entry.name, version: entry.version, integrity, filePath, bytes };
}

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("expected Set-Cookie header");
  expect(raw.toLowerCase()).toContain("httponly");
  return raw.split(";")[0]!;
}

interface RunningProc {
  child: ChildProcess;
  output: () => string;
  waitForOutput: (pattern: RegExp, timeoutMs?: number) => Promise<RegExpExecArray>;
  stop: () => Promise<number | null>;
}

function spawnNode(entry: string, args: string[], env: Record<string, string>): RunningProc {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", entry, ...args], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: env.PENGUIN_HOME ?? os.tmpdir(),
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let buf = "";
  const append = (chunk: Buffer) => {
    buf += chunk.toString("utf8");
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return {
    child,
    output: () => buf,
    waitForOutput: (pattern, timeoutMs = 60_000) =>
      new Promise<RegExpExecArray>((resolve, reject) => {
        const started = Date.now();
        const check = () => {
          const match = pattern.exec(buf);
          if (match) {
            resolve(match);
            return;
          }
          if (child.exitCode !== null) {
            reject(new Error(`server exited early (${child.exitCode}):\n${buf}`));
            return;
          }
          if (Date.now() - started > timeoutMs) {
            reject(new Error(`timed out waiting for ${pattern}:\n${buf}`));
            return;
          }
          setTimeout(check, 50);
        };
        check();
      }),
    stop: () =>
      new Promise<number | null>((resolve) => {
        if (child.exitCode !== null) {
          resolve(child.exitCode);
          return;
        }
        const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
        timer.unref?.();
        child.once("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
        child.kill("SIGTERM");
      }),
  };
}

function spawnServer(env: Record<string, string>): RunningProc {
  return spawnNode(SERVER_ENTRY, [], env);
}

function spawnCliWeb(port: string, env: Record<string, string>): RunningProc {
  return spawnNode(CLI_ENTRY, ["web", "--no-open", "--host", "127.0.0.1", "--port", port], env);
}

async function waitForPortFile(
  proc: RunningProc,
  portFile: string,
  timeoutMs = 60_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (!fs.existsSync(portFile)) {
    if (proc.child.exitCode !== null) {
      throw new Error(`server exited early (${proc.child.exitCode}):\n${proc.output()}`);
    }
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${portFile}:\n${proc.output()}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return fs.readFileSync(portFile, "utf8").trim();
}

/** Poll only the public status route: 404 means the full application took over. */
function onboarding(url: string, cookie: string) {
  const status = () => fetch(`${url}/api/onboarding/status`, { headers: { cookie } });
  return {
    async failure() {
      return vi.waitUntil(
        async () => {
          const res = await status();
          if (!res.ok) return false;
          const body = (await res.json()) as {
            phase: string;
            name: string;
            failedAt?: string;
            error?: string;
          };
          return body.phase === "error" && body;
        },
        { timeout: 60_000, interval: 100 },
      );
    },
    async retry(origin = url) {
      const response = await fetch(`${url}/api/onboarding/retry`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: "{}",
      });
      return response.status;
    },
    promoted: () =>
      vi.waitUntil(async () => (await status()).status === 404, { timeout: 90_000, interval: 150 }),
  };
}

describe("M3 shipped cold-start manifest install via dist/index.js", { timeout: 180_000 }, () => {
  it("respects manifest.main, reaches Onboarding on an empty Home, retries 503, promotes in-place, and skips Onboarding on restart", async () => {
    expect(fs.existsSync(SERVER_ENTRY)).toBe(true);
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-m3-shipped-e2e-"));
    const tarballsDir = path.join(work, "tarballs");
    const homeDir = path.join(work, "home");
    const releaseDir = path.join(work, "release");
    await fsp.mkdir(tarballsDir, { recursive: true });
    await fsp.mkdir(homeDir, { recursive: true });
    await fsp.mkdir(releaseDir, { recursive: true });

    const target = `${process.platform}-${process.arch}`;
    const runtimePkgName = `@prismshadow/penguin-runtime-node-${target}`;
    // Node binary itself is not packaged in this monorepo; digest the real running binary.
    const runtimeDigest = `sha512-${createHash("sha512").update(fs.readFileSync(process.execPath)).digest("base64")}`;
    const nodeVersion = process.versions.node;

    const tarballMap = new Map<string, Buffer>();
    const index: Array<{ name: string; version: string; integrity: string }> = [
      { name: runtimePkgName, version: nodeVersion, integrity: runtimeDigest },
    ];
    const releasePackages: Array<{ role: string; name: string; version: string }> = [
      { role: "runtime", name: runtimePkgName, version: nodeVersion },
    ];

    const addPacked = (role: string, packed: PackedResult) => {
      index.push({ name: packed.name, version: packed.version, integrity: packed.integrity });
      releasePackages.push({ role, name: packed.name, version: packed.version });
      const pathname = new URL(
        packageTarballUrl("http://127.0.0.1", { name: packed.name, version: packed.version }),
      ).pathname;
      tarballMap.set(pathname, packed.bytes);
    };

    // Stamp distinguishable markers into temp copies of real built web and library-setting
    // so HTTP checks prove BOTH the installed web-dist and installed app-plugins loaded.
    const webCopy = path.join(work, "manifest-web");
    await fsp.mkdir(webCopy, { recursive: true });
    await fsp.cp(
      path.join(REPO_ROOT, "packages", "web", "package.json"),
      path.join(webCopy, "package.json"),
    );
    await fsp.cp(path.join(REPO_ROOT, "packages", "web", "dist"), path.join(webCopy, "dist"), {
      recursive: true,
    });
    const expectedWebHtml =
      fs.readFileSync(path.join(webCopy, "dist", "index.html"), "utf8") + `\n${WEB_MARKER}\n`;
    await fsp.writeFile(path.join(webCopy, "dist", "index.html"), expectedWebHtml, "utf8");

    const settingCopy = path.join(work, "manifest-setting");
    await fsp.cp(path.join(REPO_ROOT, "library", "setting"), settingCopy, {
      recursive: true,
      filter: (src) =>
        !src.includes("node_modules") &&
        !src.includes(`${path.sep}src${path.sep}`) &&
        !src.includes(`${path.sep}test${path.sep}`),
    });
    const settingDist = path.join(settingCopy, "dist");
    const patchSettingMarker = (distDir: string, marker: string): void => {
      let patchedCount = 0;
      for (const entry of fs.readdirSync(distDir)) {
        if (!entry.endsWith(".js")) continue;
        const full = path.join(distDir, entry);
        const src = fs.readFileSync(full, "utf8");
        const m =
          /\b(?:const|let)\s+body\s*=\s*\{\s*languages:\s*languages\(\)\.list\(\)\s*\};/.exec(src);
        if (m) {
          fs.writeFileSync(
            full,
            src.replace(m[0], `c.header("x-penguin-app-source", "${marker}"); ${m[0]}`),
            "utf8",
          );
          patchedCount += 1;
        }
      }
      expect(patchedCount).toBeGreaterThan(0);
      expect(fs.readFileSync(path.join(distDir, "app-plugin.js"), "utf8")).toContain(marker);
    };
    patchSettingMarker(settingDist, APP_MARKER);

    addPacked("host", npmPack(path.join(REPO_ROOT, "packages", "server"), tarballsDir));
    addPacked("web", npmPack(webCopy, tarballsDir));
    addPacked("plugin", npmPack(path.join(REPO_ROOT, "plugins", "onboarding"), tarballsDir));

    const allLibs = libraryPluginPackages(REPO_ROOT);
    for (const lib of allLibs) {
      const dir = lib.name === "@prismshadow/penguin-library-setting" ? settingCopy : lib.dir;
      addPacked("library", npmPack(dir, tarballsDir));
    }

    const publish = async (version: string, main = "@penguinharness/onboarding") => {
      const dir = path.join(releaseDir, version, main);
      await fsp.mkdir(dir, { recursive: true });
      const indexPath = path.join(dir, "INDEX.json");
      const releasePath = path.join(dir, "RELEASE.json");
      const release = { version, target, main, packages: releasePackages };
      await fsp.writeFile(indexPath, JSON.stringify(index));
      await fsp.writeFile(releasePath, JSON.stringify(release));
      return packHarnessRelease({ releasePath, indexPath, outDir: dir });
    };
    const badManifestPath = await publish("0.2.23", "@prismshadow/penguin-library-setting");
    const manifestPath = await publish("0.2.23");

    // Real local HTTP registry serving stock npm-pack tarballs with transient 503s on Db and Setting.
    let failedDbOnce = false;
    let dbRequests = 0;
    let failedSettingOnce = false;
    let registryRequests = 0;
    const registryServer = http.createServer((req, res) => {
      registryRequests += 1;
      const reqPath = req.url ?? "/";
      if (reqPath.includes("penguin-library-db")) {
        dbRequests += 1;
        if (!failedDbOnce) {
          failedDbOnce = true;
          res.writeHead(503, { "content-type": "text/plain" });
          res.end("Transient upstream 503");
          return;
        }
      }
      if (!failedSettingOnce && reqPath.includes("penguin-library-setting")) {
        failedSettingOnce = true;
        res.writeHead(503, { "content-type": "text/plain" });
        res.end("Transient upstream 503");
        return;
      }
      const bytes = tarballMap.get(reqPath);
      if (!bytes) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, {
        "content-type": "application/gzip",
        "content-length": String(bytes.length),
      });
      res.end(bytes);
    });
    await new Promise<void>((resolve) => registryServer.listen(0, "127.0.0.1", resolve));
    const registryUrl = `http://127.0.0.1:${(registryServer.address() as AddressInfo).port}`;

    let proc: RunningProc | undefined;
    try {
      // 1. Disallowed manifest.main (library role) fails closed at cold start.
      const badHome = path.join(work, "bad-home");
      await fsp.mkdir(badHome, { recursive: true });
      const badProc = spawnServer({
        PENGUIN_HOME: badHome,
        PENGUIN_RELEASE_MANIFEST: badManifestPath,
        PENGUIN_RELEASE_REGISTRY: registryUrl,
        HOST: "127.0.0.1",
        PORT: "0",
      });
      const badExitCode = await new Promise<number | null>((resolve, reject) => {
        if (badProc.child.exitCode !== null) {
          resolve(badProc.child.exitCode);
          return;
        }
        const timer = setTimeout(() => {
          badProc.child.kill("SIGKILL");
          reject(new Error(`bad main server did not exit in time:\n${badProc.output()}`));
        }, 30_000);
        badProc.child.once("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
      expect(badExitCode).not.toBe(0);
      expect(badProc.output()).toContain("cannot be started by this host");

      // 2. Empty Home boots real dist/index.js -> Onboarding -> 503 -> Retry -> promote.
      proc = spawnServer({
        PENGUIN_HOME: homeDir,
        PENGUIN_RELEASE_MANIFEST: manifestPath,
        PENGUIN_RELEASE_REGISTRY: registryUrl,
        HOST: "127.0.0.1",
        PORT: "0",
      });
      const startedMatch = await proc.waitForOutput(/penguin-server started: (http:\/\/[^\s]+)/);
      const claimMatch = await proc.waitForOutput(
        /(http:\/\/[^\s]+\/api\/auth\/claim\?token=[^\s]+)/,
      );
      const baseUrl = startedMatch[1]!;
      const claimUrl = claimMatch[1]!;
      const pidBefore = proc.child.pid;
      const portBefore = new URL(baseUrl).port;

      // Ordinary auth holds before claim.
      expect((await fetch(`${baseUrl}/api/onboarding/status`)).status).toBe(401);

      // Real /api/auth/claim mints real HttpOnly session cookie and redirects to `/`.
      const claimRes = await fetch(claimUrl, { redirect: "manual" });
      expect(claimRes.status).toBe(302);
      expect(claimRes.headers.get("location")).toBe("/");
      const cookie = cookieFrom(claimRes);

      // `/` serves Onboarding UI from the manifest-pinned @penguinharness/onboarding package.
      const onboardingRes = await fetch(`${baseUrl}/`, { headers: { cookie } });
      expect(onboardingRes.status).toBe(200);
      const onboardingHtml = await onboardingRes.text();
      expect(onboardingHtml).toContain("Install Penguin Harness");
      expect(onboardingHtml).toContain("/api/onboarding/");

      const setup = onboarding(baseUrl, cookie);
      expect((await setup.failure()).name).toContain("penguin-library-setting");
      expect(await setup.retry("http://evil.example")).toBe(403);
      expect(await setup.retry()).toBe(202);
      await setup.promoted();

      // Same PID, same port, same Home, same HttpOnly session cookie!
      expect(proc.child.pid).toBe(pidBefore);
      expect(proc.child.exitCode).toBeNull();
      const meRes = await fetch(`${baseUrl}/api/me`, { headers: { cookie } });
      expect(meRes.status).toBe(200);
      expect(((await meRes.json()) as { user: { userId: string } }).user.userId).toBe("admin");

      const projRes = await fetch(`${baseUrl}/api/projects`, { headers: { cookie } });
      expect(projRes.status).toBe(200);
      const proj = (await projRes.json()) as { projects: { projectId: string }[] };
      expect(proj.projects.some((p) => p.projectId === "default_project")).toBe(true);

      const servedWebHtml = await (await fetch(`${baseUrl}/`, { headers: { cookie } })).text();
      expect(servedWebHtml).toBe(expectedWebHtml);
      const langRes = await fetch(`${baseUrl}/api/languages`, { headers: { cookie } });
      expect(langRes.status).toBe(200);
      expect(langRes.headers.get("x-penguin-app-source")).toBe(APP_MARKER);
      expect(new URL(baseUrl).port).toBe(portBefore);

      // Unified install/app-plugins directory (no install/packages bifurcation) + slim library staging.
      expect(fs.existsSync(path.join(homeDir, "install", "packages"))).toBe(false);
      expect(
        fs.existsSync(
          path.join(
            homeDir,
            "install",
            "app-plugins",
            "@penguinharness",
            "onboarding",
            "package.json",
          ),
        ),
      ).toBe(true);
      const installedSettingDir = path.join(
        homeDir,
        "install",
        "app-plugins",
        "@prismshadow",
        "penguin-library-setting",
      );
      expect(
        (
          JSON.parse(fs.readFileSync(path.join(installedSettingDir, "package.json"), "utf8")) as {
            penguinHostShared?: unknown;
          }
        ).penguinHostShared,
      ).toBe(true);
      expect(fs.readdirSync(path.join(installedSettingDir, "dist"))).toEqual(["index.js"]);

      // 2b. Single-package delta upgrade (setting 0.2.23 -> 0.2.24) on the existing Home downloads
      //     strictly 1 tarball (1.00x) and preserves unchanged package mtimeMs.
      await proc.stop();
      proc = undefined;

      // Only the already-packed Setting changes. V1 stays available in the registry.
      const pkgFile = path.join(settingCopy, "package.json");
      const pkg = JSON.parse(await fsp.readFile(pkgFile, "utf8"));
      await fsp.writeFile(pkgFile, JSON.stringify({ ...pkg, version: "0.2.24" }));
      const entry = path.join(settingDist, "app-plugin.js");
      const source = await fsp.readFile(entry, "utf8");
      await fsp.writeFile(entry, source.replaceAll(APP_MARKER, APP_MARKER_V2));
      const old = releasePackages.findIndex((p) => p.name === pkg.name);
      expect(old).toBeGreaterThanOrEqual(0);
      releasePackages.splice(old, 1);
      addPacked("library", npmPack(settingCopy, tarballsDir));
      const v2ManifestPath = await publish("0.2.24");

      const dbInstalledPkgJson = path.join(
        homeDir,
        "install",
        "app-plugins",
        "@prismshadow",
        "penguin-library-db",
        "package.json",
      );
      const pastDate = new Date("2025-02-03T04:05:06.000Z");
      await fsp.utimes(dbInstalledPkgJson, pastDate, pastDate);
      const dbMtimeBeforeUpgrade = fs.statSync(dbInstalledPkgJson).mtimeMs;
      const requestsBeforeUpgrade = registryRequests;

      proc = spawnServer({
        PENGUIN_HOME: homeDir,
        PENGUIN_RELEASE_MANIFEST: v2ManifestPath,
        PENGUIN_RELEASE_REGISTRY: registryUrl,
        HOST: "127.0.0.1",
        PORT: portBefore,
      });
      const v2Started = await proc.waitForOutput(/penguin-server started: (http:\/\/[^\s]+)/);
      const v2Url = v2Started[1]!;
      await onboarding(v2Url, cookie).promoted();
      expect(registryRequests - requestsBeforeUpgrade).toBe(1);
      expect(fs.statSync(dbInstalledPkgJson).mtimeMs).toBe(dbMtimeBeforeUpgrade);
      const v2Lang = await fetch(`${v2Url}/api/languages`, { headers: { cookie } });
      expect(v2Lang.status).toBe(200);
      expect(v2Lang.headers.get("x-penguin-app-source")).toBe(APP_MARKER_V2);

      // 3. Ordinary `penguin web` restart on the same Home with NO manifest, registry, or installDir env
      //    — and with launcher-default PENGUIN_WEB_DIST pointing at host packages/web/dist (matching
      //    scripts/launchers/penguin:19) and post-install onboarding plugin removed — still opens the
      //    durably installed release (both app-plugins and web-dist) with zero registry hits.
      await proc.stop();
      proc = undefined;
      await fsp.rm(path.join(homeDir, "install", "app-plugins", "@penguinharness", "onboarding"), {
        recursive: true,
        force: true,
      });
      const requestsBeforeRestart = registryRequests;
      const unrelatedProgramDir = path.join(work, "unrelated-program-dir");
      await fsp.mkdir(unrelatedProgramDir, { recursive: true });
      const hmrManifestPath = path.join(homeDir, "hmr", "harness.json");
      for (const scenario of ["normal", "stale", "pushed"]) {
        if (scenario === "pushed") {
          await fsp.mkdir(path.dirname(hmrManifestPath), { recursive: true });
          await fsp.writeFile(hmrManifestPath, "{}\n");
        }
        const portFile = path.join(work, scenario + ".port");
        const env: Record<string, string> = {
          PENGUIN_HOME: homeDir,
          PENGUIN_INSTALL_DIR: unrelatedProgramDir,
          PENGUIN_WEB_DIST: path.join(REPO_ROOT, "packages", "web", "dist"),
          PENGUIN_PORT_FILE: portFile,
        };
        if (scenario !== "normal") {
          env.PENGUIN_RELEASE_REGISTRY = registryUrl;
          env.PENGUIN_RELEASE_MANIFEST =
            scenario === "pushed" ? v2ManifestPath : path.join(work, "deleted.json");
        }
        const reopened = spawnCliWeb(portBefore, env);
        try {
          const port = await waitForPortFile(reopened, portFile);
          const get = (route: string) =>
            fetch(`http://${new URL(baseUrl).hostname}:${port}${route}`, { headers: { cookie } });
          expect((await get("/api/onboarding/status")).status).toBe(404);
          const me = await get("/api/me");
          expect(me.status).toBe(200);
          expect(await me.json()).toMatchObject({ user: { userId: "admin" } });
          expect(await (await get("/")).text()).toBe(expectedWebHtml);
          const lang = await get("/api/languages");
          expect(lang.status).toBe(200);
          expect(lang.headers.get("x-penguin-app-source")).toBe(APP_MARKER_V2);
          if (scenario === "stale")
            expect(reopened.output()).toContain("skipping PENGUIN_RELEASE_MANIFEST");
          if (scenario === "pushed")
            expect(reopened.output()).toContain("existing hmr/harness.json found");
          expect(dbRequests).toBe(2);
          expect(registryRequests).toBe(requestsBeforeRestart);
        } finally {
          await reopened.stop();
        }
      }
      await fsp.rm(hmrManifestPath, { force: true });

      // 4. Offline marker-write failure: pure "Retry startup" enters the main app with zero registry hits.
      const offlineHome = path.join(work, "offline-home");
      const markerBlocker = path.join(offlineHome, "install", "installed-manifest.json");
      await fsp.mkdir(markerBlocker, { recursive: true });

      const offlineProc = spawnServer({
        PENGUIN_HOME: offlineHome,
        PENGUIN_RELEASE_MANIFEST: manifestPath,
        PENGUIN_RELEASE_REGISTRY: registryUrl,
        HOST: "127.0.0.1",
        PORT: "0",
      });
      try {
        const offStarted = await offlineProc.waitForOutput(
          /penguin-server started: (http:\/\/[^\s]+)/,
        );
        const offClaim = await offlineProc.waitForOutput(
          /(http:\/\/[^\s]+\/api\/auth\/claim\?token=[^\s]+)/,
        );
        const offUrl = offStarted[1]!;
        const offPid = offlineProc.child.pid;
        const offPort = new URL(offUrl).port;

        const offClaimRes = await fetch(offClaim[1]!, { redirect: "manual" });
        expect(offClaimRes.status).toBe(302);
        const offCookie = cookieFrom(offClaimRes);

        const offHtml = await (
          await fetch(`${offUrl}/`, { headers: { cookie: offCookie } })
        ).text();
        expect(offHtml).toContain("Retry startup");
        expect(offHtml).toContain("Could not start ");

        const offline = onboarding(offUrl, offCookie);
        const failure = await offline.failure();
        expect(failure.failedAt).toBe("booting");
        expect(failure.name).toBe("PenguinHarness");
        expect(failure.error).toContain("EISDIR");

        // Simulate going offline and freeing space: close registry completely, clear only the marker blocker.
        const requestsBeforeOfflineRetry = registryRequests;
        await new Promise<void>((resolve) => registryServer.close(() => resolve()));
        await fsp.rmdir(markerBlocker);

        expect(await offline.retry()).toBe(202);
        await offline.promoted();
        expect(offlineProc.child.pid).toBe(offPid);
        expect(new URL(offUrl).port).toBe(offPort);
        expect(registryRequests).toBe(requestsBeforeOfflineRetry);
        expect(fs.statSync(markerBlocker).isFile()).toBe(true);

        const offMe = await fetch(`${offUrl}/api/me`, { headers: { cookie: offCookie } });
        expect(offMe.status).toBe(200);
        expect(((await offMe.json()) as { user: { userId: string } }).user.userId).toBe("admin");
        const offProj = await fetch(`${offUrl}/api/projects`, { headers: { cookie: offCookie } });
        expect(offProj.status).toBe(200);
        expect(
          ((await offProj.json()) as { projects: Array<{ projectId: string }> }).projects.map(
            (p) => p.projectId,
          ),
        ).toEqual(["default_project"]);
        expect(fs.existsSync(path.join(offlineHome, "pending-initial-project.json"))).toBe(false);
        expect(await (await fetch(`${offUrl}/`, { headers: { cookie: offCookie } })).text()).toBe(
          expectedWebHtml,
        );
        const offLang = await fetch(`${offUrl}/api/languages`, { headers: { cookie: offCookie } });
        expect(offLang.status).toBe(200);
        expect(offLang.headers.get("x-penguin-app-source")).toBe(APP_MARKER);
      } finally {
        await offlineProc.stop();
      }
    } finally {
      if (proc) await proc.stop();
      await new Promise<void>((resolve) => {
        if (!registryServer.listening) {
          resolve();
          return;
        }
        registryServer.close(() => resolve());
      });
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });
});
