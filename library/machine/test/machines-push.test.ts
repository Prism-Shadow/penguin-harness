/**
 * installOnRemote's orchestration, driven against a scripted channel: which dialect it probes
 * in and over what, that the release installer rides the session's stdin pinned to the base,
 * that the hmr store rides the same stdin as a tarball, that a Windows host gets its own
 * connection and a copied script, that a machine carrying the release with an empty store gets
 * the store rather than a hand-over, and each outcome the page renders. The channel is what a
 * real MachineConnection speaks (transport/connection.ts); here every verb is recorded and
 * answered as the scenario dictates, so what is exercised is what the install asks of a
 * machine, not the far side.
 *
 * The archive keeps the manifest that selected its files when a push replaces it mid-pack.
 * If the manifest names a missing web artifact, replication fails before sending the archive.
 * A declared bundle outside the store is rejected even if the file exists.
 * An asset manifest supplies the blob references when the harness omits them. Packing a
 * store tree omits HMR temp files but keeps asset files ending in .tmp.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as tar from "tar";
import {
  installOnRemote,
  packHmrState,
  planOver,
} from "@prismshadow/penguin-library-machine/install-server";
import { remoteLayoutFor } from "@prismshadow/penguin-library-machine/layout";
import type { PushPlan } from "@prismshadow/penguin-library-machine/install-server";
import type { ExecResult, MachineChannel } from "@prismshadow/penguin-library-machine/transport";

const RELEASE = remoteLayoutFor("release");

interface Call {
  verb: "exec" | "stream" | "oneShot" | "copyTo";
  command: string;
  input?: Buffer;
}

/** How a scripted machine answers. */
interface Script {
  probe: string;
  /**
   * What the probe answers ONCE the installer has run, or the store was unpacked. The install path asks twice, and the
   * second answer is the machine reporting what it ended up with — a script that said the
   * same both times could not tell an install that took from one that ran cleanly and
   * changed nothing, which is the case the second ask exists for.
   */
  afterInstall?: string;
  /** A cmd.exe host: no `sh` to hold a session on, so the session dies unopened. */
  windows?: boolean;
  installExit?: number;
  /** What the installer prints, line by line as the session relays it; a success line by default. */
  installSays?: string[];
  /** How the machine reaches the two release sources (releaseReachCommand's answer); both by default. */
  reach?: string;
}

const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: "", timedOut: false });

function scripted(script: Script): MachineChannel & { calls: Call[] } {
  const calls: Call[] = [];
  let ran = false;
  const identity = () =>
    (ran ? (script.afterInstall ?? script.probe) : script.probe).replaceAll("\\n", "\n");
  const answer = (call: Call, onLine?: (line: string) => void): ExecResult => {
    calls.push(call);
    const { command } = call;
    if (command.includes("tar.gz.sha256")) {
      return ok(script.reach ?? "@@oss 206 0\n@@github 206 0\n");
    }
    if (command.startsWith("mktemp -d")) return ok("/tmp/penguin-release.Ab12Cd\n");
    if (command.includes("uname")) {
      return script.windows
        ? {
            code: 255,
            stdout:
              "the connection to this machine ended: 'sh' is not recognized as an internal or external command",
            stderr: "",
            timedOut: false,
          }
        : ok(identity());
    }
    if (command.includes("PROCESSOR_ARCHITECTURE")) return ok(identity());
    if (command.includes("tar -xzf -")) {
      ran = true;
      return ok("");
    }
    if (command.includes("sh -s") || command.includes("powershell")) {
      ran = true;
      const says = script.installSays ?? ["PenguinHarness 0.2.4 installed"];
      for (const line of says) onLine?.(line);
      return { ...ok(`${says.join("\n")}\n`), code: script.installExit ?? 0 };
    }
    return ok("");
  };
  return {
    calls,
    exec: async (command) => answer({ verb: "exec", command }),
    stream: async (command, opts) =>
      answer({ verb: "stream", command, input: opts.input }, opts.onLine),
    oneShot: async (command, opts = {}) =>
      answer(
        opts.input === undefined
          ? { verb: "oneShot", command }
          : { verb: "oneShot", command, input: opts.input },
      ),
    copyTo: async (localFiles, remoteDir) => {
      calls.push({
        verb: "copyTo",
        command: `${localFiles.map((f) => path.basename(f)).join(" ")} -> ${remoteDir}`,
      });
      return ok("");
    },
  };
}

describe("installOnRemote", () => {
  let work: string;
  const PLATFORM = { bundle: "store/platform/cafe0123456789ab.mjs" };
  const HARNESS = JSON.stringify({ platform: PLATFORM });

  /** A plan the way resolvePushPlan builds one, with a real hmr dir to pack. */
  const plan = (over: Partial<PushPlan> = {}): PushPlan => {
    const hmrDir = path.join(work, "hmr");
    const bundle = path.join(hmrDir, PLATFORM.bundle);
    fs.mkdirSync(path.dirname(bundle), { recursive: true });
    fs.writeFileSync(bundle, "//\n");
    fs.writeFileSync(path.join(hmrDir, "harness.json"), HARNESS);
    return {
      baseVersion: "0.2.4",
      harness: HARNESS,
      hmrDir,
      version: "0.2.4+hmr.cafe01234567",
      ...over,
    };
  };

  /** Where the push finds install.sh / install.ps1 — the repo root, in a source checkout. */
  const assets = () => path.resolve(__dirname, "..", "..", "..");

  beforeEach(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-push-test-"));
  });
  afterEach(() => {
    fs.rmSync(work, { recursive: true, force: true });
  });

  const target = { alias: "build-box", user: "deploy" };

  it("probes, installs and replicates over the ONE session, then asks what the machine now has", async () => {
    const channel = scripted({
      probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
      afterInstall: `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}`,
    });
    const progress: string[] = [];
    const outcome = await installOnRemote({
      target,
      layout: RELEASE,
      plan: plan(),
      assets,
      channel,
      onProgress: (line) => progress.push(line),
    });

    expect(outcome).toMatchObject({ kind: "installed" });
    const { calls } = channel;
    // Four commands, all on the session: no one-shot connection, no scp, no scratch dir.
    expect(calls.map((c) => c.verb)).toEqual(["exec", "stream", "stream", "exec"]);
    expect(calls[0]!.command).toContain("uname -s -m"); // identity first
    // The release is downloaded ON THE REMOTE, pinned to this server's own base, the
    // installer riding the session's stdin.
    expect(calls[1]!.command).toContain("PENGUIN_VERSION='v0.2.4' sh -s");
    expect(calls[1]!.input?.toString("utf8").startsWith("#!/")).toBe(true);
    // The hmr state crosses the same stdin as a tarball, into the hmr directory it was
    // tarred from.
    expect(calls[2]!.command).toContain('tar -xzf - -C "$s"');
    expect(calls[2]!.command).toContain(
      'mv -f "$s/harness.json" "$HOME/.penguin/data/hmr/harness.json"',
    );
    expect(calls[2]!.input?.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b])); // gzip
    // And the machine is asked what it ended up with, which is the only step that can tell
    // an install that took from one that ran cleanly and changed nothing.
    expect(calls[3]!.command).toContain("uname -s -m");
    expect(progress).toContain("linux-x64.");
    // The far side's own output is relayed as it arrives, not withheld until exit.
    expect(progress).toContain("PenguinHarness 0.2.4 installed");
  });

  it.skipIf(process.platform === "win32")(
    "reads the installer without parking the event loop on the read",
    async () => {
      // The installer asset is a FIFO: a read on it waits until a writer shows
      // up. Read synchronously, that wait parks the whole process — every other
      // request this server owes a client waits with it, which is the starved
      // GET /api/version the report shows. Read asynchronously, the loop keeps
      // turning while the bytes are outstanding.
      const assetsDir = path.join(work, "assets");
      fs.mkdirSync(assetsDir, { recursive: true });
      const fifo = path.join(assetsDir, "install.sh");
      execFileSync("mkfifo", [fifo]);
      const channel = scripted({
        probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
        afterInstall: `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}`,
      });
      const outcomePromise = installOnRemote({
        target,
        layout: RELEASE,
        plan: plan(),
        assets: () => assetsDir,
        channel,
      });
      // The install is now parked on the installer read; a timer must still fire.
      let ticked = false;
      await new Promise<void>((resolve) =>
        setTimeout(() => {
          ticked = true;
          resolve();
        }, 150),
      );
      expect(ticked).toBe(true);
      // Feed the installer; the install runs on over the channel to its outcome.
      await fs.promises.writeFile(fifo, "#!/bin/sh\n# the installer\n");
      await expect(outcomePromise).resolves.toMatchObject({ kind: "installed" });
    },
  );

  it("calls an install that ran cleanly and changed nothing a failure", async () => {
    // The installer exits 0 and says it installed; the machine still has nothing. Every step
    // answers for itself and none of them answers whether the thing on disk over there is now
    // this version — so without asking afterwards this is a success recorded at OUR version,
    // and syncOutOfDate filters on exactly that: the machine is excluded from the sweep that
    // would have tried again. A false success here seals itself in.
    const channel = scripted({ probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n" });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });

    expect(outcome).toMatchObject({ kind: "failed", step: "verify the install" });
    expect((outcome as { detail: string }).detail).toContain("still has no install");
  });

  it("calls a base that took without the pushed state a failure", async () => {
    // The store's unpack exited 0 and the base is exactly right, so every step answered for
    // itself; only the second probe can tell that the pushed half never landed. Blessing this
    // would record the machine at plan.version — the base plus that state's sha — and
    // syncOutOfDate filters on that record, so the machine would be left out of the very
    // sweep that would have pushed again.
    const channel = scripted({
      probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
      afterInstall: 'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n',
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });

    expect(outcome).toMatchObject({ kind: "failed", step: "verify the install" });
    expect((outcome as { detail: string }).detail).toContain("no pushed state");
  });

  it("a Windows host has no session to hold: the probe, a copied script and the store each get their own connection", async () => {
    const channel = scripted({
      probe: "Windows_NT AMD64\\n---penguin---\\n---penguin---\\n",
      afterInstall: `Windows_NT AMD64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}`,
      windows: true,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });

    expect(outcome).toMatchObject({ kind: "installed" });
    const { calls } = channel;
    // The session is tried first and dies unopened (cmd.exe has no sh); the Windows probe
    // then goes on a connection of its own.
    expect(calls[0]).toMatchObject({ verb: "exec" });
    expect(calls[0]!.command).toContain("uname -s -m");
    expect(calls[1]).toMatchObject({ verb: "oneShot" });
    expect(calls[1]!.command).toContain("%PROCESSOR_ARCHITECTURE%");
    // PowerShell cannot take the script on stdin, so a Windows remote gets a copy — scp'd to
    // the home directory, with the delete chained onto the command that runs it.
    expect(calls[2]!.verb).toBe("copyTo");
    expect(calls[2]!.command).toMatch(/^penguin-[0-9a-f]+\.ps1 -> \.$/);
    expect(calls[3]!.verb).toBe("oneShot");
    expect(calls[3]!.command).toContain('-File "%USERPROFILE%\\penguin-');
    expect(calls[3]!.command).toContain('-Version "v0.2.4"');
    expect(calls[3]!.command).toContain("& del /q");
    // The store, as stdin to a one-shot tar.
    expect(calls[4]).toMatchObject({ verb: "oneShot" });
    expect(calls[4]!.command).toContain("tar -xzf -");
    expect(calls[4]!.input?.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
  });

  it("a matching base is a hot update to hand on, not an install to perform", async () => {
    // Same release, different pushed state. Nothing to install — and streaming the store over
    // and restarting the process would swap the code under a server without asking whether it
    // can claim it: a runtime older than the pushed platform warns, falls back to its packaged
    // default and keeps serving, so from here the restart reads as a success. The caller sends
    // this down the machine's own update channel, which answers.
    const channel = scripted({
      probe:
        'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n{"platform":{"bundle":"store/platform/0123456789abcdef.mjs"}}\\n',
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome).toMatchObject({ kind: "state-only" });
    // The probe, and nothing else: no installer, and no store either.
    expect(channel.calls).toHaveLength(1);
  });

  it("a matching base over an EMPTY store gets the store, without the installer", async () => {
    // A release installed with nothing in its store — what a server that shipped no image of
    // its own left behind. Every command this side runs there goes through the CLI in that
    // store, so no server and no update channel can answer: the store crosses as a tarball,
    // and the machine is asked what it ended up with.
    const channel = scripted({
      probe: 'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n',
      afterInstall: `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}`,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome).toMatchObject({ kind: "installed" });
    const commands = channel.calls.map((c) => c.command);
    expect(commands.some((c) => c.includes("sh -s"))).toBe(false);
    expect(commands.filter((c) => c.includes("tar -xzf -"))).toHaveLength(1);
    expect(commands.at(-1)).toContain("uname -s -m");
  });

  it("fails replication when harness.json changes after planning, before sending the tar", async () => {
    const p = plan();
    fs.writeFileSync(path.join(p.hmrDir!, "harness.json"), HARNESS.replace("cafe", "feed"));
    const channel = scripted({
      probe: 'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n',
    });
    const outcome = await installOnRemote({
      target,
      plan: p,
      assets,
      channel,
      layout: RELEASE,
    });

    expect(outcome).toMatchObject({ kind: "failed", step: "replicate the pushed version" });
    expect((outcome as { detail: string }).detail).toContain(
      "harness.json changed after the push was planned",
    );
    expect(channel.calls.some((c) => c.command.includes("tar -xzf -"))).toBe(false);
  });

  it.each([
    [{ web: { manifest: "store/web/face0123456789ab.webz" } }, /web\.manifest.*missing/],
    [{ web: { manifest: 42 } }, /web\.manifest.*must be a store path string/],
    [{ web: {} }, /web\.manifest.*must be a store path string/],
    [{ web: null }, /web\.manifest.*must be a store path string/],
    [{ platform: { bundle: false } }, /platform\.bundle.*must be a store path string/],
    [{ cli: { bundle: [] } }, /cli\.bundle.*must be a store path string/],
    [{ assets: { dir: null } }, /assets\.dir.*must be a store path string/],
    [{ assets: { dir: "store/assets/missing" } }, /assets\.dir.*missing/],
    [{ assets: { dir: PLATFORM.bundle } }, /assets\.dir.*missing/],
  ] as const)(
    "fails replication before sending the tar for invalid declared artifacts (%j)",
    async (declared, error) => {
      const hmrDir = plan().hmrDir!;
      const cli = { bundle: "store/cli/beef0123456789ab.mjs" };
      fs.mkdirSync(path.join(hmrDir, "store", "cli"));
      fs.writeFileSync(path.join(hmrDir, cli.bundle), "//\n");
      const harness = JSON.stringify({ platform: PLATFORM, cli, ...declared });
      fs.writeFileSync(path.join(hmrDir, "harness.json"), harness);
      const channel = scripted({
        probe: 'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n',
        afterInstall: `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${harness}`,
      });
      const outcome = await installOnRemote({
        target,
        plan: planOver("0.2.4", hmrDir),
        channel,
        layout: RELEASE,
      });

      expect(outcome).toMatchObject({
        kind: "failed",
        step: "replicate the pushed version",
        detail: expect.stringMatching(error),
      });
      expect(channel.calls.some((c) => c.input !== undefined)).toBe(false);
    },
  );

  it.each(["store/../outside/cli.mjs", "store/linked/cli.mjs"])(
    "refuses a CLI bundle outside the store (%s), even when the file exists",
    async (bundle) => {
      const hmrDir = plan().hmrDir!;
      const outside = path.join(hmrDir, "outside");
      fs.mkdirSync(outside);
      fs.writeFileSync(path.join(outside, "cli.mjs"), "//\n");
      if (bundle.startsWith("store/linked/")) {
        fs.symlinkSync(outside, path.join(hmrDir, "store", "linked"), "junction");
      }
      fs.writeFileSync(path.join(hmrDir, "harness.json"), JSON.stringify({ cli: { bundle } }));

      await expect(packHmrState(hmrDir)).rejects.toThrow(/cli\.bundle.*outside the store/);
    },
  );

  it("does nothing when the remote already matches base AND pushed state", async () => {
    const channel = scripted({
      probe: `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}\\n`,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome).toMatchObject({ kind: "already-installed", version: "0.2.4+hmr.cafe01234567" });
    expect(channel.calls).toHaveLength(1); // the probe, and nothing else
  });

  it("packs the replicated state in this process: the state's own files, the helper still executable", async () => {
    const hmrDir = plan().hmrDir!;
    const assetsDir = "store/assets/a1";
    const helperPath = `${assetsDir}/spawn-helper`;
    const helper = path.join(hmrDir, helperPath);
    fs.mkdirSync(path.dirname(helper), { recursive: true });
    fs.writeFileSync(helper, "#!");
    fs.chmodSync(helper, 0o755);
    fs.writeFileSync(
      path.join(hmrDir, "harness.json"),
      JSON.stringify({ platform: PLATFORM, assets: { dir: assetsDir } }),
    );
    const file = path.join(work, "state.tgz");
    fs.writeFileSync(file, await packHmrState(hmrDir));
    const files = new Map<string, number>();
    await tar.t({
      file,
      onReadEntry: (entry) => {
        if (entry.type === "File") files.set(entry.path, entry.mode ?? 0);
      },
    });
    expect([...files.keys()].sort()).toEqual(["harness.json", helperPath, PLATFORM.bundle]);
    if (process.platform !== "win32") {
      expect(files.get(helperPath)! & 0o111).not.toBe(0);
    }
  });

  it("packs the bytes of a newline-terminated manifest from planOver, even during a concurrent push", async () => {
    const hmrDir = path.join(work, "hmr-pinned");
    const oldBundle = "store/platform/old.mjs";
    const newBundle = "store/platform/new.mjs";
    fs.mkdirSync(path.join(hmrDir, "store", "platform"), { recursive: true });
    fs.writeFileSync(path.join(hmrDir, oldBundle), "// old\n");
    fs.writeFileSync(path.join(hmrDir, newBundle), "// new\n");
    const harnessText = Buffer.from(
      `{\n  "platform": {"bundle": "${oldBundle}"},\n  "label": "初版"\n}\n`,
    );
    fs.writeFileSync(path.join(hmrDir, "harness.json"), harnessText);

    const packed = packHmrState(hmrDir, planOver("0.2.4", hmrDir).harness!);
    fs.writeFileSync(
      path.join(hmrDir, "harness.json.next"),
      JSON.stringify({ platform: { bundle: newBundle } }),
    );
    fs.renameSync(path.join(hmrDir, "harness.json.next"), path.join(hmrDir, "harness.json"));

    const file = path.join(work, "pinned.tgz");
    fs.writeFileSync(file, await packed);
    const unpacked = path.join(work, "unpacked");
    fs.mkdirSync(unpacked);
    await tar.x({ file, cwd: unpacked });
    expect(fs.readFileSync(path.join(unpacked, "harness.json"))).toEqual(harnessText);
    expect(fs.readFileSync(path.join(unpacked, oldBundle), "utf8")).toBe("// old\n");
    expect(fs.existsSync(path.join(unpacked, newBundle))).toBe(false);
  });

  it("packs asset blobs referenced by .manifest.json when the harness omits blobs", async () => {
    const hmrDir = path.join(work, "hmr-assets");
    const assetsDir = "store/assets/aaaa111122223333";
    const liveBlob = "a".repeat(64);
    const obsoleteBlob = "b".repeat(64);
    const blobPath = (sha: string) => `store/blobs/${sha.slice(0, 2)}/${sha}`;
    for (const rel of [
      `${assetsDir}/helper`,
      `${assetsDir}/data.tmp`,
      `${assetsDir}/.unpacked/spawn-helper`,
      `${assetsDir}/.unpacked.123.tmp/spawn-helper`,
      `${assetsDir}/.unpacked.config`,
      `${assetsDir}/archives/node-pty.tgz`,
      blobPath(liveBlob),
      blobPath(obsoleteBlob),
    ]) {
      fs.mkdirSync(path.dirname(path.join(hmrDir, rel)), { recursive: true });
      fs.writeFileSync(path.join(hmrDir, rel), rel);
    }
    fs.writeFileSync(
      path.join(hmrDir, assetsDir, ".manifest.json"),
      JSON.stringify({ files: { helper: liveBlob } }),
    );
    fs.writeFileSync(
      path.join(hmrDir, "harness.json"),
      JSON.stringify({ assets: { dir: assetsDir } }),
    );

    const file = path.join(work, "assets.tgz");
    fs.writeFileSync(file, await packHmrState(hmrDir));
    const files: string[] = [];
    await tar.t({
      file,
      onReadEntry: (entry) => {
        if (entry.type === "File") files.push(entry.path);
      },
    });
    expect(files.sort()).toEqual([
      "harness.json",
      `${assetsDir}/.manifest.json`,
      `${assetsDir}/.unpacked.config`,
      `${assetsDir}/archives/node-pty.tgz`,
      `${assetsDir}/data.tmp`,
      `${assetsDir}/helper`,
      blobPath(liveBlob),
    ]);
  });

  describe("a machine that cannot download the release itself", () => {
    const fresh = "Linux x86_64\\n---penguin---\\n---penguin---\\n";
    const after = `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}`;

    it("gets the package from this side: sent into a scratch directory, installed from it, the scratch removed", async () => {
      const pkg = path.join(work, "penguin-linux-x64.tar.gz");
      fs.writeFileSync(pkg, "the package");
      const asked: string[] = [];
      const channel = scripted({
        probe: fresh,
        afterInstall: after,
        reach: "@@oss 000 7\n@@github 000 28\n",
      });
      const outcome = await installOnRemote({
        target,
        plan: plan(),
        assets,
        channel,
        layout: RELEASE,
        carryRelease: async (version, platform) => {
          asked.push(`${version} ${platform}`);
          return { ok: true, file: pkg };
        },
      });
      expect(outcome).toMatchObject({ kind: "installed" });
      expect(asked).toEqual(["0.2.4 linux-x64"]);
      const archive = "/tmp/penguin-release.Ab12Cd/penguin-linux-x64.tar.gz";
      const sent = channel.calls.find((c) => c.command.startsWith("cat > "));
      expect(sent?.command).toBe(`cat > "${archive}"`);
      expect(sent?.input?.toString()).toBe("the package");
      const install = channel.calls.find((c) => c.command.includes("sh -s"));
      expect(install?.command).toContain(`PENGUIN_ARCHIVE='${archive}'`);
      expect(install?.command).not.toContain("PENGUIN_VERSION");
      expect(channel.calls.at(-1)?.command).toBe('rm -rf "/tmp/penguin-release.Ab12Cd"');
    });

    it("downloads it there after all when one source answers", async () => {
      let carried = 0;
      const channel = scripted({
        probe: fresh,
        afterInstall: after,
        reach: "@@oss 000 7\n@@github 206 0\n",
      });
      await installOnRemote({
        target,
        plan: plan(),
        assets,
        channel,
        layout: RELEASE,
        carryRelease: async () => {
          carried += 1;
          return { ok: false, detail: "unused" };
        },
      });
      expect(carried).toBe(0);
      expect(channel.calls.find((c) => c.command.includes("sh -s"))?.command).toContain(
        "PENGUIN_VERSION='v0.2.4'",
      );
    });

    it("stops before sending anything when both sources answer and neither has the release", async () => {
      const channel = scripted({ probe: fresh, reach: "@@oss 404 0\n@@github 404 0\n" });
      const outcome = await installOnRemote({
        target,
        plan: plan(),
        assets,
        channel,
        layout: RELEASE,
        carryRelease: async () => ({ ok: false, detail: "unused" }),
      });
      expect(outcome).toMatchObject({ kind: "failed", step: "download the release" });
      expect((outcome as { detail: string }).detail).toContain("v0.2.4");
      expect(channel.calls.some((c) => c.command.includes("sh -s"))).toBe(false);
    });

    it("says so when this side cannot fetch the package either", async () => {
      const channel = scripted({ probe: fresh, reach: "@@nocurl\n" });
      const outcome = await installOnRemote({
        target,
        plan: plan(),
        assets,
        channel,
        layout: RELEASE,
        carryRelease: async () => ({ ok: false, detail: "the mirror: fetch failed; GitHub: 403" }),
      });
      expect(outcome).toMatchObject({ kind: "failed", step: "download the release" });
      expect((outcome as { detail: string }).detail).toContain("GitHub: 403");
      expect(channel.calls.some((c) => c.command.includes("sh -s"))).toBe(false);
    });
  });

  it("a bare release plan streams nothing", async () => {
    const channel = scripted({
      probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
      afterInstall: 'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n',
    });
    const outcome = await installOnRemote({
      target,
      layout: RELEASE,
      plan: plan({ harness: null, hmrDir: null, version: "0.2.4" }),
      assets,
      channel,
    });
    expect(outcome).toMatchObject({ kind: "installed" });
    expect(channel.calls.some((c) => c.command.includes("tar -xzf -"))).toBe(false);
  });

  it("reports the installer's own output on failure", async () => {
    const channel = scripted({
      probe: 'Linux x86_64\\n---penguin---\\n{"version":"0.0.1"}\\n---penguin---\\n',
      installExit: 3,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome).toMatchObject({ kind: "failed", step: "install" });
    expect((outcome as { detail: string }).detail).toContain("PenguinHarness 0.2.4 installed");
  });

  it("leads ssh's own words with what to do when the session cannot be opened, and asks no second connection", async () => {
    const channel = scripted({ probe: "" });
    channel.exec = async (command) => {
      channel.calls.push({ verb: "exec", command });
      return {
        code: 255,
        stdout:
          "the connection to this machine ended: deploy@build-box: Permission denied (publickey).",
        stderr: "",
        timedOut: false,
      };
    };
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome).toMatchObject({ kind: "failed", step: "connect" });
    const { detail } = outcome as { detail: string };
    expect(detail).toMatch(/^build-box did not accept any key/);
    expect(detail).toContain("authorized_keys");
    expect(detail).toContain("Permission denied (publickey)");
    // ssh refused before any shell: the Windows dialect is not tried on a second connection.
    expect(channel.calls.map((c) => c.verb)).toEqual(["exec"]);
  });

  it("an unknown host key says to connect once by hand, not to set up a key", async () => {
    const channel = scripted({ probe: "" });
    channel.exec = async () => ({
      code: 255,
      stdout:
        "No ED25519 host key is known for box.example.net and you have requested strict checking.\nHost key verification failed.",
      stderr: "",
      timedOut: false,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    const { detail } = outcome as { detail: string };
    expect(detail).toContain("ssh build-box");
    expect(detail).toContain("Host key verification failed.");
    expect(detail).not.toContain("authorized_keys");
  });

  it("a machine that took this build through its own update channel already carries it", async () => {
    // Its HMR layer wrote harness.json itself on commit — its own pushedAt, its own spacing —
    // around the same content-named files. Read as text, that is a different build, and every
    // install would hand the same build over again.
    const theirs = JSON.stringify(
      {
        platform: { bundle: "store/platform/cafe0123456789ab.mjs" },
        pushedAt: "2026-10-10T00:00:00Z",
      },
      null,
      2,
    ).replaceAll("\n", "\\n");
    const channel = scripted({
      probe: `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${theirs}`,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome).toMatchObject({ kind: "already-installed" });
  });

  it("keeps curl's progress bar out of the log and quotes the installer's error as the failure", async () => {
    const channel = scripted({
      probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
      installSays: [
        "Downloading penguin-linux-x64.tar.gz from GitHub ...",
        "##########                    14.2%\r######################### 100.0%",
        "error: download failed from both the primary source and its fallback. Check your network, then retry.",
      ],
      installExit: 1,
    });
    const progress: string[] = [];
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
      onProgress: (line) => progress.push(line),
    });
    expect(progress.some((line) => line.includes("%"))).toBe(false);
    expect(progress).toContain("Downloading penguin-linux-x64.tar.gz from GitHub ...");
    expect(outcome).toMatchObject({
      kind: "failed",
      step: "install",
      detail:
        "error: download failed from both the primary source and its fallback. Check your network, then retry.",
    });
  });

  it("leads with the program's own error when the installer points above itself", async () => {
    const channel = scripted({
      probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
      installSays: [
        "Bundle checksum OK.",
        "Payload checksum OK.",
        "node: /lib64/libc.so.6: version `GLIBC_2.28' not found (required by node)",
        "error: candidate PenguinHarness failed to run (exit status 1). See the error above.",
      ],
      installExit: 1,
    });
    const outcome = await installOnRemote({
      target,
      plan: plan(),
      assets,
      channel,
      layout: RELEASE,
    });
    expect(outcome.kind).toBe("failed");
    if (outcome.kind !== "failed") return;
    expect(outcome.detail).not.toContain("checksum OK");
    const said = outcome.detail.split("\n");
    expect(said.at(-2)).toBe(
      "node: /lib64/libc.so.6: version `GLIBC_2.28' not found (required by node)",
    );
    expect(said.at(-1)).toBe(
      "error: candidate PenguinHarness failed to run (exit status 1). See the error above.",
    );
  });

  it("refuses a base that cannot name a release", async () => {
    const channel = scripted({
      probe: "Linux x86_64\\n---penguin---\\n---penguin---\\n",
      afterInstall: 'Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n',
    });
    const outcome = await installOnRemote({
      target,
      layout: RELEASE,
      plan: plan({ baseVersion: "0.0.0-hmr.cafe", version: "0.0.0-hmr.cafe" }),
      assets,
      channel,
    });
    expect(outcome).toMatchObject({ kind: "failed", step: "resolve the release" });
  });

  it("packHmrState packs referenced store entries before harness.json and skips obsolete bundles & .tmp files", async () => {
    const hmrDir = path.join(work, "hmr-selective");
    const livePlatform = "store/platform/aaaa111122223333.mjs";
    const liveCli = "store/cli/bbbb111122223333.mjs";
    const liveWeb = "store/web/cccc111122223333.webz";
    const liveBlob = "a".repeat(64);
    const obsoleteCli = "store/cli/dddd999988887777.mjs";
    const tmpFile = "store/cli/eeee000011112222.mjs.12345.tmp";

    for (const rel of [
      livePlatform,
      liveCli,
      liveWeb,
      `store/blobs/${liveBlob.slice(0, 2)}/${liveBlob}`,
      obsoleteCli,
      tmpFile,
    ]) {
      const abs = path.join(hmrDir, ...rel.split("/"));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, `// ${rel}\n`);
    }
    fs.writeFileSync(
      path.join(hmrDir, "harness.json"),
      JSON.stringify({
        platform: { bundle: livePlatform },
        cli: { bundle: liveCli },
        web: { manifest: liveWeb },
        blobs: [liveBlob],
      }),
    );

    const file = path.join(work, "selective.tgz");
    fs.writeFileSync(file, await packHmrState(hmrDir));
    const order: string[] = [];
    await tar.t({
      file,
      onReadEntry: (entry) => {
        if (entry.type === "File") order.push(entry.path);
      },
    });
    expect(order.at(-1)).toBe("harness.json");
    expect(order).toContain(livePlatform);
    expect(order).toContain(liveCli);
    expect(order).toContain(liveWeb);
    expect(order).toContain(`store/blobs/${liveBlob.slice(0, 2)}/${liveBlob}`);
    expect(order).not.toContain(obsoleteCli);
    expect(order).not.toContain(tmpFile);
  });

  it("keeps nested .tmp assets while skipping HMR temp files", async () => {
    const hmrDir = path.join(work, "hmr-temp-files");
    const asset = "store/assets/build/resources/data.tmp";
    for (const rel of [
      asset,
      "harness.json",
      "harness.json.tmp",
      "store/cli/build.tmp",
      "store/blobs/aa/blob.tmp",
    ]) {
      const abs = path.join(hmrDir, ...rel.split("/"));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, "{}");
    }

    const file = path.join(work, "temp-files.tgz");
    fs.writeFileSync(file, await packHmrState(hmrDir));
    const packed: string[] = [];
    await tar.t({
      file,
      onReadEntry: (entry) => {
        if (entry.type === "File") packed.push(entry.path);
      },
    });
    expect(packed.sort()).toEqual(["harness.json", asset]);
  });

  it.each([
    ["store/assets/build", "archives/native.tgz", true],
    ["store/carried/image/assets", "archives/native.tgz", true],
    ["store/assets/build", null, false],
    ["store/assets/build", "archives/._native.tgz", false],
  ] as const)(
    "packs %s with archive %s and omits unpacked caches: %s",
    async (assetsDir, archive, omitsCache) => {
      const hmrDir = path.join(work, "hmr-asset-archives");
      const unpacked = [".unpacked/spawn-helper", ".unpacked.123.tmp/native.node"];
      const payload = "resources/.unpacked/native.node";
      const files = archive === null ? [payload] : [payload, archive];
      for (const file of [...files, ...unpacked]) {
        const abs = path.join(hmrDir, assetsDir, file);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, "asset");
      }
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({ assets: { dir: assetsDir } }),
      );

      const file = path.join(work, "assets.tgz");
      fs.writeFileSync(file, await packHmrState(hmrDir));
      const packed: string[] = [];
      await tar.t({
        file,
        onReadEntry: (entry) => {
          if (entry.type === "File") packed.push(entry.path);
        },
      });
      const expected = omitsCache ? files : [...files, ...unpacked];
      expect(packed.sort()).toEqual(
        ["harness.json", ...expected.map((name) => `${assetsDir}/${name}`)].sort(),
      );
    },
  );

  it("forceInstaller (Reinstall) still replicates HMR store even when remote harness.json already matches plan.harness", async () => {
    const existing = `Linux x86_64\\n---penguin---\\n{"version":"0.2.4"}\\n---penguin---\\n${HARNESS}`;
    const channel = scripted({ probe: existing, afterInstall: existing });
    const progress: string[] = [];
    const outcome = await installOnRemote({
      target,
      layout: RELEASE,
      plan: plan(),
      assets,
      channel,
      forceInstaller: true,
      onProgress: (line) => progress.push(line),
    });
    expect(outcome).toMatchObject({ kind: "installed" });
    expect(progress).toContain("Replicating the pushed version…");
    expect(channel.calls.some((c) => c.command.includes("tar -xzf -"))).toBe(true);
  });

  it.skipIf(process.platform === "win32")(
    "unpackStoreCommand leaves existing harness.json untouched when the tar stream is truncated mid-transfer",
    async () => {
      const hmrDir = path.join(work, "hmr-atomic-src");
      fs.mkdirSync(path.join(hmrDir, "store", "cli"), { recursive: true });
      fs.writeFileSync(path.join(hmrDir, "store", "cli", "newcli.mjs"), "x".repeat(256 * 1024));
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({ cli: { bundle: "store/cli/newcli.mjs" } }),
      );
      const packed = await packHmrState(hmrDir);
      const truncated = packed.subarray(0, Math.max(64, Math.floor(packed.byteLength / 3)));

      const fakeHome = path.join(work, "remote-home");
      const remoteHmr = path.join(fakeHome, ".penguin", "data", "hmr");
      fs.mkdirSync(remoteHmr, { recursive: true });
      fs.writeFileSync(path.join(remoteHmr, "harness.json"), '{"old":true}');

      const { unpackStoreCommand } = await import("@prismshadow/penguin-library-machine/commands");
      const cmd = unpackStoreCommand("linux", RELEASE);
      expect(() =>
        execFileSync("sh", ["-c", cmd], {
          env: { ...process.env, HOME: fakeHome },
          input: truncated,
          stdio: ["pipe", "pipe", "pipe"],
        }),
      ).toThrow();

      expect(fs.readFileSync(path.join(remoteHmr, "harness.json"), "utf8")).toBe('{"old":true}');
      expect(fs.readdirSync(remoteHmr).filter((n) => n.startsWith(".staging-"))).toEqual([]);
    },
  );
});
