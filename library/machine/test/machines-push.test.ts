/**
 * installOnRemote's orchestration, driven against a scripted channel: which dialect it probes
 * in and over what, that the release installer rides the session's stdin pinned to the base,
 * that the hmr store rides the same stdin as a tarball, that a Windows host gets its own
 * connection and a copied script, and each outcome the page renders. The channel is what a
 * real MachineConnection speaks (transport/connection.ts) whatever the machine's kind; here
 * every verb is recorded and answered as the scenario dictates — the kind's diagnosis
 * included — so what is exercised is what the install asks of a machine, not the far side.
 * And one scenario through a real MachineConnection over a test kind: the host, not the kind,
 * serialises what runs outside the session.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as tar from "tar";
import { installOnRemote, packHmrState } from "@prismshadow/penguin-library-machine/install-server";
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
    if (command.includes("tar -xzmf -")) {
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
    // The scripted machine's kind reads a refused login the way the ssh kind does.
    diagnose: (result) =>
      /permission denied/i.test(result.stderr)
        ? "Connections use BatchMode: set up key or agent authentication for that host first."
        : null,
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

  const target: RemoteTarget = {
    address: "test:build-box",
    kind: "test",
    name: "build-box",
    machine: {} as Machine,
    node: "node",
  };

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
    expect(calls[2]!.command).toContain('tar -xzmf - -C "$HOME/.penguin/data/hmr"');
    expect(calls[2]!.command).toMatch(
      /mv -f "\$HOME\/\.penguin\/data\/hmr\/harness\.json\.[0-9a-f]{12}\.next" "\$HOME\/\.penguin\/data\/hmr\/harness\.json"/,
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
    expect(calls[4]!.command).toContain("tar -xzmf -");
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
    expect(commands.filter((c) => c.includes("tar -xzmf -"))).toHaveLength(1);
    expect(commands.at(-1)).toContain("uname -s -m");
  });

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
    expect([...files.keys()].sort()).toEqual(["harness.json.next", helperPath, PLATFORM.bundle]);
    if (process.platform !== "win32") {
      expect(files.get(helperPath)! & 0o111).not.toBe(0);
    }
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
    expect(channel.calls.some((c) => c.command.includes("tar -xzmf -"))).toBe(false);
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
        "Opening installer bundle ...",
        "Payload checksum OK.",
        "Extracting ...",
        "Installing ...",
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
    expect(outcome.detail).not.toContain("Installing ...");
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

  it("fails replication when harness.json changes after planning or names invalid/missing artifacts", async () => {
    const p = plan();
    fs.writeFileSync(path.join(p.hmrDir!, "harness.json"), HARNESS.replace("cafe", "feed"));
    const channel = scripted({
      probe: 'Linux x86_64\n---penguin---\n{"version":"0.2.4"}\n---penguin---\n',
    });
    const changed = await installOnRemote({ target, plan: p, assets, channel, layout: RELEASE });
    expect(changed).toMatchObject({ kind: "failed", step: "replicate the pushed version" });
    expect(channel.calls.some((c) => c.input !== undefined)).toBe(false);

    for (const declared of [
      { web: { manifest: "store/web/missing.webz" } },
      { cli: { bundle: "store/../outside/cli.mjs" } },
      { assets: { dir: PLATFORM.bundle } },
    ]) {
      const hmrDir = plan().hmrDir!;
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({ platform: PLATFORM, ...declared }),
      );
      await expect(packHmrState(hmrDir)).rejects.toThrow();
    }
  });

  it("packHmrState packs referenced entries and asset blobs and skips obsolete & .tmp files", async () => {
    const hmrDir = path.join(work, "hmr-selective");
    const livePlatform = "store/platform/aaaa111122223333.mjs";
    const assetsDir = "store/assets/build";
    const liveBlob = "a".repeat(64);
    const blobPath = `store/blobs/${liveBlob.slice(0, 2)}/${liveBlob}`;
    for (const rel of [
      livePlatform,
      `${assetsDir}/helper`,
      blobPath,
      "store/cli/obsolete.mjs",
      "store/cli/staging.mjs.tmp",
    ]) {
      const abs = path.join(hmrDir, ...rel.split("/"));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, rel);
    }
    fs.writeFileSync(
      path.join(hmrDir, assetsDir, ".manifest.json"),
      JSON.stringify({ files: { helper: liveBlob } }),
    );
    fs.writeFileSync(
      path.join(hmrDir, "harness.json"),
      JSON.stringify({ platform: { bundle: livePlatform }, assets: { dir: assetsDir } }),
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
    expect(order).toContain("harness.json.next");
    expect(order).toContain(livePlatform);
    expect(order).toContain(blobPath);
    expect(order).not.toContain("store/cli/obsolete.mjs");
    expect(order).not.toContain("store/cli/staging.mjs.tmp");
  });

  it("forceInstaller (Reinstall) replicates HMR store even when remote harness.json already matches", async () => {
    const existing = `Linux x86_64\n---penguin---\n{"version":"0.2.4"}\n---penguin---\n${HARNESS}`;
    const channel = scripted({ probe: existing, afterInstall: existing });
    const outcome = await installOnRemote({
      target,
      layout: RELEASE,
      plan: plan(),
      assets,
      channel,
      forceInstaller: true,
    });
    expect(outcome).toMatchObject({ kind: "installed" });
    expect(channel.calls.some((c) => c.command.includes("tar -xzmf -"))).toBe(true);
  });

  it("excludes runtime .unpacked/ caches from packed assets and packs in-memory harness bytes", async () => {
    const hmrDir = path.join(work, "hmr-unpacked-src");
    const assetsDir = "store/assets/aa11";
    fs.mkdirSync(path.join(hmrDir, assetsDir, "archives"), { recursive: true });
    fs.mkdirSync(path.join(hmrDir, assetsDir, ".unpacked", "node-pty"), { recursive: true });
    fs.mkdirSync(path.join(hmrDir, assetsDir, "plugins", "my-plugin", ".unpacked"), {
      recursive: true,
    });
    fs.writeFileSync(path.join(hmrDir, assetsDir, "archives", "node-pty.tgz"), "archive");
    fs.writeFileSync(path.join(hmrDir, assetsDir, ".unpacked", "node-pty", "pty.node"), "locked");
    fs.writeFileSync(
      path.join(hmrDir, assetsDir, "plugins", "my-plugin", ".unpacked", "runtime.js"),
      "export default 1;",
    );
    const manifestA = JSON.stringify({ assets: { dir: assetsDir } });
    fs.writeFileSync(path.join(hmrDir, "harness.json"), manifestA);

    const packed = await packHmrState(hmrDir, manifestA, "harness.json.deadbeef1234.next");
    const archive = path.join(work, "unpacked-filter.tgz");
    fs.writeFileSync(archive, packed);
    const files: string[] = [];
    await tar.t({
      file: archive,
      onReadEntry: (entry) => {
        if (entry.type === "File") files.push(entry.path);
      },
    });
    expect(files).toContain("harness.json.deadbeef1234.next");
    expect(files).toContain(`${assetsDir}/archives/node-pty.tgz`);
    expect(files).toContain(`${assetsDir}/plugins/my-plugin/.unpacked/runtime.js`);
    expect(files).not.toContain(`${assetsDir}/.unpacked/node-pty/pty.node`);

    // Trailing slash in assets.dir normalizes cleanly and still excludes top-level .unpacked/
    const manifestTrailing = JSON.stringify({ assets: { dir: `${assetsDir}/` } });
    fs.writeFileSync(path.join(hmrDir, "harness.json"), manifestTrailing);
    const packedTrailing = await packHmrState(hmrDir, manifestTrailing);
    const trailingArchive = path.join(work, "unpacked-trailing.tgz");
    fs.writeFileSync(trailingArchive, packedTrailing);
    const trailingFiles: string[] = [];
    await tar.t({
      file: trailingArchive,
      onReadEntry: (entry) => {
        if (entry.type === "File") trailingFiles.push(entry.path);
      },
    });
    expect(trailingFiles).toContain(`${assetsDir}/archives/node-pty.tgz`);
    expect(trailingFiles).not.toContain(`${assetsDir}/.unpacked/node-pty/pty.node`);
  });

  it.skipIf(process.platform === "win32")(
    "rejects store root, dot, and symlink paths escaping store/",
    async () => {
      const hmrDir = path.join(work, "hmr-escape-src");
      fs.mkdirSync(path.join(hmrDir, "store", "platform"), { recursive: true });
      const outside = path.join(work, "outside.mjs");
      fs.writeFileSync(outside, "secret");
      fs.symlinkSync(outside, path.join(hmrDir, "store", "platform", "escape.mjs"));

      for (const bad of ["store/", "store/.", "store/platform/escape.mjs"]) {
        fs.writeFileSync(
          path.join(hmrDir, "harness.json"),
          JSON.stringify({ platform: { bundle: bad } }),
        );
        await expect(packHmrState(hmrDir)).rejects.toThrow("must be a store path");
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "unpackStoreCommand leaves existing harness.json untouched when the tar stream is truncated",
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

      const { unpackStoreCommand } = await import("../src/commands.js");
      expect(() =>
        execFileSync("sh", ["-c", unpackStoreCommand("linux", RELEASE)], {
          env: { ...process.env, HOME: fakeHome },
          input: truncated,
          stdio: ["pipe", "pipe", "pipe"],
        }),
      ).toThrow();
      expect(fs.readFileSync(path.join(remoteHmr, "harness.json"), "utf8")).toBe('{"old":true}');
    },
  );
});

describe("what runs outside the session", () => {
  it("is serialised per machine by the host: the kind's oneShot, copyTo and ready never overlap for one address", async () => {
    const events: string[] = [];
    let inFlight = 0;
    let overlapped = false;
    const step = (name: string) => async () => {
      inFlight += 1;
      if (inFlight > 1) overlapped = true;
      events.push(`${name}+`);
      await new Promise((r) => setTimeout(r, 40));
      events.push(`${name}-`);
      inFlight -= 1;
    };
    const machine: Machine = {
      launch: async () => ({ program: "true", args: [] }),
      up: async () => {},
      ready: async () => {
        await step("ready")();
        return { ok: true };
      },
      dial: async () => {
        throw new Error("no dial");
      },
      oneShot: async (command) => {
        await step(`oneShot:${command}`)();
        return ok("");
      },
      copyTo: async () => {
        await step("copyTo")();
        return ok("");
      },
      diagnose: () => null,
      forwards: () => null,
    };
    const conn = connectionTo({
      address: "test:lane",
      kind: "test",
      name: "lane",
      machine,
      node: "node",
    });
    // The kind itself does not queue — each call would run at once if the host let it.
    await Promise.all([
      conn.oneShot("a"),
      conn.copyTo(["/x"], "."),
      conn.ready(),
      conn.oneShot("b"),
    ]);
    expect(overlapped).toBe(false);
    expect(events).toEqual([
      "oneShot:a+",
      "oneShot:a-",
      "copyTo+",
      "copyTo-",
      "ready+",
      "ready-",
      "oneShot:b+",
      "oneShot:b-",
    ]);
  });
});
