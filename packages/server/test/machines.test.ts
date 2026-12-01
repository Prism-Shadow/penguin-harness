/**
 * The pure half of the machines capability (platform code — see packages/hmr/README.md):
 * reading ~/.ssh/config for its aliases, reading what the identity probe answered, choosing
 * the Node runtime to send, the container the image travels in, finding the running
 * server's own pushable image, and the exact ssh/scp commands all of that turns into.
 * Replication stages each transfer separately and replaces open POSIX store files without
 * rewriting them in place. Windows leaves present store files alone and keeps the old
 * manifest if a new store file cannot be published. No network, no ssh binary.
 */
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import zlib from "node:zlib";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyUpgradeAnswer, readPushedBuild, refusalDetail } from "../src/machines/upgrade.js";
import {
  machineIdentity,
  parseHostAliases,
  parseHostEntries,
} from "@prismshadow/penguin-library-machine/ssh-config";
import {
  parseProbe,
  probeServerState,
  readServerStateCommand,
} from "@prismshadow/penguin-library-machine/server-state";
import {
  parseProbeOutput,
  posixProbe,
  windowsProbe,
} from "@prismshadow/penguin-library-machine/detect";
import { profileFromEnv, remoteLayoutFor } from "@prismshadow/penguin-library-machine/layout";
import { startRemoteServer } from "@prismshadow/penguin-library-machine/server-control";
import {
  cmdQuote,
  isAliveCommand,
  launchedPid,
  remotePenguin,
  runInstallScriptCommand,
  startServerCommand,
  uninstallCommand,
  unpackStoreCommand,
  scpArgs,
  shQuote,
  sshArgs,
  sessionArgs,
} from "@prismshadow/penguin-library-machine/commands";
import {
  installedRelease,
  packHmrState,
  resolvePushPlan,
  shippedImage,
} from "@prismshadow/penguin-library-machine/install-server";
import { askpassPlan, passwordEnv } from "@prismshadow/penguin-library-machine/transport/login";
import {
  explainSshFailure,
  sshFailureText,
} from "@prismshadow/penguin-library-machine/ssh-failure";
import { SshPasswords, passwordProblem } from "@prismshadow/penguin-library-machine/ssh-passwords";

const RELEASE = remoteLayoutFor("release");
const DEV = remoteLayoutFor("dev");

describe("the stored passwords", () => {
  it("keeps one private file per alias, named so no alias is a path, and deletes it", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-passwords-"));
    try {
      const store = new SshPasswords(root);
      store.save("nas", " p@ss word ");
      store.save("../up", "x");
      expect(store.read("nas")).toBe(" p@ss word ");
      expect(store.has("nas")).toBe(true);
      expect([...store.aliases()].sort()).toEqual(["../up", "nas"]);
      const dir = path.join(root, "ssh-passwords");
      expect(fs.readdirSync(dir).sort()).toEqual(
        [Buffer.from("../up").toString("hex"), Buffer.from("nas").toString("hex")].sort(),
      );
      if (process.platform !== "win32") {
        expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
        for (const name of fs.readdirSync(dir)) {
          expect(fs.statSync(path.join(dir, name)).mode & 0o777).toBe(0o600);
        }
      }
      store.save("nas", "replaced");
      expect(store.read("nas")).toBe("replaced");
      expect(store.remove("nas")).toBe(true);
      expect(store.has("nas")).toBe(false);
      expect(store.read("nas")).toBeNull();
      expect(store.remove("nas")).toBe(false);
      // The helper ssh runs holds no password: it prints the one its environment carries.
      const helper = fs.readFileSync(store.askpass(), "utf8");
      expect(helper).not.toContain("replaced");
      expect(helper).toContain("PENGUIN_SSH_PASSWORD");
      expect(passwordProblem("")).toBe("required");
      expect(passwordProblem("two\nlines")).toBe("invalid");
      expect(passwordProblem("fine")).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("parseHostAliases", () => {
  const noIncludes = () => [];

  it("lists declared aliases in file order, expanding multi-alias blocks", () => {
    const aliases = parseHostAliases(
      ["Host build-box", "  HostName 10.0.0.4", "", "Host gpu-1 gpu-1.lan", "  User root"].join(
        "\n",
      ),
      noIncludes,
    );
    expect(aliases).toEqual(["build-box", "gpu-1", "gpu-1.lan"]);
  });

  it("skips pattern entries — they configure other hosts rather than naming one", () => {
    const aliases = parseHostAliases(
      ["Host *", "  ServerAliveInterval 30", "Host !prod *.lan", "Host real"].join("\n"),
      noIncludes,
    );
    expect(aliases).toEqual(["real"]);
  });

  it("ignores comments and blank lines, and is case-insensitive like ssh", () => {
    expect(parseHostAliases("# Host commented\n\nhost lower\nHOST upper", noIncludes)).toEqual([
      "lower",
      "upper",
    ]);
  });

  it("follows Include through the supplied reader and de-duplicates the result", () => {
    const files: Record<string, string> = {
      "work/*": "Host build-box\nHost shared",
      personal: "Host shared\nHost nas",
    };
    const aliases = parseHostAliases(
      ["Include work/*", "Host laptop", "Include personal"].join("\n"),
      (pattern) => (files[pattern] === undefined ? [] : [files[pattern]]),
    );
    expect(aliases).toEqual(["build-box", "shared", "laptop", "nas"]);
  });

  it("reads every file one Include line names, in order", () => {
    const files: Record<string, string> = {
      "config.d/*": "Host gpu-1",
      "~/.orbstack/ssh/config": "Host orb",
    };
    const aliases = parseHostAliases(
      "Include config.d/*   ~/.orbstack/ssh/config\nHost laptop",
      (pattern) => (files[pattern] === undefined ? [] : [files[pattern]]),
    );
    expect(aliases).toEqual(["gpu-1", "orb", "laptop"]);
  });

  it("survives an include cycle instead of spinning", () => {
    const aliases = parseHostAliases("Include self\nHost top", () => ["Include self\nHost deep"]);
    expect(aliases).toContain("top");
    expect(aliases).toContain("deep");
  });
});

describe("parseHostEntries", () => {
  it("reads each host's own HostName, User and Port, a shared block for both its aliases, through Include", () => {
    const files: Record<string, string> = {
      "config.d/*": ["Host jump", "  HostName 203.0.113.5", "  Port=2222"].join("\n"),
    };
    const entries = parseHostEntries(
      [
        "Include config.d/*",
        "Host *",
        "  User everyone",
        "Host gpu-1 gpu-2",
        "  HostName gpu.lan",
        "  User root",
        "Match host gpu-1",
        "  Port 2200",
        "Host gpu-1",
        "  Port 2201",
        "  User nobody",
        "Host bare",
      ].join("\n"),
      (pattern) => (files[pattern] === undefined ? [] : [files[pattern]]),
    );
    expect(entries).toEqual([
      { alias: "jump", hostName: "203.0.113.5", port: 2222 },
      { alias: "gpu-1", hostName: "gpu.lan", user: "root", port: 2201 },
      { alias: "gpu-2", hostName: "gpu.lan", user: "root" },
      { alias: "bare" },
    ]);
  });
});

describe("machineIdentity", () => {
  it("is <user>@<alias>: the Linux account is part of the machine, the alias is the name", () => {
    expect(machineIdentity("build-box", "deploy")).toBe("deploy@build-box");
    expect(machineIdentity("build-box", "root")).toBe("root@build-box");
    expect(machineIdentity("build-box", "")).toBe("build-box");
  });
});

describe("identity probe", () => {
  it("asks in each shell's own dialect — sh cannot read the Windows one and vice versa", () => {
    expect(posixProbe(RELEASE)).toContain("uname -s -m");
    expect(posixProbe(RELEASE)).toContain('"$HOME/.penguin/lib/package.json"');
    expect(posixProbe(RELEASE)).toContain(".penguin/data/hmr/harness.json");
    expect(windowsProbe(RELEASE)).toContain("%PROCESSOR_ARCHITECTURE%");
    expect(windowsProbe(RELEASE)).toContain("%USERPROFILE%\\.penguin\\lib\\package.json");
    expect(windowsProbe(RELEASE)).toContain("%USERPROFILE%\\.penguin\\data\\hmr\\harness.json");
    expect(windowsProbe(RELEASE)).not.toContain(";");
    // The dev profile asks after ITS installation, never the release one beside it.
    expect(posixProbe(DEV)).toContain('"$HOME/.penguin-dev/lib/package.json"');
    expect(posixProbe(DEV)).toContain('"$HOME/.penguin-dev/data/hmr/harness.json"');
    expect(posixProbe(DEV)).not.toContain("$HOME/.penguin/");
    expect(windowsProbe(DEV)).toContain("%USERPROFILE%\\.penguin-dev\\lib\\package.json");
  });

  it("reads identity, installed version and pushed state from the three sections", () => {
    expect(
      parseProbeOutput(
        'Linux x86_64\n---penguin---\n{"name":"x","version":"0.2.2"}\n---penguin---\n{"platform":{}}\n',
      ),
    ).toEqual({
      platform: "linux",
      arch: "x64",
      installedVersion: "0.2.2",
      harness: '{"platform":{}}',
    });
  });

  it("a machine with nothing installed answers empty sections", () => {
    expect(parseProbeOutput("Linux x86_64\n---penguin---\n---penguin---\n")).toMatchObject({
      installedVersion: null,
      harness: null,
    });
  });

  it("skips a login banner before the identity line", () => {
    expect(
      parseProbeOutput("Welcome to build-box!\nLinux x86_64\n---penguin---\n---penguin---\n"),
    ).toMatchObject({ platform: "linux", arch: "x64" });
  });

  it("recognizes every platform-arch pair the release targets name", () => {
    expect(parseProbeOutput("Windows_NT AMD64\n---penguin---\n")).toMatchObject({
      platform: "win32",
      arch: "x64",
    });
    expect(parseProbeOutput("Darwin arm64\n---penguin---\n")).toMatchObject({
      platform: "darwin",
      arch: "arm64",
    });
    expect(parseProbeOutput("Linux aarch64\n---penguin---\n")).toMatchObject({
      platform: "linux",
      arch: "arm64",
    });
  });

  it("an unrecognized answer (or an error message) parses as null", () => {
    expect(
      parseProbeOutput("'uname' is not recognized as an internal or external command"),
    ).toBeNull();
    expect(parseProbeOutput("")).toBeNull();
  });

  it("a damaged manifest reads as nothing installed", () => {
    expect(parseProbeOutput("Linux x86_64\n---penguin---\nnot json at all")).toMatchObject({
      installedVersion: null,
    });
  });
});

describe("ssh / scp invocations", () => {
  const target = { alias: "build-box", user: "deploy" };

  it("never lets ssh prompt: a GUI has no terminal to type a password into", () => {
    const args = sshArgs(target, "uname -a");
    expect(args).toContain("BatchMode=yes");
    expect(args).toContain("ConnectTimeout=10");
    expect(scpArgs(target, ["/tmp/a"], "/tmp/dir")).toContain("BatchMode=yes");
  });

  it("selects the account on the command line, never by writing the ssh config", () => {
    expect(sshArgs(target, "true")).toContain("User=deploy");
    expect(sshArgs({ alias: "build-box", user: "" }, "true").join(" ")).not.toContain("User=");
  });

  it("holds ONE session per machine: no tty, a SOCKS listener on loopback, keepalives, sh", () => {
    const args = sessionArgs(target, 49152).join(" ");
    expect(args).toContain("-T");
    expect(args).toContain("-D 127.0.0.1:49152");
    expect(args).toContain("ExitOnForwardFailure=yes");
    expect(args).toContain("ServerAliveInterval=15");
    expect(args).toContain("BatchMode=yes");
    expect(args).toContain("User=deploy");
    expect(args.endsWith("build-box sh")).toBe(true);
    // Nothing is forwarded by name: any port on the machine is a channel through -D.
    expect(args).not.toContain("-L ");
  });

  it("signs a password machine in with the password alone, which never rides the command line", () => {
    const secret = "hunter2 & co";
    const login = {
      ...target,
      password: { askpass: "/r/machines/ssh-askpass/askpass", read: () => secret },
    };
    for (const args of [
      sshArgs(login, "uname -a"),
      sessionArgs(login, 49152),
      scpArgs(login, ["/tmp/a"], "/tmp/dir"),
    ]) {
      expect(args.join(" ")).not.toContain("hunter2");
      expect(args).not.toContain("BatchMode=yes");
      expect(args).toEqual(
        expect.arrayContaining([
          "BatchMode=no",
          "PreferredAuthentications=password,keyboard-interactive",
          "PubkeyAuthentication=no",
          "NumberOfPasswordPrompts=1",
          "User=deploy",
        ]),
      );
    }
    // The secret travels in the one child's environment, beside the helper that prints it.
    expect(passwordEnv({ PATH: "/usr/bin" }, "/r/machines/ssh-askpass/askpass", secret)).toEqual({
      PATH: "/usr/bin",
      SSH_ASKPASS: "/r/machines/ssh-askpass/askpass",
      SSH_ASKPASS_REQUIRE: "force",
      DISPLAY: ":0",
      PENGUIN_SSH_PASSWORD: secret,
    });
    expect(passwordEnv({ DISPLAY: ":1" }, "/a", secret).DISPLAY).toBe(":1");
  });

  it("hands the password to any OpenSSH it can make ask the helper, and refuses the rest naming the version", () => {
    expect(askpassPlan("OpenSSH_9.6p1 Ubuntu-3ubuntu13.5, OpenSSL 3.0.13", "linux")).toEqual({
      ok: true,
      detached: false,
    });
    // Before 8.4 the helper is asked only with no terminal to open: a session of its own.
    expect(askpassPlan("OpenSSH_8.2p1 Ubuntu-4ubuntu0.11, OpenSSL 1.1.1f", "linux")).toEqual({
      ok: true,
      detached: true,
    });
    expect(askpassPlan("OpenSSH_for_Windows_9.5p1, LibreSSL 3.8.2", "win32").ok).toBe(true);
    expect(askpassPlan("OpenSSH_for_Windows_8.1p1, LibreSSL 3.0.2", "win32")).toMatchObject({
      ok: false,
      ssh: "OpenSSH_for_Windows_8.1p1, LibreSSL 3.0.2",
      detail: expect.stringContaining("OpenSSH 8.4 or later"),
    });
  });

  it("reads 'Permission denied' by how the machine signs in, and reads its own sentence back the same", () => {
    const said = "deploy@10.0.0.9: Permission denied (publickey,password).";
    expect(explainSshFailure(said, "nas")?.reason).toBe("auth");
    expect(explainSshFailure(said, "nas", { password: true })?.reason).toBe("password-rejected");
    expect(
      explainSshFailure("Permission denied, please try again.", "nas", { password: true })?.reason,
    ).toBe("password-rejected");
    // A host that takes no password never asked for the stored one.
    expect(
      explainSshFailure("deploy@nas: Permission denied (publickey).", "nas", { password: true })
        ?.reason,
    ).toBe("password-not-offered");
    // ssh names an IdentityFile it could not load on its way to the password it did try.
    expect(
      explainSshFailure(`no such identity: /k/id: No such file or directory\n${said}`, "nas", {
        password: true,
      })?.reason,
    ).toBe("password-rejected");
    // What the transport led with reads the same to a caller that does not know the machine.
    const led = sshFailureText(said, "nas", { password: true })!;
    expect(led).toMatch(/^nas rejected the password saved for it\./);
    expect(explainSshFailure(led, "nas")?.reason).toBe("password-rejected");
  });

  it("refuses a SOCKS port that is not one", () => {
    expect(() => sessionArgs(target, 0)).toThrow(/bad port/);
    expect(() => sessionArgs(target, 70000)).toThrow(/bad port/);
  });

  it("a 200 is not yet a yes: blocked is a refusal, and a swap not written down is not durable", () => {
    // /api/hmr/upgrade answers 200 for `blocked` so clients keep one parsing path; the body
    // names what would have been discarded. And `persisted: false` is the machine saying the
    // swap is live and gone at its next restart.
    expect(
      classifyUpgradeAnswer(
        200,
        JSON.stringify({
          status: "blocked",
          dropped: [],
          missing: ["assets/spawn-helper"],
          invalid: [],
        }),
      ),
    ).toEqual({
      kind: "refused",
      detail: "it kept its current version — missing: assets/spawn-helper",
    });
    expect(
      classifyUpgradeAnswer(
        200,
        JSON.stringify({ status: "ok", persisted: false, web: { rev: "r" } }),
      ),
    ).toMatchObject({ kind: "upgraded", persisted: false });
    expect(
      classifyUpgradeAnswer(
        200,
        JSON.stringify({ status: "ok", persisted: true, web: { rev: "r" } }),
      ),
    ).toMatchObject({ kind: "upgraded", persisted: true });
    expect(classifyUpgradeAnswer(200, "<html>")).toMatchObject({ kind: "refused" });
  });

  it("repeats the machine's own words when it refuses a build", () => {
    expect(
      refusalDetail(
        409,
        JSON.stringify({ error: { code: "hmr_refused", message: "this runtime is too old" } }),
      ),
    ).toBe("this runtime is too old");
  });

  it("falls back to whatever it did say, rather than inventing a reason", () => {
    expect(refusalDetail(502, "<html>Bad Gateway</html>")).toBe("<html>Bad Gateway</html>");
    expect(refusalDetail(403, "   ")).toContain("403");
  });

  it("leaves the scp destination unquoted — modern scp transfers over SFTP, taking it literally", () => {
    const args = scpArgs(target, ["/local/image.pack"], "/tmp/penguin-abc123");
    expect(args.at(-1)).toBe("build-box:/tmp/penguin-abc123");
  });

  it("quotes per shell: single quotes for sh, double for cmd.exe", () => {
    expect(shQuote("/tmp/it's here")).toBe(`'/tmp/it'\\''s here'`);
    expect(cmdQuote("C:\\Users\\First Last\\tmp")).toBe('"C:\\Users\\First Last\\tmp"');
    expect(() => cmdQuote('C:\\weird"path')).toThrow();
  });

  it("takes the installer on stdin, so a POSIX install costs ONE ssh handshake", () => {
    expect(runInstallScriptCommand("v0.2.4", { platform: "linux" }, RELEASE)).toEqual({
      command: `PENGUIN_INSTALL_DIR="$HOME/.penguin" PENGUIN_VERSION='v0.2.4' sh -s`,
      scriptOnStdin: true,
    });
    // The dev profile installs beside the release program, never over it.
    expect(runInstallScriptCommand("v0.2.4", { platform: "linux" }, DEV).command).toContain(
      'PENGUIN_INSTALL_DIR="$HOME/.penguin-dev"',
    );
  });

  it("a dev-profile install leaves the machine's `penguin` command with the release one", () => {
    // The installer repoints ~/.local/bin/penguin (or extends the user Path) at whatever it
    // just installed; from the dev profile that would hand a person typing `penguin` the dev
    // program, run against the release data root.
    expect(runInstallScriptCommand("v0.2.4", { platform: "linux" }, DEV).command).toBe(
      `PENGUIN_INSTALL_DIR="$HOME/.penguin-dev" PENGUIN_VERSION='v0.2.4' sh -s -- --no-modify-path`,
    );
    expect(
      runInstallScriptCommand("v0.2.4", { platform: "win32", scriptPath: "%TEMP%\\p.ps1" }, DEV)
        .command,
    ).toContain(' -Version "v0.2.4" -NoModifyPath & del /q ');
    // The release profile owns the command, so its install is the installer's default.
    expect(runInstallScriptCommand("v0.2.4", { platform: "linux" }, RELEASE).command).not.toContain(
      "no-modify-path",
    );
  });

  it("runs a Windows remote's copy from a path, and deletes it in the same command", () => {
    expect(
      runInstallScriptCommand(
        "v0.2.4",
        {
          platform: "win32",
          scriptPath: "%USERPROFILE%\\penguin-ab12.ps1",
        },
        RELEASE,
      ),
    ).toEqual({
      command:
        'set "PENGUIN_INSTALL_DIR=%USERPROFILE%\\.penguin" & ' +
        'powershell -NoProfile -ExecutionPolicy Bypass -File "%USERPROFILE%\\penguin-ab12.ps1"' +
        ' -Version "v0.2.4" & del /q "%USERPROFILE%\\penguin-ab12.ps1"',
      scriptOnStdin: false,
    });
  });

  it("unpacks the streamed store into the hmr directory, the layer it was tarred from", () => {
    // install-server.ts tars `-C <root>/hmr harness.json store`, so the members are named
    // from THERE. Extracting into the data root instead lands them one directory above where
    // hmr/host.ts reads them: the machine keeps answering with whatever it already had, and
    // the replication reports success while achieving nothing.
    const linuxRelease = unpackStoreCommand("linux", RELEASE);
    expect(linuxRelease).toMatch(/s="\$HOME\/\.penguin\/data\/hmr\/\.staging-[0-9a-f-]+"/);
    expect(linuxRelease).toContain('tar -xzf - -C "$s"');
    expect(linuxRelease).toContain(
      'mv -f "$s/harness.json" "$HOME/.penguin/data/hmr/harness.json"',
    );

    const linuxDev = unpackStoreCommand("linux", DEV);
    expect(linuxDev).toMatch(/s="\$HOME\/\.penguin-dev\/data\/hmr\/\.staging-[0-9a-f-]+"/);
    expect(linuxDev).toContain(
      'mv -f "$s/harness.json" "$HOME/.penguin-dev/data/hmr/harness.json"',
    );

    const winRelease = unpackStoreCommand("win32", RELEASE);
    const name = winRelease.match(/\.staging-[0-9a-f-]+/)?.[0];
    const stage = `%USERPROFILE%\\.penguin\\data\\hmr\\${name}`;
    expect(winRelease).toContain(`mkdir "${stage}" && (tar -xzf - -C "${stage}"`);
    expect(winRelease).toContain(
      `move /Y "${stage}\\harness.json" "%USERPROFILE%\\.penguin\\data\\hmr\\harness.json"`,
    );
    expect(winRelease).toContain(`rmdir /S /Q "${stage}"`);
    expect(winRelease).not.toMatch(/%s%|%RANDOM%|set "s=/);
  });

  it.each(["linux", "win32"] as const)(
    "uses a unique staging directory for each %s transfer",
    (platform) => {
      const first = unpackStoreCommand(platform, RELEASE);
      const second = unpackStoreCommand(platform, RELEASE);
      expect(first).toMatch(/\.staging-[0-9a-f-]{36}/);
      expect(second).toMatch(/\.staging-[0-9a-f-]{36}/);
      expect(first).not.toBe(second);
    },
  );

  it.skipIf(process.platform === "win32")(
    "atomically replaces nested store files without touching another transfer",
    async () => {
      const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-replicate-"));
      const hmrDir = path.join(work, "source");
      const remoteHmr = path.join(work, ".penguin", "data", "hmr");
      const files = ["store/platform/live.mjs", "store/assets/build/nested/.helper"];
      const opened: number[] = [];
      try {
        for (const rel of files) {
          fs.mkdirSync(path.dirname(path.join(hmrDir, rel)), { recursive: true });
          fs.writeFileSync(path.join(hmrDir, rel), `new ${rel}`, { mode: 0o755 });
          fs.mkdirSync(path.dirname(path.join(remoteHmr, rel)), { recursive: true });
          fs.writeFileSync(path.join(remoteHmr, rel), `old ${rel}`);
          opened.push(fs.openSync(path.join(remoteHmr, rel), "r"));
        }
        const harness = JSON.stringify({
          platform: { bundle: files[0] },
          assets: { dir: "store/assets/build" },
        });
        fs.writeFileSync(path.join(hmrDir, "harness.json"), harness);
        fs.writeFileSync(path.join(remoteHmr, "harness.json"), '{"old":true}');
        const otherStage = path.join(remoteHmr, ".staging-other-transfer");
        fs.mkdirSync(otherStage);
        fs.writeFileSync(path.join(otherStage, "keep"), "in flight");
        const result = spawnSync("sh", ["-c", unpackStoreCommand("linux", RELEASE)], {
          env: { ...process.env, HOME: work },
          input: await packHmrState(hmrDir),
          encoding: "utf8",
        });
        expect(result.stderr).toBe("");
        expect(result.status).toBe(0);
        for (const [index, rel] of files.entries()) {
          expect(fs.readFileSync(path.join(remoteHmr, rel), "utf8")).toBe(`new ${rel}`);
          expect(fs.readFileSync(opened[index]!, "utf8")).toBe(`old ${rel}`);
          expect(fs.statSync(path.join(remoteHmr, rel)).mode & 0o111).toBe(0o111);
        }
        expect(fs.readFileSync(path.join(remoteHmr, "harness.json"), "utf8")).toBe(harness);
        expect(fs.readdirSync(remoteHmr).filter((name) => name.startsWith(".staging-"))).toEqual([
          ".staging-other-transfer",
        ]);
      } finally {
        for (const fd of opened) fs.closeSync(fd);
        fs.rmSync(work, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform !== "win32")(
    "preserves existing Windows store files and commits the manifest only after publishing",
    async () => {
      const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin replicate "));
      try {
        const source = path.join(work, "source");
        const dest = path.join(work, ".penguin", "data", "hmr");
        const assetDir = "store/assets/build/resources";
        const native = `${assetDir}/binding.node`;
        const same = `${assetDir}/same.node`;
        const fresh = `${assetDir}/fresh.bin`;
        const sameContent = "equal native module";
        fs.mkdirSync(path.join(source, assetDir), { recursive: true });
        fs.mkdirSync(path.join(dest, fresh), { recursive: true }); // block the move
        fs.writeFileSync(path.join(source, native), "incoming native module");
        fs.writeFileSync(path.join(source, same), sameContent);
        fs.writeFileSync(path.join(source, fresh), "fresh asset");
        fs.writeFileSync(path.join(dest, native), "installed native module");
        fs.writeFileSync(path.join(dest, same), sameContent);
        fs.writeFileSync(path.join(dest, "harness.json"), "{}");
        const manifest = JSON.stringify({ assets: { dir: "store/assets/build" } });
        fs.writeFileSync(path.join(source, "harness.json"), manifest);
        const input = await packHmrState(source);
        const replicate = () =>
          spawnSync(unpackStoreCommand("win32", RELEASE), {
            shell: true,
            env: { ...process.env, USERPROFILE: work },
            input,
            encoding: "utf8",
          });

        const blocked = replicate();
        expect(blocked.status, blocked.stderr).toBe(1);
        expect(fs.readFileSync(path.join(dest, "harness.json"), "utf8")).toBe("{}");
        expect(fs.readFileSync(path.join(dest, native), "utf8")).toBe("incoming native module");
        expect(fs.readFileSync(path.join(dest, same), "utf8")).toBe(sameContent);

        fs.rmdirSync(path.join(dest, fresh));
        const installed = replicate();
        expect(installed.status, installed.stderr).toBe(0);
        expect(fs.readFileSync(path.join(dest, native), "utf8")).toBe("incoming native module");
        expect(fs.readFileSync(path.join(dest, same), "utf8")).toBe(sameContent);
        expect(fs.readFileSync(path.join(dest, fresh), "utf8")).toBe("fresh asset");
        expect(fs.readFileSync(path.join(dest, "harness.json"), "utf8")).toBe(manifest);
        expect(fs.readdirSync(dest).some((name) => name.startsWith(".staging-"))).toBe(false);
      } finally {
        fs.rmSync(work, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "preserves a staging directory when creation fails",
    () => {
      const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-stage-collision-"));
      try {
        const command = unpackStoreCommand("linux", RELEASE);
        const name = command.match(/\.staging-[0-9a-f-]+/)![0];
        const stage = path.join(work, ".penguin", "data", "hmr", name);
        fs.mkdirSync(stage, { recursive: true });
        fs.writeFileSync(path.join(stage, "keep"), "in flight");
        const result = spawnSync("sh", ["-c", command], {
          env: { ...process.env, HOME: work },
          encoding: "utf8",
        });
        expect(result.status).not.toBe(0);
        expect(fs.readFileSync(path.join(stage, "keep"), "utf8")).toBe("in flight");
      } finally {
        fs.rmSync(work, { recursive: true, force: true });
      }
    },
  );
});

describe("the release a server stands on, and what it installs", () => {
  const manifest = JSON.stringify({ name: "@prismshadow/penguin-cli", version: "0.2.4" });
  const works: string[] = [];
  afterEach(() => {
    for (const work of works.splice(0)) fs.rmSync(work, { recursive: true, force: true });
  });
  /** A tarball install's program directory under a fresh temp dir, with its entry. */
  const tarball = () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-plan-"));
    works.push(work);
    const lib = path.join(work, "penguin", "lib");
    fs.mkdirSync(path.join(lib, "dist"), { recursive: true });
    fs.writeFileSync(path.join(lib, "dist", "penguin.js"), "//\n");
    fs.writeFileSync(path.join(lib, "package.json"), manifest);
    return { work, lib, entry: path.join(lib, "dist", "penguin.js") };
  };

  it("a tarball install stands on the release its lib/ names, and installs no bare release", () => {
    const { work, lib, entry } = tarball();
    expect(installedRelease(entry)).toEqual({ version: "0.2.4", dir: lib });
    // Nothing pushed here: what it installs is the image its release ships, not the bare
    // release, which would leave a machine with an empty store.
    expect(resolvePushPlan(work, entry)).toBeNull();
  });

  it("names the image its release ships beside the entry, and none when it ships none", () => {
    const { lib, entry } = tarball();
    expect(shippedImage(entry)).toBeNull();
    fs.writeFileSync(path.join(lib, "dist", "install-image.gz"), "x");
    expect(shippedImage(entry)).toEqual({
      baseVersion: "0.2.4",
      body: path.join(lib, "dist", "install-image.gz"),
    });
  });

  it("a pushed server adds its hmr state, sha-suffixed", () => {
    const { work, entry } = tarball();
    const hmrDir = path.join(work, "data", "hmr");
    fs.mkdirSync(hmrDir, { recursive: true });
    const harness = JSON.stringify({
      platform: { bundle: "store/platform/cafe0123456789ab.mjs" },
    });
    fs.writeFileSync(path.join(hmrDir, "harness.json"), harness);

    expect(resolvePushPlan(path.join(work, "data"), entry)).toMatchObject({
      baseVersion: "0.2.4",
      harness,
      hmrDir,
      version: "0.2.4+hmr.cafe01234567",
    });
  });

  it("names the harness, not its platform bundle: a web-only or CLI-only push is a new version, an assets-only one is not", () => {
    const { work, entry } = tarball();
    const hmrDir = path.join(work, "data", "hmr");
    fs.mkdirSync(hmrDir, { recursive: true });
    const versionOf = (over: Record<string, unknown>) => {
      fs.writeFileSync(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({
          platform: { bundle: "store/platform/cafe0123456789ab.mjs" },
          cli: { bundle: "store/cli/0123456789abcdef.mjs" },
          web: { manifest: "store/web/89abcdef01234567.webz" },
          assets: { dir: "store/assets/1111111111111111" },
          ...over,
        }),
      );
      return resolvePushPlan(path.join(work, "data"), entry)!.version;
    };
    const base = versionOf({});
    expect(base).toMatch(/^0\.2\.4\+hmr\.[0-9a-f]{12}$/);
    // The machines sweep compares this string, so each part of the harness has to move it.
    expect(versionOf({ web: { manifest: "store/web/ffffffffffffffff.webz" } })).not.toBe(base);
    expect(versionOf({ cli: { bundle: "store/cli/ffffffffffffffff.mjs" } })).not.toBe(base);
    expect(versionOf({ platform: { bundle: "store/platform/ffffffffffffffff.mjs" } })).not.toBe(
      base,
    );
    // Assets are what a harness loads, not the harness.
    expect(versionOf({ assets: { dir: "store/assets/2222222222222222" } })).toBe(base);
  });

  // Where electron-builder puts the app directory (asar off): beside the executable on Windows
  // and Linux, inside the bundle on macOS, whose resources directory is capitalized.
  it.each([
    { os: "Windows and Linux", appPath: ["resources", "app"] },
    { os: "macOS", appPath: ["PenguinHarness.app", "Contents", "Resources", "app"] },
  ])(
    "packaged desktop app on $os: its own manifest names the release, and its dist/ the image it ships",
    ({ appPath }) => {
      const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-plan-"));
      works.push(work);
      const appDir = path.join(work, ...appPath);
      fs.mkdirSync(path.join(appDir, "dist"), { recursive: true });
      // The packed manifest: electron-builder's extraMetadata renames it, the version stays.
      fs.writeFileSync(
        path.join(appDir, "package.json"),
        JSON.stringify({ name: "penguin-harness-desktop", version: "0.2.4" }),
      );
      fs.writeFileSync(path.join(appDir, "dist", "install-image.gz"), "x");

      const entry = path.join(appDir, "dist", "server.js");
      expect(installedRelease(entry)).toEqual({ version: "0.2.4", dir: appDir });
      expect(shippedImage(entry)).toEqual({
        baseVersion: "0.2.4",
        body: path.join(appDir, "dist", "install-image.gz"),
      });
    },
  );

  it("a desktop SOURCE run stands on no release: packages/desktop is not under resources/", () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-plan-"));
    works.push(work);
    const pkgDir = path.join(work, "packages", "desktop");
    fs.mkdirSync(path.join(pkgDir, "dist"), { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, "package.json"),
      JSON.stringify({ name: "@prismshadow/penguin-desktop", version: "0.2.4" }),
    );
    fs.writeFileSync(path.join(pkgDir, "dist", "install-image.gz"), "x");

    expect(installedRelease(path.join(pkgDir, "dist", "server.js"))).toBeNull();
    expect(shippedImage(path.join(pkgDir, "dist", "server.js"))).toBeNull();
  });

  it("a dev checkout stands on no release and answers null", () => {
    expect(installedRelease("/repo/packages/server/src/index.ts")).toBeNull();
    expect(installedRelease(undefined)).toBeNull();
    expect(resolvePushPlan(null, "/repo/packages/server/src/index.ts")).toBeNull();
  });
});

describe("shipping the installers", () => {
  /**
   * The push copies these files out of dist/; they are never imported, so nothing in the
   * module graph would notice one going missing from a built package. The build copies them
   * in (tsup.config.ts's onSuccess), and that copy is worth an assertion rather than a comment.
   */
  it.each(["install.sh", "install.ps1"])("%s is copied into dist at build time", (name) => {
    const built = path.resolve(__dirname, "..", "dist", name);
    if (!fs.existsSync(built)) return; // Not built in this run; `pnpm build` covers it in CI.
    const source = path.resolve(__dirname, "..", "..", "..", name);
    expect(fs.readFileSync(built, "utf8")).toBe(fs.readFileSync(source, "utf8"));
  });
});

describe("asking `penguin server status` in the machine's own dialect", () => {
  const target = { alias: "nas", user: "deploy" };
  const answered = {
    code: 0,
    stdout: `${JSON.stringify({ running: true, port: 7364, pid: 42, machineId: "LNrJdHAZJ91G58i0" })}\n`,
    stderr: "",
    timedOut: false,
  };
  // What cmd.exe says to `"$HOME/.penguin/node/bin/node"`: not "no such command", a path
  // with four literal characters in it.
  const cmdSaid = {
    code: 1,
    stdout: "The system cannot find the path specified.\r\n",
    stderr: "",
    timedOut: false,
  };

  it("speaks cmd.exe to a Windows machine: no $HOME, node.exe, backslashes", () => {
    const command = readServerStateCommand("win32", RELEASE);
    expect(command).toContain("%USERPROFILE%\\.penguin\\node\\node.exe");
    expect(command).toContain("lib\\dist\\penguin-hmr.js");
    expect(command).not.toContain("$HOME");
    expect(readServerStateCommand("linux", RELEASE)).toContain("$HOME/.penguin/node/bin/node");
    // Each profile's CLI acts on that profile's root, on either kind of machine.
    expect(readServerStateCommand("linux", DEV)).toContain(
      'PENGUIN_HOME="$HOME/.penguin-dev/data"',
    );
    expect(readServerStateCommand("win32", DEV)).toContain(
      'set "PENGUIN_HOME=%USERPROFILE%\\.penguin-dev\\data"',
    );
  });

  it("carries the profile to the far side, so a server started there reaches on in the same one", () => {
    // That server has a machines service of its own, and it reads its layout from
    // PENGUIN_PROFILE. Without the variable a dev-profile server would reach the NEXT
    // machine's release installation — the profile would hold for exactly one hop.
    expect(readServerStateCommand("linux", DEV)).toContain(" PENGUIN_PROFILE=dev ");
    expect(readServerStateCommand("win32", DEV)).toContain('set "PENGUIN_PROFILE=dev" & ');
    // Named for release too: an account exporting the variable cannot flip a release server.
    expect(readServerStateCommand("linux", RELEASE)).toContain(" PENGUIN_PROFILE=release ");
    expect(startServerCommand(7371, DEV)).toContain(" PENGUIN_PROFILE=dev ");
  });

  it("a machine whose platform is on record is asked once, in that dialect", async () => {
    const asked: string[] = [];
    const probe = await probeServerState(
      target,
      RELEASE,
      async (_t, command) => {
        asked.push(command);
        return answered;
      },
      "win32",
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("%USERPROFILE%");
    expect(probe.state).toMatchObject({ kind: "running", port: 7364 });
  });

  it("a machine whose platform is unknown is asked the POSIX way, then the Windows way", async () => {
    const asked: string[] = [];
    const probe = await probeServerState(
      target,
      RELEASE,
      async (_t, command) => {
        asked.push(command);
        return command.includes("%USERPROFILE%") ? answered : cmdSaid;
      },
      null,
    );
    expect(asked).toHaveLength(2);
    expect(probe).toMatchObject({ state: { kind: "running" }, machineId: "LNrJdHAZJ91G58i0" });
  });

  it("when neither dialect answers, what the POSIX attempt heard is what is reported", async () => {
    const refused = {
      code: 255,
      stdout: "",
      stderr: "ssh: connect to host nas port 22: Connection refused",
      timedOut: false,
    };
    const probe = await probeServerState(target, RELEASE, async () => refused, null);
    expect(probe.state).toMatchObject({
      kind: "unreachable",
      detail: expect.stringContaining("Connection refused"),
    });
  });

  it("a machine whose store holds no CLI is said to need installing again, not to run `penguin`", async () => {
    // What every release's `penguin-hmr` answers on a root nothing was installed into: its advice
    // is for a person at that machine's terminal, and the remedy from here is an install. Two
    // dialects are in the field — the sentences older releases shipped, and the named reports
    // this version answers with — and the page reads both.
    for (const said of [
      "no CLI pushed to /home/cnns/.penguin/data; use `penguin` instead",
      "the CLI pushed to /home/cnns/.penguin/data is unusable: the committed CLI bundle is missing from the store: /home/cnns/.penguin/data/hmr/store/cli/x.mjs",
      "own-entry: nothing is pushed to /home/cnns/.penguin/data; use `penguin` instead",
      "record-unsupported: /home/cnns/.penguin/data/hmr/harness.json is not readable JSON: Unexpected token",
      "record-unsupported: harness.json's CLI half carries no recorded entry; push or install this version once",
      "cli-unloadable: /home/cnns/.penguin/data/hmr/store/cli/x.mjs: Cannot find module 'y'",
    ]) {
      const probe = await probeServerState(
        target,
        RELEASE,
        async () => ({ code: 1, stdout: `${said}\n`, stderr: "", timedOut: false }),
        "linux",
      );
      expect(probe.state).toMatchObject({ kind: "unreachable" });
      const detail = (probe.state as { detail: string }).detail;
      expect(detail).toMatch(/^PenguinHarness is installed on that machine without the build/);
      expect(detail).toContain("Install it again from this page");
      expect(detail).toContain(said);
    }
  });
});

describe("reading what `penguin server status` answered", () => {
  const answer = (o: Record<string, unknown>) => JSON.stringify(o);

  it("takes the state and the id out of the machine's own JSON", () => {
    expect(
      parseProbe(answer({ running: true, port: 7364, pid: 42, machineId: "LNrJdHAZJ91G58i0" })),
    ).toEqual({ state: { kind: "running", port: 7364, pid: 42 }, machineId: "LNrJdHAZJ91G58i0" });
  });

  it("reads a machine with nothing serving, and one that has no id yet", () => {
    expect(parseProbe(answer({ running: false, port: null, pid: null, machineId: null }))).toEqual({
      state: { kind: "stopped" },
      machineId: null,
    });
  });

  it("finds the answer under a login shell's own banner", () => {
    const said = `Welcome to build-box!\n{ not json }\n${answer({ running: false })}\n`;
    expect(parseProbe(said).state).toEqual({ kind: "stopped" });
  });

  it("says it cannot tell rather than inventing a state out of a shape it does not know", () => {
    // Neither of these is a state any machine reported; both would be made up on this side.
    // A truthy string reads as up, and a claim of running carrying no port reads as down —
    // the two directions this side could least afford to be wrong in.
    const stringly = answer({ running: "false", port: 1, pid: 2 });
    expect(parseProbe(stringly).state).toEqual({ kind: "unreachable", detail: stringly });
    const portless = answer({ running: true, machineId: "LNrJdHAZJ91G58i0" });
    expect(parseProbe(portless).state).toEqual({ kind: "unreachable", detail: portless });
  });

  it("says it cannot tell rather than 'stopped' when there is no answer at all", () => {
    // A build too old for the subcommand prints an error. Reading that as a well-formed "no"
    // would turn every such machine into a silently wrong one.
    const said = "error: unknown command 'status'";
    expect(parseProbe(said).state).toEqual({ kind: "unreachable", detail: said });
  });
});

describe("startServerCommand", () => {
  it("survives nohup: the data root rides on `env`, never as a bare assignment nohup would run", () => {
    const command = startServerCommand(7371, DEV);
    expect(command).toContain('nohup env PENGUIN_HOME="$HOME/.penguin-dev/data" ');
    expect(command).not.toMatch(/nohup PENGUIN_HOME=/);
    expect(command).toContain("server --host 127.0.0.1 --port 7371");
    expect(command).toContain('"$HOME/.penguin-dev/data/server.log"');
  });

  it("starts the server knowing it is a machine, and only the server", () => {
    // The flag rides in the same `env` as the data root, so nohup still runs the program.
    expect(startServerCommand(7371, DEV)).toMatch(
      /nohup env PENGUIN_HOME="[^"]+" PENGUIN_PROFILE=dev PENGUIN_MACHINE=1 "/,
    );
    expect(remotePenguin("linux", DEV)).not.toContain("PENGUIN_MACHINE");
  });

  it("prints the launched pid, and nothing else reads as one", () => {
    expect(startServerCommand(7371, DEV).endsWith("& echo $!")).toBe(true);
    expect(launchedPid("4242\n")).toBe(4242);
    expect(launchedPid("Welcome to build-box!\n4242\n")).toBe(4242);
    expect(launchedPid("")).toBeNull();
    expect(launchedPid("nohup: ignoring input\n")).toBeNull();
    expect(launchedPid("0\n")).toBeNull();
  });
});

// The command runs in a real POSIX shell against a home of its own: what is left on disk is the
// behaviour. Windows machines are refused before this command is ever built (service.ts).
describe.skipIf(process.platform === "win32")("removing the program from a machine", () => {
  const homes: string[] = [];
  afterEach(() => {
    for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
  });

  /** A home with an installed program in the layout's directory, data included. */
  const installedHome = (dir: string) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-uninstall-"));
    homes.push(home);
    for (const part of ["bin", "lib", "web", "node", "data/hmr", ".old.123"]) {
      fs.mkdirSync(path.join(home, dir, part), { recursive: true });
      fs.writeFileSync(path.join(home, dir, part, "file"), "x");
    }
    fs.mkdirSync(path.join(home, ".local", "bin"), { recursive: true });
    return home;
  };
  const run = (command: string, home: string) =>
    spawnSync("sh", ["-c", command], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  const left = (home: string, dir: string) =>
    fs.existsSync(path.join(home, dir)) ? fs.readdirSync(path.join(home, dir)).sort() : null;

  it("removes the program and keeps its data", () => {
    const home = installedHome(".penguin-dev");
    const done = run(uninstallCommand(DEV, false), home);
    expect(done.status).toBe(0);
    expect(left(home, ".penguin-dev")).toEqual(["data"]);
    expect(fs.existsSync(path.join(home, ".penguin-dev/data/hmr/file"))).toBe(true);
    expect(done.stdout).toContain("removed");
  });

  it("removes the data too when asked, and the directory it leaves empty", () => {
    const home = installedHome(".penguin-dev");
    expect(run(uninstallCommand(DEV, true), home).status).toBe(0);
    expect(left(home, ".penguin-dev")).toBeNull();
  });

  it("leaves what it did not install, and the directory that holds it", () => {
    const home = installedHome(".penguin-dev");
    fs.writeFileSync(path.join(home, ".penguin-dev", "notes.txt"), "mine");
    expect(run(uninstallCommand(DEV, true), home).status).toBe(0);
    expect(left(home, ".penguin-dev")).toEqual(["notes.txt"]);
  });

  it("takes the release's `penguin` command only while it still points at this program", () => {
    const ours = installedHome(".penguin");
    fs.symlinkSync(path.join(ours, ".penguin/bin/penguin"), path.join(ours, ".local/bin/penguin"));
    expect(run(uninstallCommand(RELEASE, false), ours).status).toBe(0);
    expect(fs.existsSync(path.join(ours, ".local/bin/penguin"))).toBe(false);

    const theirs = installedHome(".penguin");
    fs.symlinkSync("/opt/other/penguin", path.join(theirs, ".local/bin/penguin"));
    expect(run(uninstallCommand(RELEASE, false), theirs).status).toBe(0);
    expect(fs.readlinkSync(path.join(theirs, ".local/bin/penguin"))).toBe("/opt/other/penguin");

    // The dev layout never owned the command, whatever it points at.
    const dev = installedHome(".penguin-dev");
    fs.symlinkSync(
      path.join(dev, ".penguin-dev/bin/penguin"),
      path.join(dev, ".local/bin/penguin"),
    );
    expect(run(uninstallCommand(DEV, false), dev).status).toBe(0);
    expect(fs.lstatSync(path.join(dev, ".local/bin/penguin")).isSymbolicLink()).toBe(true);
  });

  it("finds nothing to remove on a machine with nothing installed, and says so", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-uninstall-"));
    homes.push(home);
    const done = run(uninstallCommand(DEV, false), home);
    expect(done.status).toBe(0);
    expect(done.stdout).toContain("nothing installed");
  });
});

describe("startRemoteServer", () => {
  const target = { alias: "nas", user: "" };
  const said = (stdout: string) => ({ code: 0, stdout, stderr: "", timedOut: false });
  const status = (o: Record<string, unknown>) => said(`${JSON.stringify(o)}\n`);
  /** Runs a start with the wait's sleeps collapsed; the probe interval is not under test. */
  async function settled<T>(work: Promise<T>): Promise<T> {
    await vi.runAllTimersAsync();
    return work;
  }
  afterEach(() => vi.useRealTimers());

  it("stops waiting once the launched process is gone, and hands back the log's words", async () => {
    // A port collision kills the server within a second. Waiting out the whole timeout
    // would keep the failure from a person for half a minute for nothing.
    vi.useFakeTimers();
    const asked: string[] = [];
    const result = await settled(
      startRemoteServer(target, 7376, DEV, async (_t, command) => {
        asked.push(command);
        if (command.includes("server --host")) return said("4242\n");
        if (command.includes("server status")) return status({ running: false });
        if (command === isAliveCommand(4242)) return said("gone\n");
        return said("Error: listen EADDRINUSE: address already in use 127.0.0.1:7376\n");
      }),
    );
    expect(result).toMatchObject({ ok: false, detail: expect.stringContaining("EADDRINUSE") });
    expect(asked.filter((c) => c.includes("server status"))).toHaveLength(1);
  });

  it("a start that dies on a taken port says so plainly, and a crash's stack becomes its error line", async () => {
    vi.useFakeTimers();
    const crash = [
      "node:events:487",
      "      throw er; // Unhandled 'error' event",
      "Error: listen EADDRINUSE: address already in use 127.0.0.1:7371",
      "    at Server.setupListenHandle [as _listen2] (node:net:2009:16)",
      "Node.js v24.18.0",
    ].join("\n");
    const result = await settled(
      startRemoteServer(target, 7371, DEV, async (_t, command) => {
        if (command.includes("server --host")) return said("4242\n");
        if (command.includes("server status")) return status({ running: false });
        if (command === isAliveCommand(4242)) return said("gone\n");
        return said(`${crash}\n`);
      }),
    );
    expect(result).toMatchObject({ ok: false, portTaken: true });
    const { detail } = result as { detail: string };
    expect(detail).toMatch(/^Port 7371 on that machine is taken by another program/);
    expect(detail).toContain("Error: listen EADDRINUSE");
    expect(detail).not.toContain("setupListenHandle");
  });

  it("keeps waiting while the process is alive, and succeeds when a server answers", async () => {
    vi.useFakeTimers();
    let probes = 0;
    const result = await settled(
      startRemoteServer(target, 7371, DEV, async (_t, command) => {
        if (command.includes("server --host")) return said("4242\n");
        if (command.includes("server status")) {
          probes++;
          return probes < 2
            ? status({ running: false })
            : status({ running: true, port: 7371, pid: 4242 });
        }
        return said("alive\n");
      }),
    );
    expect(result).toEqual({ ok: true });
    expect(probes).toBe(2);
  });

  it("a liveness check that could not run is not a death", async () => {
    vi.useFakeTimers();
    let probes = 0;
    const result = await settled(
      startRemoteServer(target, 7371, DEV, async (_t, command) => {
        if (command.includes("server --host")) return said("4242\n");
        if (command.includes("server status")) {
          probes++;
          return probes < 2
            ? status({ running: false })
            : status({ running: true, port: 7371, pid: 4242 });
        }
        return { code: 255, stdout: "", stderr: "", timedOut: true };
      }),
    );
    expect(result).toEqual({ ok: true });
  });
});

describe("remote layout", () => {
  it("is the release installation unless PENGUIN_PROFILE says dev", () => {
    expect(profileFromEnv({})).toBe("release");
    expect(profileFromEnv({ PENGUIN_PROFILE: "release" })).toBe("release");
    expect(profileFromEnv({ PENGUIN_PROFILE: "dev" })).toBe("dev");
    expect(profileFromEnv({ PENGUIN_PROFILE: "anything-else" })).toBe("release");
  });

  it("keeps the two profiles apart on every axis: program, data root, port", () => {
    expect(RELEASE.programDir.posix).not.toBe(DEV.programDir.posix);
    expect(RELEASE.dataRoot.posix).not.toBe(DEV.dataRoot.posix);
    expect(RELEASE.programDir.win).not.toBe(DEV.programDir.win);
    expect(RELEASE.defaultPort).not.toBe(DEV.defaultPort);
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
