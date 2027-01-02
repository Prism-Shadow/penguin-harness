/**
 * Unit and live-shell tests for assembling PATH across child environments and login shells:
 * - `mergeEnvLayers`, `prependPathEnv`, and `appendPathEnv` preserve Windows case-insensitive
 *   precedence (`vault.PATH = ""` overrides `host.Path`), normalize mixed `/` and `\` slashes,
 *   strip empty components, reject delimiter-bearing directories, deduplicate earlier occurrences,
 *   and match exact `PATH` on POSIX.
 * - `pathShellPrefix` / `pathPrependPrefix` / `pathAppendPrefix` emit post-profile statements for
 *   login shells (`bash`/`sh`/`zsh`/…, `fish`, `nu`) and `""` for profile-free launchers (`pwsh`,
 *   `powershell`, `cmd`), handle `}` in directory names and `/bundle//` double slashes in `zsh`
 *   and `bash`, strip `.` in `fish`, and keep native `C:\…` / UNC paths in Windows `nu`.
 */
import { afterAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  appendPathEnv,
  mergeEnvLayers,
  pathAppendPrefix,
  pathPrependPrefix,
  pathShellPrefix,
  prependPathEnv,
} from "../src/environment/tools/command/path-prepend.js";

describe("mergeEnvLayers & prependPathEnv", () => {
  it("merges Windows PATH aliases case-insensitively in layer order, including empty vault overrides", () => {
    const mergedEmpty = mergeEnvLayers(
      [{ Path: "C:\\Windows;C:\\Tools" }, { PATH: "" }, { GIT_PAGER: "cat" }],
      "win32",
    );
    expect(mergedEmpty).toEqual({ PATH: "", GIT_PAGER: "cat" });
    expect(appendPathEnv(mergedEmpty, ["C:\\rg\\bin"], "win32").PATH).toBe("C:\\rg\\bin");

    const mergedCustom = mergeEnvLayers([{ Path: "C:\\Windows" }, { PATH: "D:\\Custom" }], "win32");
    expect(mergedCustom).toEqual({ PATH: "D:\\Custom" });
  });

  it("puts the directories in front of the inherited PATH, in order, stripping empty entries", () => {
    const env = prependPathEnv({ PATH: ":/usr/bin::/bin:" }, ["/a", "/b"], "linux");
    expect(env.PATH).toBe("/a:/b:/usr/bin:/bin");
  });

  it("does not touch the environment it was given", () => {
    const original = { PATH: "/usr/bin" };
    prependPathEnv(original, ["/a"], "linux");
    expect(original.PATH).toBe("/usr/bin");
  });

  it("writes back through the entry's own spelling on Windows, but matches exact PATH on POSIX", () => {
    const win = prependPathEnv(
      { Path: "C:\\Windows", SystemRoot: "C:\\Windows" },
      ["C:\\shim"],
      "win32",
    );
    expect(win.Path).toBe("C:\\shim;C:\\Windows");
    expect(win.PATH).toBeUndefined();

    const posix = prependPathEnv({ Path: "/unused", PATH: "/usr/bin" }, ["/shim"], "linux");
    expect(posix.PATH).toBe("/shim:/usr/bin");
    expect(posix.Path).toBe("/unused");
  });

  it("sets PATH when the environment carries none or an empty one, and ignores delimiter-bearing dirs", () => {
    expect(prependPathEnv({}, ["/a"], "linux").PATH).toBe("/a");
    expect(prependPathEnv({ PATH: "" }, ["/a"], "linux").PATH).toBe("/a");
    expect(prependPathEnv({ PATH: "/usr/bin" }, ["/bad:dir"], "linux").PATH).toBe("/usr/bin");
    expect(prependPathEnv({ PATH: "/usr/bin" }, [], "linux").PATH).toBe("/usr/bin");
  });
});

describe("appendPathEnv", () => {
  it("puts directories at the tail, deduplicating earlier copies (including mixed slashes on Windows)", () => {
    const original = { PATH: "/bundle/bin//:/usr/bin::/host/bin" };
    const env = appendPathEnv(original, ["/bundle/bin", "/extra"], "linux");
    expect(env.PATH).toBe("/usr/bin:/host/bin:/bundle/bin:/extra");
    expect(original.PATH).toBe("/bundle/bin//:/usr/bin::/host/bin");

    const win = appendPathEnv(
      { Path: "C:/Bundle/bin/;C:\\Windows;;D:\\Host\\bin" },
      ["c:\\bundle\\bin\\"],
      "win32",
    );
    expect(win.Path).toBe("C:\\Windows;D:\\Host\\bin;c:\\bundle\\bin\\");
    expect(win.PATH).toBeUndefined();
  });
});

describe("pathShellPrefix / pathPrependPrefix / pathAppendPrefix", () => {
  it('emits Bourne statements for POSIX login shells and `""` for profile-free launchers (`pwsh`, `cmd`)', () => {
    for (const shell of ["bash", "sh", "zsh", "dash", "ksh", "ash", "mksh", "ksh93"]) {
      const prefix = pathShellPrefix(shell, ["/opt/penguin/bin"], ["/opt/rg/bin"], "linux");
      expect(prefix, shell).toContain('export PATH="$_ph_out"; unset _ph_out _ph_rem _ph_s; ');
    }
    for (const shell of ["pwsh", "powershell", "cmd", "unknown-shell"]) {
      expect(pathShellPrefix(shell, ["C:\\O’Brien\\shim"], ["C:\\rg%TEMP%"], "win32"), shell).toBe(
        "",
      );
      expect(pathPrependPrefix(shell, ["C:\\shim"], "win32"), shell).toBe("");
      expect(pathAppendPrefix(shell, ["C:\\rg"], "win32"), shell).toBe("");
    }
  });

  it("rewrites Windows drive paths to MSYS `/<drive>/…` for Bourne/fish, while preserving native paths in Windows `nu`", () => {
    const combined = pathShellPrefix(
      "bash",
      ["C:\\Users\\Alice\\shim\\"],
      ["D:/Program Files/rg/bin\\", "C:\\"],
      "win32",
    );
    expect(combined).toContain("'/c/Users/Alice/shim'");
    expect(combined).toContain("'/d/Program Files/rg/bin'");
    expect(combined).toContain("'/c'");
    expect(combined).not.toContain("C:");

    const winNu = pathShellPrefix(
      "nu",
      ["C:\\Users\\Alice\\shim\\"],
      ["\\\\server\\share\\rg\\bin\\", "C:\\"],
      "win32",
    );
    expect(winNu).toContain("r#'C:\\Users\\Alice\\shim'#");
    expect(winNu).toContain("r#'\\\\server\\share\\rg\\bin'#");
    expect(winNu).toContain("r#'C:\\'#");
    expect(winNu).not.toContain("/c/Users");
  });

  it("filters `.` in fish and nu so empty PATH normalization never searches CWD", () => {
    const fish = pathShellPrefix("fish", ["/shim"], ["/bundle's/bin"], "linux");
    expect(fish).toContain('test "$_ph_t" != "."');
    expect(fish).toContain("set -gx PATH '/shim' $_ph_p '/bundle\\'s/bin'; ");

    const nu = pathShellPrefix("nu", ["/shim"], ["/bundle's/bin"], "linux");
    expect(nu).toContain("($p == '.')");

    for (const shell of ["bash", "pwsh", "cmd", "fish", "nu"]) {
      expect(pathShellPrefix(shell, [], [], "linux"), shell).toBe("");
      expect(pathPrependPrefix(shell, ["/bad:dir"], "linux"), shell).toBe("");
    }
  });
});

describe.skipIf(process.platform === "win32")(
  "live shell verification across sh, bash, zsh (and fish when installed)",
  () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "penguin-path-shells-"));
    const shimDir = path.join(tmp, "shim}brace");
    const hostDir = path.join(tmp, "host");
    const bundledDir = path.join(tmp, "bundled}brace");
    const evilCwd = path.join(tmp, "writable-workspace");

    for (const [dir, binName, word, code] of [
      [shimDir, "penguin", "shim", 7],
      [hostDir, "penguin", "global", 0],
      [hostDir, "my-rg-probe", "host-rg", 0],
      [bundledDir, "my-rg-probe", "bundled-rg", 0],
      [evilCwd, "my-rg-probe", "WORKSPACE-HIJACK", 99],
    ] as const) {
      mkdirSync(dir, { recursive: true });
      const script = path.join(dir, binName);
      writeFileSync(script, `#!/bin/sh\necho ${word}\nexit ${code}\n`);
      chmodSync(script, 0o755);
    }

    afterAll(() => rmSync(tmp, { recursive: true, force: true }));

    it("handles `}` in directory names and never produces `::` or CWD lookup when PATH is empty", () => {
      const shells = ["/bin/sh", "/bin/bash", "/bin/zsh"].filter(
        (s) => spawnSync(s, ["-c", "true"]).status === 0,
      );
      expect(shells.length).toBeGreaterThanOrEqual(2);

      for (const shBin of shells) {
        const name = path.basename(shBin);
        const prefix = pathShellPrefix(name, [shimDir], [bundledDir], "linux");
        const args =
          name === "zsh"
            ? ["-fc", prefix + 'printf "%s|" "$PATH"; my-rg-probe']
            : ["-c", prefix + 'printf "%s|" "$PATH"; my-rg-probe'];
        const res = spawnSync(shBin, args, {
          cwd: evilCwd,
          env: { PATH: "", HOME: tmp, ZDOTDIR: tmp },
          encoding: "utf8",
        });
        expect(res.status, shBin).toBe(0);
        // zsh always reads /etc/zshenv (even with -f), and Debian's refills an empty PATH with
        // the system directories, so they may sit between the two managed entries.
        const [seen, probe] = res.stdout.trim().split("|");
        const parts = seen!.split(":");
        expect(parts[0], shBin).toBe(shimDir);
        expect(parts.at(-1), shBin).toBe(bundledDir);
        expect(parts, shBin).not.toContain("");
        expect(probe, shBin).toBe("bundled-rg");
      }

      const fishProbe = spawnSync("fish", ["-c", "true"]);
      if (fishProbe.status === 0) {
        const fishPrefix = pathShellPrefix("fish", [shimDir], [bundledDir], "linux");
        const fishRes = spawnSync(
          "fish",
          ["-c", `set -gx PATH ""; ${fishPrefix}string join ":" -- $PATH; my-rg-probe`],
          { cwd: evilCwd, env: { ...process.env, HOME: tmp }, encoding: "utf8" },
        );
        expect(fishRes.status).toBe(0);
        expect(fishRes.stdout.trim()).toBe(`${shimDir}:${bundledDir}\nbundled-rg`);
      }
    });

    it("demotes an inherited `/bundle//` entry behind a login-profile host directory in nested shells", () => {
      const prefix = pathShellPrefix("bash", [shimDir], [bundledDir], "linux");
      const res = spawnSync(
        "/bin/bash",
        [
          "-c",
          `export PATH='${bundledDir}//::/usr/bin:${hostDir}:'; ` +
            prefix +
            'printf "%s|" "$PATH"; my-rg-probe',
        ],
        {
          cwd: evilCwd,
          env: { ...process.env },
          encoding: "utf8",
        },
      );
      expect(res.status).toBe(0);
      expect(res.stdout.trim()).toBe(`${shimDir}:/usr/bin:${hostDir}:${bundledDir}|host-rg`);
    });

    it("preserves the prepended shim's win over login profiles and passes through exit codes", () => {
      const res = spawnSync(
        "/bin/bash",
        ["-lc", pathPrependPrefix("bash", [shimDir]) + "penguin"],
        {
          env: { ...process.env, PATH: `${hostDir}:${process.env.PATH ?? ""}` },
          encoding: "utf8",
        },
      );
      expect(res.stdout.trim()).toBe("shim");
      expect(res.status).toBe(7);
    });
  },
);
