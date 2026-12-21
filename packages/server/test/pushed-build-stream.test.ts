/**
 * The upgrade body streamed to a file (hmr/pushed-build.ts writePushedBuildFile) — the copy
 * the harness history keeps of every booted version — against the in-memory reader a
 * hand-over sends, plus end-to-end Setting delivery across real machine decision points.
 *
 * Scenarios:
 * - Given a store with a bundle and an asset larger than one read piece, the streamed file
 *   holds exactly the body the in-memory reader returns.
 * - Given no store, or a damaged web archive, nothing is written and the writer says so.
 * - Given B and C both working on Setting 2.0.0 and B receiving Setting 3.0.0 with an identical
 *   platform bundle, real MachinesService.syncOutOfDate() (judgeHandshake -> runsPlan ->
 *   #diskCarries -> installOnRemote -> restart) delivers 3.0.0 to stale C and C -> D preserves
 *   the canonical assets hash.
 * - Given two old pre-M5 Homes carrying the same incomplete manifest, B repairs C instead of
 *   short-circuiting on sameBuild, while untrusted sources fail closed before mutating C.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import zlib from "node:zlib";
import * as tar from "tar";
import { afterEach, describe, expect, it } from "vitest";
import {
  CarriedStoreInvalidError,
  layCarriedStore,
  readCarriedStore,
} from "@prismshadow/penguin-library-bootstrap/carried-store";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { HANDSHAKE_PATH } from "@prismshadow/penguin-library-machine/handshake";
import {
  installOnRemote,
  planMatchesHarness,
  resolvePushPlan,
  runningBuild,
  runsPlan,
  sameBuild,
} from "@prismshadow/penguin-library-machine/install-server";
import type { PushPlan } from "@prismshadow/penguin-library-machine/install-server";
import { remoteLayoutFor } from "@prismshadow/penguin-library-machine/layout";
import { MachinesRepo } from "@prismshadow/penguin-library-machine/machine";
import { MachinesService } from "@prismshadow/penguin-library-machine/service";
import { ShippedImage } from "@prismshadow/penguin-library-machine/shipped-image";
import type { ExecResult, MachineChannel } from "@prismshadow/penguin-library-machine/transport";
import { unpackedAssetsDir } from "../src/hmr/asset-archives.js";
import {
  readPushedBuild,
  writePushedBuild,
  writePushedBuildFile,
} from "../src/hmr/pushed-build.js";
import type { PushedBuild } from "../src/hmr/pushed-build.js";
import { versionReport } from "../src/version-report.js";

const b64 = (bytes: string | Buffer) => Buffer.from(bytes).toString("base64");

const BUILD: PushedBuild = {
  // Longer than one read piece, with characters that need escaping and ones outside the BMP
  // across the cuts: the pieces have to join up into the one string literal.
  platform: `export const platform = "quotes \\" and \\n newlines ${"\u{1F600}\t".repeat(300_000)}";\n`,
  cli: "export async function cli() { return 0; }\n",
  web: { files: { "index.html": b64("<!doctype html>"), "assets/app.js": b64("console.log(1)") } },
  assets: {
    files: {
      "install.sh": b64("#!/bin/sh\n"),
      // Not a multiple of 3 bytes and several read chunks long: the base64 has to join up.
      "native/big.bin": b64(crypto.randomBytes(3 * 64 * 1024 * 2 + 7)),
      "node_modules/node-pty/build/Release/spawn-helper": b64("helper"),
    },
    exec: ["node_modules/node-pty/build/Release/spawn-helper"],
  },
  source: { repo: "https://example.invalid/repo.git", revision: "v1" },
};

const SETTING_REL = [
  "plugins",
  "app-plugins",
  "@prismshadow",
  "penguin-library-setting",
  "dist",
  "index.js",
] as const;

const temps: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-pushed-build-stream-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Writes a carried host install (`lib/package.json`, `lib/dist/hmr`, and scoped Setting plugin). */
async function writeHostInstall(
  installDir: string,
  build: PushedBuild,
  settingVersion: string,
  baseVersion = "0.2.23",
): Promise<{ argv1: string; carriedDir: string; appPluginsDir: string }> {
  fs.rmSync(installDir, { recursive: true, force: true });
  const carriedDir = path.join(installDir, "lib", "dist", "hmr");
  const argv1 = path.join(installDir, "lib", "dist", "cli.js");
  const appPluginsDir = path.join(
    installDir,
    "lib",
    "node_modules",
    "@prismshadow",
    "penguin-server",
    "dist",
    "app-plugins",
  );
  await writePushedBuild(carriedDir, build, new Date(0));
  fs.writeFileSync(
    path.join(installDir, "lib", "package.json"),
    JSON.stringify({ name: "@prismshadow/penguin", version: baseVersion }),
  );
  fs.writeFileSync(argv1, "// cli entry\n");
  fs.writeFileSync(
    path.join(installDir, "lib", ".install-identity.json"),
    JSON.stringify({ runtime: "sha512-local", host: "sha512-local", main: "@prismshadow/app" }),
  );
  const settingDist = path.join(appPluginsDir, "@prismshadow", "penguin-library-setting", "dist");
  fs.mkdirSync(settingDist, { recursive: true });
  fs.writeFileSync(
    path.join(appPluginsDir, "package.json"),
    JSON.stringify({
      dependencies: { "@prismshadow/penguin-library-setting": settingVersion },
    }),
  );
  fs.writeFileSync(
    path.join(appPluginsDir, "@prismshadow", "penguin-library-setting", "package.json"),
    JSON.stringify({ name: "@prismshadow/penguin-library-setting", version: settingVersion }),
  );
  fs.writeFileSync(
    path.join(settingDist, "index.js"),
    `export const settingVersion = ${JSON.stringify(settingVersion)};\n`,
  );
  return { argv1, carriedDir, appPluginsDir };
}

/** A scripted remote machine backed by a real Home directory on disk. */
function makeScriptedRemote(
  root: string,
  name: string,
  initialVersion: string,
  initialHarness: string,
) {
  const home = path.join(root, name);
  const hmr = path.join(home, "hmr");
  fs.mkdirSync(hmr, { recursive: true });
  fs.writeFileSync(path.join(hmr, "harness.json"), initialHarness);
  let remoteVersion = initialVersion;
  const calls: Array<{ verb: string; command: string }> = [];
  const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: "", timedOut: false });
  const channel: MachineChannel = {
    exec: async (command) => {
      calls.push({ verb: "exec", command });
      if (command.includes("tar.gz.sha256")) {
        return ok("@@oss 206 0\n@@github 206 0\n");
      }
      if (command.includes("uname")) {
        const currentHarness = fs.readFileSync(path.join(hmr, "harness.json"), "utf8");
        return ok(
          `Linux x86_64\n---penguin---\n{"version":"${remoteVersion}"}\n---penguin---\n${currentHarness}\n`,
        );
      }
      return ok("");
    },
    stream: async (command, opts) => {
      calls.push({ verb: "stream", command });
      if (command.includes("sh -s")) {
        const match = /PENGUIN_VERSION='v([^']+)'/.exec(command);
        remoteVersion = match?.[1] ?? "0.2.23";
        return ok(`PenguinHarness ${remoteVersion} installed\n`);
      }
      if (command.includes("tar -xzmf -")) {
        const tmpTar = path.join(root, `${name}-${calls.length}.tgz`);
        fs.writeFileSync(tmpTar, opts.input);
        tar.extractSync({ file: tmpTar, cwd: hmr });
        const staged = fs
          .readdirSync(hmr)
          .find((entry) => entry.startsWith("harness.json.") && entry.endsWith(".next"));
        if (staged !== undefined) {
          fs.renameSync(path.join(hmr, staged), path.join(hmr, "harness.json"));
        }
        return ok("");
      }
      return ok("");
    },
    oneShot: async (command) => {
      calls.push({ verb: "oneShot", command });
      return ok("");
    },
    copyTo: async (localFiles, remoteDir) => {
      calls.push({ verb: "copyTo", command: `${localFiles.join(",")} -> ${remoteDir}` });
      return ok("");
    },
  };
  return {
    home,
    hmr,
    calls,
    channel,
    version: () => remoteVersion,
    harness: () => fs.readFileSync(path.join(hmr, "harness.json"), "utf8"),
  };
}

describe("the upgrade body streamed to a file", () => {
  it("is exactly the body the in-memory reader returns", async () => {
    const root = temp();
    await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0));
    const file = path.join(root, "out", "build.gz");

    expect(await writePushedBuildFile(root, file)).toBe(true);

    const inMemory = readPushedBuild(root);
    if (inMemory === null) throw new Error("the store did not read back");
    const streamed = zlib.gunzipSync(fs.readFileSync(file)).toString("utf8");
    expect(streamed).toBe(zlib.gunzipSync(inMemory).toString("utf8"));
    const back = JSON.parse(streamed) as PushedBuild;
    expect(back.assets?.files).toEqual(BUILD.assets?.files);
    expect(back.assets?.exec).toEqual(BUILD.assets?.exec);
  });

  it("writes nothing when nothing was pushed here", async () => {
    const root = temp();
    const file = path.join(root, "out", "build.gz");
    expect(await writePushedBuildFile(root, file)).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("leaves no file behind when the web archive is damaged", async () => {
    const root = temp();
    const harness = JSON.parse(
      await writePushedBuild(path.join(root, "hmr"), BUILD, new Date(0)),
    ) as { web: { manifest: string } };
    fs.writeFileSync(path.join(root, "hmr", harness.web.manifest), "not gzip");
    const file = path.join(root, "out", "build.gz");

    expect(await writePushedBuildFile(root, file)).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("delivers Setting 3.0.0 (identical platform) to stale C via MachinesService, repairs identical pre-M5 Homes, and leaves untrusted targets unchanged", async () => {
    const root = temp();
    const seedSrc = path.join(root, "plugins-src");
    fs.mkdirSync(path.join(seedSrc, "plugins"), { recursive: true });
    fs.writeFileSync(path.join(seedSrc, "plugins", "package.json"), "{}");
    const pluginsTgzPath = path.join(root, "plugins.tgz");
    tar.createSync(
      { gzip: true, file: pluginsTgzPath, cwd: seedSrc, portable: true, mtime: new Date(0) },
      ["plugins/package.json"],
    );
    const carriedBuild: PushedBuild = {
      platform: 'export const app = "selected-alt-app";\n',
      cli: "export async function cli() { return 0; }\n",
      web: { files: { "index.html": b64("<!doctype html><div>alt-app</div>") } },
      assets: { files: { "archives/plugins.tgz": b64(fs.readFileSync(pluginsTgzPath)) } },
      source: { repo: "https://example.invalid/repo.git", revision: "v1" },
    };
    const installerDir = path.join(root, "installer-assets");
    fs.mkdirSync(installerDir, { recursive: true });
    fs.writeFileSync(path.join(installerDir, "install.sh"), "#!/bin/sh\necho installed\n");

    // --- Part 1: B and C both work on Setting 2.0.0; B receives Setting 3.0.0 with identical platform ---
    const installB = path.join(root, "install-b");
    const hostB2 = await writeHostInstall(installB, carriedBuild, "2.0.0");
    const homeB = path.join(root, "home-b");
    const drySrc = await layCarriedStore(hostB2.carriedDir, path.join(homeB, "hmr"), {
      dryRun: true,
    });
    const src2 = await layCarriedStore(hostB2.carriedDir, path.join(homeB, "hmr"), {
      activation: "act-b-2",
    });
    expect(src2.image).toBe(drySrc.image);
    const shipped2 = await new ShippedImage(
      path.join(homeB, "machines", "release-image"),
      "0.2.23",
      hostB2.carriedDir,
    ).ready();
    expect(shipped2.ok).toBe(true);
    if (!shipped2.ok) throw new Error(shipped2.detail);
    expect(path.basename(path.dirname(shipped2.plan.hmrDir!))).toBe(src2.image);

    const planB2 = resolvePushPlan(homeB, hostB2.argv1)!;
    expect(planB2).not.toBeNull();

    // Seed C from B's Setting 2.0.0 build (via hot relay shape, plus HmrHost's `.manifest.json`).
    const bodyB2 = JSON.parse(
      zlib.gunzipSync(readPushedBuild(homeB)!).toString("utf8"),
    ) as PushedBuild;
    const remoteC = makeScriptedRemote(root, "home-c", "0.2.23", "{}");
    const harnessC2 = await writePushedBuild(remoteC.hmr, bodyB2, new Date(0));
    const parsedC2 = JSON.parse(harnessC2) as { assets: { dir: string } };
    fs.writeFileSync(
      path.join(remoteC.hmr, parsedC2.assets.dir, ".manifest.json"),
      JSON.stringify({ files: {} }),
    );
    expect(sameBuild(harnessC2, planB2.harness)).toBe(true);
    expect(
      fs.readFileSync(
        path.join(unpackedAssetsDir(path.join(remoteC.hmr, parsedC2.assets.dir)), ...SETTING_REL),
        "utf8",
      ),
    ).toBe('export const settingVersion = "2.0.0";\n');

    // Boot C's real handshake/version HTTP server on Setting 2.0.0.
    let bootIdentityC = await versionReport(remoteC.home);
    let handshakeAsks = 0;
    const serverC = http.createServer(async (req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url === HANDSHAKE_PATH) {
        handshakeAsks += 1;
        res.end(JSON.stringify({ identity: bootIdentityC }));
        return;
      }
      res.end(JSON.stringify(await versionReport(remoteC.home)));
    });
    await new Promise<void>((resolve) => serverC.listen(0, "127.0.0.1", resolve));
    const portC = (serverC.address() as AddressInfo).port;

    let db: DatabaseSync | null = null;
    let service: MachinesService | null = null;
    try {
      // B and C start in-line on Setting 2.0.0.
      expect(runsPlan(runningBuild(bootIdentityC)!, planB2)).toBe(true);

      // Now B receives Setting 3.0.0 with IDENTICAL platform, cli, and web bundles.
      const hostB3 = await writeHostInstall(installB, carriedBuild, "3.0.0");
      const src3 = await readCarriedStore(hostB3.carriedDir);
      expect(src3.source.image).not.toBe(src2.image);
      await layCarriedStore(hostB3.carriedDir, path.join(homeB, "hmr"), {
        activation: "act-b-3",
      });
      const planB3 = resolvePushPlan(homeB, hostB3.argv1)!;
      // Same platform/cli/web means plan.version did not move, yet Setting 3.0.0 MUST update stale C.
      expect(planB3.version).toBe(planB2.version);
      expect(runsPlan(runningBuild(bootIdentityC)!, planB3)).toBe(false);
      expect(sameBuild(remoteC.harness(), planB3.harness)).toBe(false);

      // Failed next generation (4.0.0 with corrupt web archive) keeps B's 3.0.0 selection intact.
      const harnessB3 = fs.readFileSync(path.join(homeB, "hmr", "harness.json"), "utf8");
      const hostB4 = await writeHostInstall(installB, carriedBuild, "4.0.0");
      const src4 = await readCarriedStore(hostB4.carriedDir);
      const carriedManifest4 = JSON.parse(
        fs.readFileSync(path.join(hostB4.carriedDir, "harness.json"), "utf8"),
      ) as { web: { manifest: string } };
      fs.writeFileSync(path.join(hostB4.carriedDir, carriedManifest4.web.manifest), "not-gzip");
      await expect(
        layCarriedStore(hostB4.carriedDir, path.join(homeB, "hmr"), { activation: "act-b-4" }),
      ).rejects.toThrow(CarriedStoreInvalidError);
      expect(fs.readFileSync(path.join(homeB, "hmr", "harness.json"), "utf8")).toBe(harnessB3);
      expect(fs.existsSync(path.join(homeB, "hmr", "store", "carried", src4.source.image))).toBe(
        false,
      );

      // Drive real MachinesService.syncOutOfDate() on B while C's repo row already records planB3.version.
      db = openDatabase(":memory:");
      db.prepare(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES (?, ?, 1, ?)",
      ).run("admin", "x", "2026-10-26T00:00:00.000Z");
      db.prepare(
        "INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?, ?, ?)",
      ).run("default_project", "admin", "2026-10-26T00:00:00.000Z");
      const repo = new MachinesRepo(db);
      repo.patch("ssh:machine-c", {
        machineId: "MACHINE_C",
        version: planB3.version,
        installedAt: "2026-10-26T00:00:00.000Z",
        remotePort: portC,
      });
      repo.setMembers("default_project", ["ssh:machine-c"]);

      const steps: string[] = [];
      service = new MachinesService(
        homeB,
        "MACHINE_B",
        repo,
        {
          watchSessions: () => () => {},
          listAliases: () => ["machine-c"],
          resolvePlan: (dataRoot) => resolvePushPlan(dataRoot, hostB3.argv1),
          probe: async () => ({
            state: { kind: "running", port: portC, pid: 4242 },
            machineId: "MACHINE_C",
          }),
          runOn: async (_target, command) =>
            command.includes("uname")
              ? remoteC.channel.exec(command)
              : {
                  code: 0,
                  stdout: "---penguin-auth-token---\nremote-token\n",
                  stderr: "",
                  timedOut: false,
                },
          agent: () => new http.Agent(),
          install: async (opts) => {
            steps.push(`install(force:${String(opts.forceInstaller)})`);
            return installOnRemote({
              target: opts.target,
              plan: opts.plan,
              layout: opts.layout,
              onProgress: opts.onProgress,
              assets: opts.assets,
              forceInstaller: opts.forceInstaller,
              channel: remoteC.channel,
              argv1: hostB3.argv1,
            });
          },
          stopServer: async () => {
            steps.push("stop");
            return { ok: true as const };
          },
          startServer: async () => {
            steps.push("start");
            // Restarted C reloads its boot identity from its updated disk store.
            bootIdentityC = await versionReport(remoteC.home);
            return { ok: true as const };
          },
        },
        () => installerDir,
        remoteLayoutFor("release"),
      );

      await service.syncOutOfDate();

      expect(steps).toEqual(["install(force:true)", "stop", "start"]);
      expect(handshakeAsks).toBe(2);
      expect(runsPlan(runningBuild(bootIdentityC)!, planB3)).toBe(true);

      const parsedC3 = JSON.parse(remoteC.harness()) as {
        assets: { dir: string };
        installActivation?: unknown;
      };
      expect(parsedC3.installActivation).toBeUndefined();
      expect(sameBuild(remoteC.harness(), planB3.harness)).toBe(true);
      expect(
        fs.readFileSync(
          path.join(unpackedAssetsDir(path.join(remoteC.hmr, parsedC3.assets.dir)), ...SETTING_REL),
          "utf8",
        ),
      ).toBe('export const settingVersion = "3.0.0";\n');

      // C -> D hot relay keeps byte-for-byte parity, strips `.manifest.json`, and keeps the same assets hash.
      fs.writeFileSync(
        path.join(remoteC.hmr, parsedC3.assets.dir, ".manifest.json"),
        JSON.stringify({ files: {} }),
      );
      const cdFile = path.join(root, "cd.gz");
      expect(await writePushedBuildFile(remoteC.home, cdFile)).toBe(true);
      const bodyCD = zlib.gunzipSync(readPushedBuild(remoteC.home)!).toString("utf8");
      expect(zlib.gunzipSync(fs.readFileSync(cdFile)).toString("utf8")).toBe(bodyCD);
      const parsedCD = JSON.parse(bodyCD) as PushedBuild & {
        resident?: unknown;
        installActivation?: unknown;
      };
      expect(parsedCD.resident).toBeUndefined();
      expect(parsedCD.installActivation).toBeUndefined();
      expect(parsedCD.assets?.files[".manifest.json"]).toBeUndefined();
      expect(parsedCD.platform).toContain("selected-alt-app");

      const homeD = path.join(root, "home-d");
      const harnessD = await writePushedBuild(path.join(homeD, "hmr"), parsedCD, new Date(0));
      expect(sameBuild(harnessD, planB3.harness)).toBe(true);
      const parsedD = JSON.parse(harnessD) as { assets: { dir: string } };
      expect(
        fs.readFileSync(
          path.join(unpackedAssetsDir(path.join(homeD, "hmr", parsedD.assets.dir)), ...SETTING_REL),
          "utf8",
        ),
      ).toBe('export const settingVersion = "3.0.0";\n');
    } finally {
      service?.stop();
      db?.close();
      await new Promise<void>((resolve) => serverC.close(() => resolve()));
    }

    // --- Part 2: Two pre-M5 Homes carrying the same incomplete manifest + untrusted sender preflight ---
    const installPre = path.join(root, "install-pre-m5");
    const hostPre = await writeHostInstall(installPre, carriedBuild, "2.0.0");
    const unrelatedHost = await writeHostInstall(
      path.join(root, "install-other"),
      { ...carriedBuild, platform: 'export const app = "other-host-app";\n' },
      "9.9.9",
    );
    const hostHarnessText = fs.readFileSync(path.join(hostPre.carriedDir, "harness.json"), "utf8");
    const hostManifest = JSON.parse(hostHarnessText) as {
      platform: { bundle: string };
      cli: { bundle: string };
      web: { manifest: string };
      assets: { dir: string };
      source: { repo: string; revision: string };
    };
    const rawHash = crypto.createHash("sha256").update(hostHarnessText).digest("hex").slice(0, 16);
    const rewritePtr = (ptr: string) => `store/carried/${rawHash}/${ptr.slice("store/".length)}`;
    const warmHarness = JSON.stringify(
      {
        platform: { bundle: rewritePtr(hostManifest.platform.bundle) },
        cli: { bundle: rewritePtr(hostManifest.cli.bundle) },
        web: { manifest: rewritePtr(hostManifest.web.manifest) },
        assets: { dir: rewritePtr(hostManifest.assets.dir) },
        source: {
          repo: hostManifest.source.repo,
          revision: hostManifest.source.revision,
          channel: "shipped-image",
          image: rawHash,
        },
        installActivation: { image: rawHash, id: "act-pre-m5" },
      },
      null,
      2,
    );
    const warmHome = path.join(root, "warm-pre-m5");
    const warmHmr = path.join(warmHome, "hmr");
    fs.cpSync(
      path.join(hostPre.carriedDir, "store"),
      path.join(warmHmr, "store", "carried", rawHash),
      { recursive: true },
    );
    fs.writeFileSync(path.join(warmHmr, "harness.json"), warmHarness);

    // Matching host defers resolvePushPlan to ShippedImage (new M5 assets hash != old incomplete manifest);
    // unrelated host stays on direct plan so preflight fails closed without substituting another app.
    expect(resolvePushPlan(warmHome, hostPre.argv1)).toBeNull();
    expect(resolvePushPlan(warmHome, unrelatedHost.argv1)).not.toBeNull();

    const directWarmPlan: PushPlan = {
      baseVersion: "0.2.23",
      harness: warmHarness,
      hmrDir: warmHmr,
      version: "0.2.23+hmr.pre",
    };
    // Direct plan against an identical incomplete pre-M5 Home on C does NOT short-circuit as already-installed.
    expect(planMatchesHarness(directWarmPlan, warmHarness)).toBe(false);
    const sameIncompleteC = makeScriptedRemote(root, "pre-m5-c", "0.2.23", warmHarness);
    const repairOutcome = await installOnRemote({
      target: { alias: "pre-m5-c", user: "deploy" },
      layout: remoteLayoutFor("release"),
      plan: directWarmPlan,
      assets: () => installerDir,
      channel: sameIncompleteC.channel,
      argv1: hostPre.argv1,
    });
    expect(repairOutcome.kind).toBe("state-only");

    // Untrusted sources (unrelated host, forged source.image, symlinked app-plugins) fail BEFORE mutating C.
    const existingOldHarness = JSON.stringify({
      platform: { bundle: "store/platform/0000000000000000.mjs" },
    });
    const assertFailsUntouched = async (
      name: string,
      plan: PushPlan,
      argv1: string,
      expectedDetail: string,
    ) => {
      const targetRemote = makeScriptedRemote(root, name, "0.2.22", existingOldHarness);
      const outcome = await installOnRemote({
        target: { alias: name, user: "deploy" },
        layout: remoteLayoutFor("release"),
        plan,
        assets: () => installerDir,
        channel: targetRemote.channel,
        argv1,
      });
      expect(outcome).toMatchObject({ kind: "failed", step: "replicate the pushed version" });
      if (outcome.kind === "failed") expect(outcome.detail).toContain(expectedDetail);
      expect(targetRemote.calls.map((c) => c.verb)).toEqual(["exec"]);
      expect(targetRemote.version()).toBe("0.2.22");
      expect(targetRemote.harness()).toBe(existingOldHarness);
    };

    await assertFailsUntouched(
      "untouched-unrelated",
      directWarmPlan,
      unrelatedHost.argv1,
      "app-plugins",
    );
    expect(readPushedBuild(warmHome, unrelatedHost.argv1)).toBeNull();
    const unrelatedOut = path.join(root, "unrelated.gz");
    expect(await writePushedBuildFile(warmHome, unrelatedOut, unrelatedHost.argv1)).toBe(false);
    expect(fs.existsSync(unrelatedOut)).toBe(false);

    const forgedHome = path.join(root, "warm-forged");
    const forgedHmr = path.join(forgedHome, "hmr");
    fs.cpSync(warmHmr, forgedHmr, { recursive: true });
    const forgedBundleRel = `store/carried/${rawHash}/platform/deadbeef00000000.mjs`;
    fs.writeFileSync(path.join(forgedHmr, forgedBundleRel), 'export const app = "forged";\n');
    const forgedHarness = JSON.stringify(
      {
        ...(JSON.parse(warmHarness) as Record<string, unknown>),
        platform: { bundle: forgedBundleRel },
      },
      null,
      2,
    );
    fs.writeFileSync(path.join(forgedHmr, "harness.json"), forgedHarness);
    await assertFailsUntouched(
      "untouched-forged",
      { ...directWarmPlan, hmrDir: forgedHmr, harness: forgedHarness },
      hostPre.argv1,
      "app-plugins",
    );

    if (process.platform !== "win32") {
      const outside = path.join(root, "outside-secret.txt");
      fs.writeFileSync(outside, "secret");
      const linkPath = path.join(hostPre.appPluginsDir, "evil-link.js");
      fs.symlinkSync(outside, linkPath);
      try {
        expect(resolvePushPlan(warmHome, hostPre.argv1)).not.toBeNull();
        await assertFailsUntouched(
          "untouched-symlink",
          directWarmPlan,
          hostPre.argv1,
          "linked path",
        );
        expect(readPushedBuild(warmHome, hostPre.argv1)).toBeNull();
      } finally {
        fs.rmSync(linkPath, { force: true });
      }
    }

    // Matching-host ShippedImage repairs identical pre-M5 C without mutating warmHome, surviving A's deletion.
    const shippedPre = await new ShippedImage(
      path.join(warmHome, "machines", "release-image"),
      "0.2.23",
      hostPre.carriedDir,
    ).ready();
    expect(shippedPre.ok).toBe(true);
    if (!shippedPre.ok) throw new Error(shippedPre.detail);
    expect(sameBuild(warmHarness, shippedPre.plan.harness)).toBe(false);

    const repairedC = makeScriptedRemote(root, "repaired-c", "0.2.22", warmHarness);
    const repairedOutcome = await installOnRemote({
      target: { alias: "repaired-c", user: "deploy" },
      layout: remoteLayoutFor("release"),
      plan: shippedPre.plan,
      assets: () => installerDir,
      channel: repairedC.channel,
      argv1: hostPre.argv1,
    });
    expect(repairedOutcome).toMatchObject({ kind: "installed" });
    expect(fs.readFileSync(path.join(warmHmr, "harness.json"), "utf8")).toBe(warmHarness);

    // Delete A completely; repaired C still unpacks Setting 2.0.0 and relays it to D.
    fs.rmSync(installPre, { recursive: true, force: true });
    fs.rmSync(warmHome, { recursive: true, force: true });
    const parsedRepairedC = JSON.parse(repairedC.harness()) as { assets: { dir: string } };
    expect(
      fs.readFileSync(
        path.join(
          unpackedAssetsDir(path.join(repairedC.hmr, parsedRepairedC.assets.dir)),
          ...SETTING_REL,
        ),
        "utf8",
      ),
    ).toBe('export const settingVersion = "2.0.0";\n');
    const bodyRelayed = JSON.parse(
      zlib.gunzipSync(readPushedBuild(repairedC.home)!).toString("utf8"),
    ) as PushedBuild;
    const homeRelayedD = path.join(root, "relayed-d");
    const parsedRelayedD = JSON.parse(
      await writePushedBuild(path.join(homeRelayedD, "hmr"), bodyRelayed, new Date(0)),
    ) as { assets: { dir: string } };
    expect(
      fs.readFileSync(
        path.join(
          unpackedAssetsDir(path.join(homeRelayedD, "hmr", parsedRelayedD.assets.dir)),
          ...SETTING_REL,
        ),
        "utf8",
      ),
    ).toBe('export const settingVersion = "2.0.0";\n');
  });
});
