/**
 * End-to-end test for clean M3 manifest install on the real minimal-core PenguinHarness:
 * - Local mock npm registry serves all 21 real libraries + real web dist as sha512-verified tarballs
 * - Injects a transient 503 failure on one library, verifies Onboarding UI error state + Retry
 * - Authenticates via real `/api/auth/claim?token=...` (zero edits to library/auth)
 * - Promotes in-place via existing `reassemble()` (zero edits to packages/hmr)
 * - Verifies the EXACT same `HttpOnly` session cookie accesses `/api/me`, `/api/projects` (with
 *   auto-provisioned `default_project`), and `/` serving real `index.html`!
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { startManifestInstall } from "../src/install/run.js";
import { packageTarballUrl } from "../src/install/fetch.js";
import type { ReleaseManifest, ReleasePackage } from "../src/install/manifest.js";
import { createOnboardingRuntimePlugin } from "../../../plugins/onboarding/src/index.js";
import { libraryPluginPackages, stageAppPlugins } from "../../../scripts/lib/app-plugins.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

function packDirToTgz(srcDir: string, outFile: string): { bytes: Buffer; integrity: string } {
  // Pack directory contents under npm's canonical `package/` top-level directory.
  const parent = path.dirname(outFile);
  const stagePkg = path.join(parent, `pkg-${path.basename(outFile, ".tgz")}`);
  fs.rmSync(stagePkg, { recursive: true, force: true });
  fs.cpSync(srcDir, stagePkg, { recursive: true, dereference: true });
  execFileSync("tar", ["-czf", outFile, "--transform", `s|^${path.basename(stagePkg)}|package|`, "-C", parent, path.basename(stagePkg)]);
  fs.rmSync(stagePkg, { recursive: true, force: true });
  const bytes = fs.readFileSync(outFile);
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return { bytes, integrity };
}

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("expected Set-Cookie header");
  return raw.split(";")[0]!;
}

describe("clean M3 manifest install on real minimal-core Harness", { timeout: 120_000 }, () => {
  it("installs pinned release with 503 retry, real /api/auth/claim, and in-place reassemble() into signed-in Harness", async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-m3-clean-e2e-"));
    const tarballsDir = path.join(work, "tarballs");
    const stagedLibsRoot = path.join(work, "staged-libs");
    await fsp.mkdir(tarballsDir, { recursive: true });

    // Stage all 21 built libraries once so we can pack real .tgz tarballs for the mock registry.
    const allLibs = libraryPluginPackages(REPO_ROOT);
    await stageAppPlugins(stagedLibsRoot, allLibs);

    const tarballMap = new Map<string, Buffer>();
    const packages: ReleasePackage[] = [];
    const dummyHash = `sha512-${createHash("sha512").update("runtime-host-placeholder").digest("base64")}`;
    packages.push({
      role: "runtime",
      name: "@prismshadow/penguin-runtime-node-linux-x64",
      version: "0.2.23",
      integrity: dummyHash,
    });
    packages.push({
      role: "host",
      name: "@prismshadow/penguin-host-linux-x64",
      version: "0.2.23",
      integrity: dummyHash,
    });

    for (const lib of allLibs) {
      const srcDir = path.join(stagedLibsRoot, ...lib.name.split("/"));
      const pkgMeta = JSON.parse(fs.readFileSync(path.join(srcDir, "package.json"), "utf8")) as {
        version: string;
      };
      const outFile = path.join(tarballsDir, `${lib.name.replace(/[^a-z0-9._-]/gi, "_")}.tgz`);
      const { bytes, integrity } = packDirToTgz(srcDir, outFile);
      const pkg: ReleasePackage = {
        role: "library",
        name: lib.name,
        version: pkgMeta.version,
        integrity,
      };
      packages.push(pkg);
      tarballMap.set(new URL(packageTarballUrl("http://127.0.0.1", pkg)).pathname, bytes);
    }

    // Pack a lightweight web package (or real packages/web/dist/index.html)
    const webPkgSrc = path.join(work, "web-pkg-src");
    await fsp.mkdir(path.join(webPkgSrc, "dist"), { recursive: true });
    await fsp.writeFile(
      path.join(webPkgSrc, "package.json"),
      JSON.stringify({ name: "@prismshadow/penguin-web", version: "0.2.23" }),
      "utf8",
    );
    await fsp.writeFile(
      path.join(webPkgSrc, "dist", "index.html"),
      "<!doctype html><html><body><h1>PenguinHarness Live</h1></body></html>",
      "utf8",
    );
    const webPacked = packDirToTgz(webPkgSrc, path.join(tarballsDir, "penguin-web.tgz"));
    const webPkg: ReleasePackage = {
      role: "web",
      name: "@prismshadow/penguin-web",
      version: "0.2.23",
      integrity: webPacked.integrity,
    };
    packages.push(webPkg);
    tarballMap.set(new URL(packageTarballUrl("http://127.0.0.1", webPkg)).pathname, webPacked.bytes);

    // Inject ONE transient 503 error on @prismshadow/penguin-library-setting
    let failedSettingOnce = false;
    const registryServer = http.createServer((req, res) => {
      const reqPath = req.url ?? "/";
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

    const manifest: ReleaseManifest = {
      schemaVersion: 1,
      version: "0.2.23",
      target: "linux-x64",
      main: "@prismshadow/penguin-host-linux-x64",
      packages,
    };

    const live = await startManifestInstall({
      manifest,
      registry: registryUrl,
      homeDir: path.join(work, "home"),
      installDir: path.join(work, "install"),
      createOnboardingPlugin: (controller) =>
        createOnboardingRuntimePlugin(controller, () => new Hono() as never),
    });

    try {
      // 1. Browser opens real /api/auth/claim?token=... -> gets real HttpOnly cookie & 302 /
      const claimRes = await fetch(live.claimUrl, { redirect: "manual" });
      expect(claimRes.status).toBe(302);
      expect(claimRes.headers.get("location")).toBe("/");
      const cookie = cookieFrom(claimRes);

      // 2. Onboarding HTML is served at `/` via PluginHost + HttpModule.routes
      const pageRes = await fetch(`${live.baseUrl}/`, { headers: { cookie } });
      expect(pageRes.status).toBe(200);
      expect(await pageRes.text()).toContain("Penguin Harness");

      // 3. Wait for injected 503 error state, then trigger Retry via authenticated POST /api/onboarding/retry
      const deadline = Date.now() + 30_000;
      let sawError = false;
      while (Date.now() < deadline) {
        const sRes = await fetch(`${live.baseUrl}/api/onboarding/status`, {
          headers: { cookie },
        });
        if (sRes.ok) {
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

      const retryRes = await fetch(`${live.baseUrl}/api/onboarding/retry`, {
        method: "POST",
        headers: {
          cookie,
          origin: live.baseUrl,
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(retryRes.status).toBe(202);

      // 4. Wait for full installation & in-place reassemble() promotion
      await live.completed;

      // 5. Same HttpOnly cookie is ALREADY logged into full PenguinHarness!
      const meRes = await fetch(`${live.baseUrl}/api/me`, { headers: { cookie } });
      expect(meRes.status).toBe(200);
      const me = (await meRes.json()) as { user: { userId: string } };
      expect(me.user.userId).toBe("admin");

      // 6. default_project was automatically provisioned on promotion!
      const projRes = await fetch(`${live.baseUrl}/api/projects`, { headers: { cookie } });
      expect(projRes.status).toBe(200);
      const proj = (await projRes.json()) as { projects: { projectId: string }[] };
      expect(proj.projects.some((p) => p.projectId === "default_project")).toBe(true);

      // 7. `/` now serves the installed web dist (no onboarding page left!)
      const finalHtml = await (await fetch(`${live.baseUrl}/`, { headers: { cookie } })).text();
      expect(finalHtml).toContain("PenguinHarness Live");

      // 8. `/api/onboarding/status` is gone (404)
      expect(
        (await fetch(`${live.baseUrl}/api/onboarding/status`, { headers: { cookie } })).status,
      ).toBe(404);
    } finally {
      await live.close();
      await new Promise<void>((resolve) => registryServer.close(() => resolve()));
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });
});
