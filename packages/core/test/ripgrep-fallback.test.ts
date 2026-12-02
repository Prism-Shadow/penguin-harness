/**
 * Bundled `rg` (ripgrep) resolution, safe staging, HMR asset fallback, and `exec_command`
 * integration:
 *
 * - `resolveBundledRipgrepDir` resolves through `@vscode/ripgrep` under isolated pnpm, hops
 *   through `@prismshadow/penguin-core/kernel` when only `core` has `@vscode/ripgrep`, falls back
 *   to `argv1`, registered HMR unpacked assets, and standalone HMR `harness.json` + compressed
 *   `archives/ripgrep.tgz` stores, and returns `null` cleanly when absent or non-executable.
 * - `ensureSafeRipgrepDir` relocates Linux `/tmp/.mount_…` AppImage binaries and delimiter-bearing
 *   install directories into a validated absolute cache root outside `/tmp` (falling back to the
 *   home cache when a configured cache root is relative or under `/tmp`).
 * - `exec_command` invokes bare `rg` against a controlled `.bash_profile`, resolving bundled `rg`
 *   when absent on PATH, yielding to a profile-installed host `rg`, and running inside real
 *   `createSeatbeltProvider` `read-only` and `workspace-write` sandboxes on macOS.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import os, { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { toolCall } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import {
  bundledRipgrepDir,
  ensureSafeRipgrepDir,
  resolveBundledRipgrepDir,
  setRipgrepAssetsSource,
} from "../src/environment/tools/command/index.js";
import type { SpawnConfiner, ToolConfig } from "../src/interfaces/index.js";
import type { SandboxProvider } from "../src/plugin/index.js";

const POSIX = process.platform !== "win32";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function execConfig(): ToolConfig {
  return {
    customTools: [
      {
        name: "exec_command",
        description: "Run a shell command.",
        parameters: {
          type: "object",
          properties: { cmd: { type: "string" } },
          required: ["cmd"],
        },
        permission: "rw",
        maxOutputLength: 16_000,
      },
    ],
    mcpServers: [],
  };
}

async function runExec(env: Environment, cmd: string): Promise<string> {
  let last: AmspRecord | null = null;
  for await (const msg of env.executeTool({
    toolCall: toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd }),
      toolCallId: "call_rg",
    }),
  })) {
    if ((msg.payload as { type?: string }).type === "tool_call_output") last = msg;
  }
  return ((last?.payload ?? {}) as { output?: string }).output ?? "";
}

/** Builds a minimal gzipped POSIX ustar `.tgz` containing one file member. */
function makeSingleMemberTgz(memberPath: string, content: Buffer): Buffer {
  const header = Buffer.alloc(512);
  header.write(memberPath, 0, Math.min(100, Buffer.byteLength(memberPath)), "utf8");
  header.write("0000755\0", 100, 8, "ascii");
  header.write("0000000\0", 108, 8, "ascii");
  header.write("0000000\0", 116, 8, "ascii");
  header.write(`${content.length.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
  header.write("00000000000\0", 136, 12, "ascii");
  header.fill(0x20, 148, 156); // checksum spaces
  header[156] = 0x30; // '0' regular file
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i]!;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");

  const padLen = Math.ceil(content.length / 512) * 512 - content.length;
  const tarBytes = Buffer.concat([header, content, Buffer.alloc(padLen + 1024)]);
  return zlib.gzipSync(tarBytes);
}

describe("resolveBundledRipgrepDir & ensureSafeRipgrepDir", () => {
  let root: string;
  let safeCacheRoot: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-rg-resolve-")));
    // Always place the relocation cache outside `/tmp` (e.g. under the user's home cache dir) so
    // Linux hosts whose `tmpdir()` is `/tmp` pass `ensureSafeRipgrepDir`'s `/tmp` rejection.
    const homeBase = path.join(os.homedir(), ".cache");
    await mkdir(homeBase, { recursive: true });
    safeCacheRoot = await realpath(await mkdtemp(path.join(homeBase, "penguin-rg-test-cache-")));
  });

  afterEach(async () => {
    setRipgrepAssetsSource(null);
    await rm(root, { recursive: true, force: true });
    await rm(safeCacheRoot, { recursive: true, force: true });
  });

  it("resolves through `@vscode/ripgrep` under an isolated pnpm-style layout", async () => {
    const store = path.join(root, "store", "node_modules");
    const wrapperDir = path.join(store, "@vscode", "ripgrep");
    const targetName = `ripgrep-${process.platform}-${process.arch}`;
    const binName = process.platform === "win32" ? "rg.exe" : "rg";
    const targetDir = path.join(store, "@vscode", targetName);
    await mkdir(path.join(wrapperDir, "lib"), { recursive: true });
    await mkdir(path.join(targetDir, "bin"), { recursive: true });
    await writeFile(
      path.join(wrapperDir, "package.json"),
      JSON.stringify({
        name: "@vscode/ripgrep",
        version: "1.18.0",
        exports: { ".": { default: "./lib/index.js" } },
      }),
    );
    await writeFile(path.join(wrapperDir, "lib", "index.js"), "export const rgPath = '';\n");
    await writeFile(
      path.join(targetDir, "package.json"),
      JSON.stringify({ name: `@vscode/${targetName}`, version: "1.18.0" }),
    );
    const bin = path.join(targetDir, "bin", binName);
    await writeFile(bin, process.platform === "win32" ? "MZ" : "#!/bin/sh\n");
    if (POSIX) await chmod(bin, 0o755);

    const appDir = path.join(root, "app");
    await mkdir(path.join(appDir, "node_modules", "@vscode"), { recursive: true });
    await symlink(
      wrapperDir,
      path.join(appDir, "node_modules", "@vscode", "ripgrep"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await writeFile(path.join(appDir, "index.js"), "");

    const dir = resolveBundledRipgrepDir({
      cacheBaseDir: safeCacheRoot,
      sources: [() => createRequire(path.join(appDir, "index.js"))],
      isExecutable: () => true,
    });
    expect(dir).not.toBeNull();
    expect(existsSync(path.join(dir!, binName))).toBe(true);
  });

  it("hops through `@prismshadow/penguin-core/kernel` when an inlined CLI has no direct `@vscode/ripgrep`", async () => {
    const fakeCliDir = path.join(root, "inlined-cli");
    await mkdir(path.join(fakeCliDir, "node_modules", "@prismshadow"), { recursive: true });
    await symlink(
      path.join(REPO_ROOT, "packages", "core"),
      path.join(fakeCliDir, "node_modules", "@prismshadow", "penguin-core"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const entry = path.join(fakeCliDir, "dist", "penguin.js");
    await mkdir(path.dirname(entry), { recursive: true });
    await writeFile(entry, "");

    const resolved = resolveBundledRipgrepDir({
      cacheBaseDir: safeCacheRoot,
      sources: [() => createRequire(entry)],
    });
    expect(resolved).toBe(bundledRipgrepDir());
  });

  it("relocates delimiter-bearing paths (and Linux `/tmp/.mount_…` AppImage paths) into a validated non-/tmp cache", async () => {
    if (process.platform === "win32") {
      const semiDir = path.join(root, "with;semicolon", "bin");
      await mkdir(semiDir, { recursive: true });
      const semiRg = path.join(semiDir, "rg.exe");
      await writeFile(semiRg, "MZ");
      const safe = ensureSafeRipgrepDir(semiRg, "win32", safeCacheRoot);
      expect(safe).not.toBeNull();
      expect(safe!.includes(";")).toBe(false);
      expect(existsSync(path.join(safe!, "rg.exe"))).toBe(true);
      return;
    }

    const colonDir = path.join(root, "with:colon", "bin");
    await mkdir(colonDir, { recursive: true });
    const colonRg = path.join(colonDir, "rg");
    await writeFile(colonRg, "#!/bin/sh\necho colon-safe\n");
    await chmod(colonRg, 0o755);

    const safeFromColon = ensureSafeRipgrepDir(colonRg, "linux", safeCacheRoot);
    expect(safeFromColon).not.toBeNull();
    expect(safeFromColon!.includes(":")).toBe(false);
    expect(safeFromColon!.startsWith(safeCacheRoot)).toBe(true);
    expect(existsSync(path.join(safeFromColon!, "rg"))).toBe(true);

    // Relative or `/tmp` preferred cache roots are skipped in favor of the home cache fallback.
    const appImageMount = await mkdtemp("/tmp/.mount_PenguinTest");
    try {
      const mountRg = path.join(appImageMount, "bin", "rg");
      await mkdir(path.dirname(mountRg), { recursive: true });
      await writeFile(mountRg, "#!/bin/sh\necho appimage-rg\n");
      await chmod(mountRg, 0o755);

      const relocated = ensureSafeRipgrepDir(mountRg, "linux", "relative/bad/cache");
      expect(relocated).not.toBeNull();
      expect(path.isAbsolute(relocated!)).toBe(true);
      expect(relocated!.startsWith("/tmp/")).toBe(false);
      expect(existsSync(path.join(relocated!, "rg"))).toBe(true);
      await rm(relocated!, { recursive: true, force: true });
    } finally {
      await rm(appImageMount, { recursive: true, force: true });
    }
  });

  it("extracts `rg` from a standalone HMR store (`harness.json` + compressed `archives/ripgrep.tgz`)", async () => {
    const isolated = await mkdtemp(path.join(path.dirname(safeCacheRoot), "penguin-rg-hmr-"));
    try {
      const hmrDir = path.join(isolated, "data", "hmr");
      const cliBundle = path.join(hmrDir, "store", "cli", "deadbeef.mjs");
      const archivesDir = path.join(hmrDir, "store", "assets", "a1b2", "archives");
      await mkdir(path.dirname(cliBundle), { recursive: true });
      await mkdir(archivesDir, { recursive: true });
      await writeFile(cliBundle, "export {};\n");
      await writeFile(
        path.join(hmrDir, "harness.json"),
        JSON.stringify({
          cli: { bundle: "store/cli/deadbeef.mjs" },
          assets: { dir: "store/assets/a1b2" },
        }),
      );

      const member = "node_modules/@vscode/ripgrep-linux-s390x/bin/rg";
      const payload = Buffer.from("#!/bin/sh\necho hmr-store-rg\n");
      await writeFile(path.join(archivesDir, "ripgrep.tgz"), makeSingleMemberTgz(member, payload));

      const emptyEntry = path.join(isolated, "pre-feature", "entry.js");
      await mkdir(path.dirname(emptyEntry), { recursive: true });
      await writeFile(emptyEntry, "");

      const resolved = resolveBundledRipgrepDir({
        platform: "linux",
        arch: "s390x",
        selfUrl: pathToFileURL(cliBundle).href,
        argv1: emptyEntry,
        cacheBaseDir: safeCacheRoot,
        isExecutable: (p) => existsSync(p),
      });
      expect(resolved).not.toBeNull();
      expect(resolved!.startsWith(safeCacheRoot)).toBe(true);
      expect(existsSync(path.join(resolved!, "rg"))).toBe(true);
    } finally {
      await rm(isolated, { recursive: true, force: true });
    }
  });

  it("returns null rather than throwing when the binary is absent or not executable", () => {
    const empty = path.join(root, "empty.js");
    expect(
      resolveBundledRipgrepDir({
        platform: "linux",
        arch: "riscv64",
        sources: [() => createRequire(empty)],
      }),
    ).toBeNull();
    expect(
      resolveBundledRipgrepDir({
        sources: [() => createRequire(import.meta.url)],
        isExecutable: () => false,
      }),
    ).toBeNull();
  });
});

describe.skipIf(!POSIX)("exec_command integration with bare `rg`", () => {
  let ws: string;
  let shellOnlyBin: string;

  beforeEach(async () => {
    ws = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-rg-ws-")));
    await writeFile(path.join(ws, "needle.txt"), "alpha\nbeta- bundled-needle -gamma\n");

    shellOnlyBin = path.join(ws, ".shell-bin");
    await mkdir(shellOnlyBin, { recursive: true });
    for (const tool of ["bash", "sh"]) {
      for (const sysDir of ["/bin", "/usr/bin"]) {
        const candidate = path.join(sysDir, tool);
        if (spawnSync("test", ["-x", candidate]).status === 0) {
          await symlink(candidate, path.join(shellOnlyBin, tool));
          break;
        }
      }
    }
  });

  afterEach(async () => {
    await rm(ws, { recursive: true, force: true });
  });

  it("runs bare `rg` from the fallback when the login profile has no `rg`, and yields to a profile `rg`", async () => {
    for (const rc of [".bash_profile", ".profile", ".zprofile"]) {
      await writeFile(path.join(ws, rc), `export PATH='${shellOnlyBin}'\n`);
    }
    const shimDir = path.join(ws, ".shim-bin");
    await mkdir(shimDir, { recursive: true });

    const envWithoutHostRg = new Environment({
      workspaceDir: ws,
      toolConfig: execConfig(),
      pathPrepend: () => [shimDir],
      vault: { HOME: ws, ZDOTDIR: ws, PATH: shellOnlyBin },
    });
    try {
      const pathOut = await runExec(envWithoutHostRg, 'printf "%s" "$PATH"');
      expect(pathOut.trim()).toBe(`${shimDir}:${shellOnlyBin}:${bundledRipgrepDir()}`);

      const matchOut = await runExec(
        envWithoutHostRg,
        "rg --no-config -n bundled-needle needle.txt",
      );
      expect(matchOut).toContain("2:beta- bundled-needle -gamma");

      for (const rc of [".bash_profile", ".profile", ".zprofile"]) {
        await writeFile(path.join(ws, rc), 'export PATH=""\n');
      }
      const emptyProfilePath = await runExec(envWithoutHostRg, 'printf "%s" "$PATH"');
      expect(emptyProfilePath.trim()).toBe(`${shimDir}:${bundledRipgrepDir()}`);
      const emptyMatch = await runExec(
        envWithoutHostRg,
        "rg --no-config -n bundled-needle needle.txt",
      );
      expect(emptyMatch).toContain("2:beta- bundled-needle -gamma");
    } finally {
      envWithoutHostRg.dispose();
    }

    const hostBin = path.join(ws, ".host-bin");
    await mkdir(hostBin, { recursive: true });
    const hostRg = path.join(hostBin, "rg");
    await writeFile(hostRg, "#!/bin/sh\necho host-rg-wins\n");
    await chmod(hostRg, 0o755);
    for (const rc of [".bash_profile", ".profile", ".zprofile"]) {
      await writeFile(
        path.join(ws, rc),
        `export PATH='${bundledRipgrepDir()}':'${shellOnlyBin}':'${hostBin}'\n`,
      );
    }

    const envWithHostRg = new Environment({
      workspaceDir: ws,
      toolConfig: execConfig(),
      pathPrepend: () => [shimDir],
      vault: {
        HOME: ws,
        ZDOTDIR: ws,
        PATH: `${bundledRipgrepDir()}:${shellOnlyBin}`,
      },
    });
    try {
      const out = await runExec(envWithHostRg, "rg bundled-needle needle.txt");
      expect(out.trim()).toBe("host-rg-wins");
    } finally {
      envWithHostRg.dispose();
    }
  });

  it.skipIf(process.platform !== "darwin")(
    "executes bare bundled `rg` inside real `createSeatbeltProvider` `read-only` and `workspace-write` sandboxes",
    async (ctx) => {
      const seatbelt = "/usr/bin/sandbox-exec";
      const probe = spawnSync(
        seatbelt,
        ["-p", "(version 1) (allow default) (deny file-write*)", "--", "true"],
        { stdio: "ignore" },
      );
      if (probe.status !== 0) {
        ctx.skip();
        return;
      }

      for (const rc of [".bash_profile", ".profile", ".zprofile"]) {
        await writeFile(path.join(ws, rc), `export PATH='${shellOnlyBin}'\n`);
      }
      const seatbeltMod = (await import(
        pathToFileURL(path.join(REPO_ROOT, "plugins", "sandbox-seatbelt", "dist", "index.js")).href
      )) as { createSeatbeltProvider: (opts: { runner: string }) => SandboxProvider };
      const provider = seatbeltMod.createSeatbeltProvider({ runner: seatbelt });

      for (const mode of ["read-only", "workspace-write"] as const) {
        const confiner: SpawnConfiner = (argv, opts) => ({
          argv: provider.confine(argv, {
            mode,
            workspaceRoot: opts.workspaceDir,
            writableTemp: true,
          }).argv,
        });
        const confinedEnv = new Environment({
          workspaceDir: ws,
          toolConfig: execConfig(),
          vault: { HOME: ws, ZDOTDIR: ws, PATH: shellOnlyBin },
          confineSpawn: () => confiner,
        });
        try {
          const out = await runExec(confinedEnv, "rg --no-config -n bundled-needle needle.txt");
          expect(out, mode).toContain("2:beta- bundled-needle -gamma");
        } finally {
          confinedEnv.dispose();
        }
      }
    },
  );
});
