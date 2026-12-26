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
 * 3. Ordinary auth holds (`/api/workbenches/onboarding/api/status` -> 401 without cookie, real `/api/auth/claim`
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
import { pathToFileURL } from "node:url";
import { serve } from "@hono/node-server";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { describe, expect, it } from "vitest";
import { bootAppDeps, createApp } from "../src/app.js";
import { resolveServerConfig } from "../src/config.js";
import { packageTarballUrl } from "../src/install/fetch.js";
import { ONBOARDING_WORKBENCH_PREFIX, prepareManifestInstall } from "../src/install/run.js";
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

    const indexPath = path.join(releaseDir, "INDEX.json");
    await fsp.writeFile(indexPath, JSON.stringify(index, null, 2), "utf8");

    // Compose real immutable manifest.json using M1 producer (`packHarnessRelease`).
    const badReleasePath = path.join(releaseDir, "RELEASE-bad-main.json");
    await fsp.writeFile(
      badReleasePath,
      JSON.stringify({
        version: "0.2.23",
        target,
        main: "@prismshadow/penguin-library-setting",
        packages: releasePackages,
      }),
      "utf8",
    );
    const badOutDir = path.join(releaseDir, "bad-out");
    const badManifestPath = packHarnessRelease({
      releasePath: badReleasePath,
      indexPath,
      outDir: badOutDir,
    });

    const goodReleasePath = path.join(releaseDir, "RELEASE.json");
    await fsp.writeFile(
      goodReleasePath,
      JSON.stringify({
        version: "0.2.23",
        target,
        main: "@penguinharness/onboarding",
        packages: releasePackages,
      }),
      "utf8",
    );
    const goodOutDir = path.join(releaseDir, "out");
    const manifestPath = packHarnessRelease({
      releasePath: goodReleasePath,
      indexPath,
      outDir: goodOutDir,
    });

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
    let restarted: RunningProc | undefined;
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
      expect((await fetch(`${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`)).status).toBe(401);

      // Real /api/auth/claim mints real HttpOnly session cookie and redirects to `/`.
      const claimRes = await fetch(claimUrl, { redirect: "manual" });
      expect(claimRes.status).toBe(302);
      expect(claimRes.headers.get("location")).toBe("/");
      const cookie = cookieFrom(claimRes);

      // `/` redirects to the standard workbench mount `/api/workbenches/onboarding/ui/index.html`
      // from the manifest-pinned `@penguinharness/onboarding` package, carrying `x-penguin-page-id`.
      const rootRes = await fetch(`${baseUrl}/`, { headers: { cookie }, redirect: "manual" });
      expect(rootRes.status).toBe(302);
      const uiLocation = rootRes.headers.get("location");
      expect(uiLocation).toBe(`${ONBOARDING_WORKBENCH_PREFIX}/ui/index.html`);
      const onboardingPageId = rootRes.headers.get("x-penguin-page-id");
      expect(onboardingPageId).toMatch(/^page-\d{4}-\d{2}-\d{2}-[1-9A-HJ-NP-Za-km-z]{14}$/);

      const onboardingRes = await fetch(`${baseUrl}${uiLocation}`, { headers: { cookie } });
      expect(onboardingRes.status).toBe(200);
      expect(onboardingRes.headers.get("x-penguin-page-id")).toBe(onboardingPageId);
      const onboardingHtml = await onboardingRes.text();
      expect(onboardingHtml).toContain("Install Penguin Harness");
      expect(onboardingHtml).toContain('"../api/"');

      // Wait for transient 503 error on real npm-pack @prismshadow/penguin-library-setting.
      const deadline = Date.now() + 60_000;
      let sawError = false;
      while (Date.now() < deadline) {
        const sRes = await fetch(`${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
          headers: { cookie },
        });
        if (sRes.ok) {
          expect(sRes.headers.get("x-penguin-page-id")).toBe(onboardingPageId);
          const body = (await sRes.json()) as { phase: string; name: string };
          if (body.phase === "error") {
            sawError = true;
            expect(body.name).toContain("penguin-library-setting");
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(sawError).toBe(true);

      // Cross-origin retry is rejected by ordinary same-origin guard.
      const crossOrigin = await fetch(`${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/retry`, {
        method: "POST",
        headers: {
          cookie,
          origin: "http://evil.example",
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(crossOrigin.status).toBe(403);

      // Same-origin authenticated retry resumes installation and promotes in-place.
      const retryRes = await fetch(`${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/retry`, {
        method: "POST",
        headers: {
          cookie,
          origin: baseUrl,
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(retryRes.status).toBe(202);
      expect(retryRes.headers.get("x-penguin-page-id")).toBe(onboardingPageId);

      // Poll until promotion removes `/api/workbenches/onboarding/api/status` (404).
      let promoted = false;
      const promoteDeadline = Date.now() + 90_000;
      while (Date.now() < promoteDeadline) {
        const sRes = await fetch(`${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
          headers: { cookie },
        });
        if (sRes.status === 404) {
          promoted = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      expect(promoted).toBe(true);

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

      const settingCopyV2 = path.join(work, "manifest-setting-v2");
      await fsp.cp(path.join(REPO_ROOT, "library", "setting"), settingCopyV2, {
        recursive: true,
        filter: (src) =>
          !src.includes("node_modules") &&
          !src.includes(`${path.sep}src${path.sep}`) &&
          !src.includes(`${path.sep}test${path.sep}`),
      });
      const settingV2PkgJsonPath = path.join(settingCopyV2, "package.json");
      const settingV2PkgJson = JSON.parse(fs.readFileSync(settingV2PkgJsonPath, "utf8")) as {
        version: string;
      };
      settingV2PkgJson.version = "0.2.24";
      await fsp.writeFile(
        settingV2PkgJsonPath,
        `${JSON.stringify(settingV2PkgJson, null, 2)}\n`,
        "utf8",
      );
      patchSettingMarker(path.join(settingCopyV2, "dist"), APP_MARKER_V2);
      const packedSettingV2 = npmPack(settingCopyV2, tarballsDir);
      tarballMap.set(
        new URL(
          packageTarballUrl("http://127.0.0.1", {
            name: packedSettingV2.name,
            version: packedSettingV2.version,
          }),
        ).pathname,
        packedSettingV2.bytes,
      );
      const indexV2Path = path.join(releaseDir, "INDEX-v2.json");
      await fsp.writeFile(
        indexV2Path,
        JSON.stringify(
          [
            ...index,
            {
              name: packedSettingV2.name,
              version: packedSettingV2.version,
              integrity: packedSettingV2.integrity,
            },
          ],
          null,
          2,
        ),
        "utf8",
      );
      const releaseV2Path = path.join(releaseDir, "RELEASE-v2.json");
      await fsp.writeFile(
        releaseV2Path,
        JSON.stringify({
          version: "0.2.24",
          target,
          main: "@penguinharness/onboarding",
          packages: releasePackages.map((p) =>
            p.name === "@prismshadow/penguin-library-setting" ? { ...p, version: "0.2.24" } : p,
          ),
        }),
        "utf8",
      );
      const v2ManifestPath = packHarnessRelease({
        releasePath: releaseV2Path,
        indexPath: indexV2Path,
        outDir: path.join(releaseDir, "out-v2"),
      });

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
      let v2Promoted = false;
      const v2Deadline = Date.now() + 60_000;
      while (Date.now() < v2Deadline) {
        const sRes = await fetch(`${v2Url}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
          headers: { cookie },
        });
        if (sRes.status === 404) {
          v2Promoted = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(v2Promoted).toBe(true);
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
      const restartPortFile = path.join(work, "restart.port");

      const unrelatedProgramDir = path.join(work, "unrelated-program-dir");
      await fsp.mkdir(unrelatedProgramDir, { recursive: true });
      restarted = spawnCliWeb(portBefore, {
        PENGUIN_HOME: homeDir,
        PENGUIN_INSTALL_DIR: unrelatedProgramDir,
        PENGUIN_WEB_DIST: path.join(REPO_ROOT, "packages", "web", "dist"),
        PENGUIN_PORT_FILE: restartPortFile,
      });
      const restartPort = await waitForPortFile(restarted, restartPortFile);
      const restartUrl = `http://${new URL(baseUrl).hostname}:${restartPort}`;
      expect(
        (
          await fetch(`${restartUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
            headers: { cookie },
          })
        ).status,
      ).toBe(404);
      const restartMe = await fetch(`${restartUrl}/api/me`, { headers: { cookie } });
      expect(restartMe.status).toBe(200);
      expect(((await restartMe.json()) as { user: { userId: string } }).user.userId).toBe("admin");
      expect(await (await fetch(`${restartUrl}/`, { headers: { cookie } })).text()).toBe(
        expectedWebHtml,
      );
      const restartLang = await fetch(`${restartUrl}/api/languages`, { headers: { cookie } });
      expect(restartLang.status).toBe(200);
      expect(restartLang.headers.get("x-penguin-app-source")).toBe(APP_MARKER_V2);
      expect(dbRequests).toBe(2);
      expect(registryRequests).toBe(requestsBeforeRestart);

      // 3b. Stale deleted PENGUIN_RELEASE_MANIFEST on a completed Home is skipped without reading
      //     the file or contacting the registry.
      await restarted.stop();
      restarted = undefined;
      const stalePortFile = path.join(work, "stale.port");
      restarted = spawnCliWeb(portBefore, {
        PENGUIN_HOME: homeDir,
        PENGUIN_INSTALL_DIR: unrelatedProgramDir,
        PENGUIN_WEB_DIST: path.join(REPO_ROOT, "packages", "web", "dist"),
        PENGUIN_RELEASE_MANIFEST: path.join(work, "stale-deleted-manifest.json"),
        PENGUIN_RELEASE_REGISTRY: registryUrl,
        PENGUIN_PORT_FILE: stalePortFile,
      });
      const stalePort = await waitForPortFile(restarted, stalePortFile);
      const staleUrl = `http://${new URL(baseUrl).hostname}:${stalePort}`;
      expect((await fetch(`${staleUrl}/api/me`, { headers: { cookie } })).status).toBe(200);
      expect(
        (
          await fetch(`${staleUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
            headers: { cookie },
          })
        ).status,
      ).toBe(404);
      expect(restarted.output()).toContain("skipping PENGUIN_RELEASE_MANIFEST");
      expect(registryRequests).toBe(requestsBeforeRestart);

      // 3c. Reopening a manifest-installed Home after hmr/harness.json exists still wires
      //     install/app-plugins and install/web-dist rather than falling back to host paths.
      await restarted.stop();
      restarted = undefined;
      const hmrManifestPath = path.join(homeDir, "hmr", "harness.json");
      await fsp.mkdir(path.dirname(hmrManifestPath), { recursive: true });
      await fsp.writeFile(hmrManifestPath, "{}\n", "utf8");
      const hmrPortFile = path.join(work, "hmr-reopen.port");
      restarted = spawnCliWeb(portBefore, {
        PENGUIN_HOME: homeDir,
        PENGUIN_INSTALL_DIR: unrelatedProgramDir,
        PENGUIN_WEB_DIST: path.join(REPO_ROOT, "packages", "web", "dist"),
        PENGUIN_RELEASE_MANIFEST: v2ManifestPath,
        PENGUIN_RELEASE_REGISTRY: registryUrl,
        PENGUIN_PORT_FILE: hmrPortFile,
      });
      const hmrPort = await waitForPortFile(restarted, hmrPortFile);
      const hmrUrl = `http://${new URL(baseUrl).hostname}:${hmrPort}`;
      expect(await (await fetch(`${hmrUrl}/`, { headers: { cookie } })).text()).toBe(
        expectedWebHtml,
      );
      const hmrLang = await fetch(`${hmrUrl}/api/languages`, { headers: { cookie } });
      expect(hmrLang.status).toBe(200);
      expect(hmrLang.headers.get("x-penguin-app-source")).toBe(APP_MARKER_V2);
      expect(restarted.output()).toContain("existing hmr/harness.json found");
      expect(registryRequests).toBe(requestsBeforeRestart);
      await restarted.stop();
      restarted = undefined;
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

        const offDeadline = Date.now() + 60_000;
        let sawBootError = false;
        while (Date.now() < offDeadline) {
          const sRes = await fetch(`${offUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
            headers: { cookie: offCookie },
          });
          if (sRes.ok) {
            const body = (await sRes.json()) as {
              phase: string;
              failedAt?: string;
              name: string;
              error?: string;
            };
            if (body.phase === "error") {
              sawBootError = true;
              expect(body.failedAt).toBe("booting");
              expect(body.name).toBe("PenguinHarness");
              expect(body.error).toContain("EISDIR");
              break;
            }
          }
          await new Promise((r) => setTimeout(r, 100));
        }
        expect(sawBootError).toBe(true);

        // Simulate going offline and freeing space: close registry completely, clear only the marker blocker.
        const requestsBeforeOfflineRetry = registryRequests;
        await new Promise<void>((resolve) => registryServer.close(() => resolve()));
        await fsp.rmdir(markerBlocker);

        const offRetry = await fetch(`${offUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/retry`, {
          method: "POST",
          headers: {
            cookie: offCookie,
            origin: offUrl,
            "content-type": "application/json",
          },
          body: "{}",
        });
        expect(offRetry.status).toBe(202);

        let offPromoted = false;
        const offPromoteDeadline = Date.now() + 60_000;
        while (Date.now() < offPromoteDeadline) {
          const sRes = await fetch(`${offUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
            headers: { cookie: offCookie },
          });
          if (sRes.status === 404) {
            offPromoted = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 150));
        }
        expect(offPromoted).toBe(true);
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
      if (restarted) await restarted.stop();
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

  it("rejects an in-flight POST /retry with 409 once close() clears the waiter", async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-m3-retry-close-"));
    const tarballsDir = path.join(work, "tarballs");
    const releaseDir = path.join(work, "release");
    const homeDir = path.join(work, "home");
    const installDir = path.join(homeDir, "install");
    await fsp.mkdir(tarballsDir, { recursive: true });
    await fsp.mkdir(releaseDir, { recursive: true });
    await fsp.mkdir(homeDir, { recursive: true });

    const target = `${process.platform}-${process.arch}`;
    const runtimePkgName = `@prismshadow/penguin-runtime-node-${target}`;
    const dummyHash = `sha512-${createHash("sha512").update("placeholder").digest("base64")}`;
    const prefetchNames = new Set([
      "@prismshadow/penguin-library-db",
      "@prismshadow/penguin-library-scope",
      "@prismshadow/penguin-library-workbench",
    ]);
    const tarballMap = new Map<string, Buffer>();
    const packages: Array<{ role: string; name: string; version: string; integrity: string }> = [
      {
        role: "runtime",
        name: runtimePkgName,
        version: process.versions.node,
        integrity: dummyHash,
      },
      {
        role: "host",
        name: "@prismshadow/penguin-server",
        version: "0.2.23",
        integrity: dummyHash,
      },
    ];
    const addPacked = (role: string, packed: PackedResult) => {
      packages.push({
        role,
        name: packed.name,
        version: packed.version,
        integrity: packed.integrity,
      });
      const pathname = new URL(
        packageTarballUrl("http://127.0.0.1", { name: packed.name, version: packed.version }),
      ).pathname;
      tarballMap.set(pathname, packed.bytes);
    };
    addPacked("plugin", npmPack(path.join(REPO_ROOT, "plugins", "onboarding"), tarballsDir));
    for (const lib of libraryPluginPackages(REPO_ROOT)) {
      if (!prefetchNames.has(lib.name)) continue;
      addPacked("library", npmPack(lib.dir, tarballsDir));
    }
    packages.push({
      role: "web",
      name: "@prismshadow/penguin-web",
      version: "0.2.23",
      integrity: dummyHash,
    });

    let webFetches = 0;
    const registryServer = http.createServer((req, res) => {
      const reqPath = req.url ?? "/";
      if (reqPath.includes("penguin-web")) {
        webFetches += 1;
        res.writeHead(503, { "content-type": "text/plain" });
        res.end("Upstream 503");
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

    const manifestPath = path.join(releaseDir, "manifest.json");
    await fsp.writeFile(
      manifestPath,
      JSON.stringify({
        schemaVersion: 1,
        version: "0.2.23",
        target,
        main: "@penguinharness/onboarding",
        packages,
      }),
      "utf8",
    );

    let prepared: Awaited<ReturnType<typeof prepareManifestInstall>> | undefined;
    let deps: Awaited<ReturnType<typeof bootAppDeps>> | undefined;
    let server: ReturnType<typeof serve> | undefined;
    try {
      prepared = await prepareManifestInstall({
        manifestPath,
        registry: registryUrl,
        homeDir,
        installDir,
      });
      expect(prepared.needsInstall).toBe(true);

      const config = {
        ...resolveServerConfig({ PENGUIN_HOME: homeDir }),
        root: homeDir,
        host: "127.0.0.1",
        port: 0,
        dbPath: path.join(homeDir, "web.db"),
        webDist: prepared.webDistDir,
        seedAdminPassword: null,
      };
      deps = await bootAppDeps(
        config,
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        prepared.appPluginsDir,
        prepared.appPluginsOptions,
      );
      const app = createApp(deps);
      const auth = deps.tree.api<Auth>("IdentityModule", "Auth");
      await auth.seedAdmin();
      const claimToken = auth.mintFirstLogin();
      expect(claimToken).toBeTruthy();

      server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
      await new Promise<void>((resolve, reject) => {
        server!.once("listening", () => resolve());
        server!.once("error", reject);
      });
      const port = (server.address() as AddressInfo).port;
      config.port = port;
      const baseUrl = `http://localhost:${port}`;

      prepared.start(async () => false);

      const claimRes = await fetch(
        `${baseUrl}/api/auth/claim?token=${encodeURIComponent(claimToken!)}`,
        { redirect: "manual" },
      );
      expect(claimRes.status).toBe(302);
      const cookie = cookieFrom(claimRes);

      const deadline = Date.now() + 15_000;
      let sawError = false;
      while (Date.now() < deadline) {
        const sRes = await fetch(`${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/status`, {
          headers: { cookie },
        });
        if (sRes.ok) {
          const body = (await sRes.json()) as { phase: string };
          if (body.phase === "error") {
            sawError = true;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(sawError).toBe(true);
      expect(webFetches).toBe(1);

      // Hold the second body byte of POST /retry so it is in flight inside workbenchApiRouter
      // when prepared.close() clears retryWake while status.phase remains "error".
      const retryResponse = new Promise<{ status: number; body: unknown }>((resolve, reject) => {
        const req = http.request(
          `${baseUrl}${ONBOARDING_WORKBENCH_PREFIX}/api/retry`,
          {
            method: "POST",
            headers: {
              cookie,
              origin: baseUrl,
              "content-type": "application/json",
              "content-length": "2",
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () => {
              resolve({
                status: res.statusCode ?? 0,
                body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
              });
            });
          },
        );
        req.on("error", reject);
        req.write("{", () => {
          void (async () => {
            try {
              await new Promise((r) => setTimeout(r, 50));
              prepared!.close();
              await prepared!.completed;
              req.end("}");
            } catch (err) {
              reject(err);
            }
          })();
        });
      });

      const res = await retryResponse;
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "retry_unavailable" });
      expect(webFetches).toBe(1);
    } finally {
      prepared?.close();
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      try {
        deps?.hmr.dispose();
        deps?.channels.dispose();
        deps?.db.close();
      } catch {}
      await new Promise<void>((resolve) => registryServer.close(() => resolve()));
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("propagates unrelated host.setState faults instead of returning 409", async () => {
    const distEntry = path.join(
      REPO_ROOT,
      "plugins",
      "onboarding",
      "workbenches",
      "onboarding",
      "dist",
      "index.js",
    );
    const mod = (await import(pathToFileURL(distEntry).href)) as {
      default: {
        modules: {
          Workbench: {
            create(ctx: {
              use: { host: { getState(): unknown; setState(next: unknown): Promise<void> } };
            }): {
              api: { main: { handle(req: unknown): Promise<{ status: number; body: unknown }> } };
            };
          };
        };
      };
    };
    const { api } = mod.default.modules.Workbench.create({
      use: {
        host: {
          getState: () => ({ phase: "error" }),
          setState: async () => {
            throw new Error("unexpected host fault");
          },
        },
      },
    });
    await expect(
      api.main.handle({ method: "POST", path: "/retry", query: {}, headers: {}, body: {} }),
    ).rejects.toThrow("unexpected host fault");
  });
});
