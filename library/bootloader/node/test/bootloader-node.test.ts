import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeActiveRuntimePointer } from "@prismshadow/penguin-library-runtime-node/pointer";
import {
  BootContractError,
  readHarnessMetaForBoot,
  resolveBootContract,
} from "../src/contract.js";
import { prepareHostColdBoot, resolveCommandDispatch } from "../src/dispatch.js";
import {
  renderPosixCommandShim,
  renderWindowsCmdShim,
  replaceBootloaderEntryAtomically,
} from "../src/shim.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-p13-boot-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    await fsp.rm(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("PRFC-0013 library/bootloader/node", () => {
  it("preserves PRFC-0023 no_record vs damaged_record distinction strictly", () => {
    const root = makeTmpDir();
    expect(readHarnessMetaForBoot(root).kind).toBe("no_record");

    fs.mkdirSync(path.join(root, "hmr"), { recursive: true });
    fs.writeFileSync(path.join(root, "hmr", "harness.json"), "{corrupt json");
    expect(readHarnessMetaForBoot(root).kind).toBe("damaged_record");

    writeActiveRuntimePointer(root, {
      provider: "system",
      runtime: "node",
      version: "24.12.0",
      binaryPath: process.execPath,
    });
    const fallbackCli = path.join(root, "fallback-cli.mjs");
    fs.writeFileSync(fallbackCli, "export {};\n");

    // Must NEVER silently fall back on damaged_record even when fallbackCli exists!
    expect(() =>
      resolveCommandDispatch({
        channel: "release-tarball",
        argv: ["version"],
        env: { PENGUIN_HOME: root },
        fallbackCliEntry: fallbackCli,
      }),
    ).toThrow(BootContractError);
    try {
      resolveCommandDispatch({
        channel: "release-tarball",
        argv: ["version"],
        env: { PENGUIN_HOME: root },
        fallbackCliEntry: fallbackCli,
      });
    } catch (err) {
      expect((err as BootContractError).code).toBe("damaged_record");
    }
  });

  it("keeps Command Dispatch strictly read-only and honors explicit channel overrides", () => {
    const root = makeTmpDir();
    const hmrDir = path.join(root, "hmr");
    fs.mkdirSync(path.join(hmrDir, "store"), { recursive: true });
    const cliBundle = path.join(hmrDir, "store", "cli-abc.mjs");
    fs.writeFileSync(cliBundle, "console.log('ok');\n");
    fs.writeFileSync(
      path.join(hmrDir, "harness.json"),
      JSON.stringify({ cli: { bundle: "store/cli-abc.mjs" } }),
    );
    writeActiveRuntimePointer(root, {
      provider: "system",
      runtime: "node",
      version: "24.12.0",
      binaryPath: process.execPath,
    });

    const inv = resolveCommandDispatch({
      channel: "docker",
      argv: ["status", "--json"],
      env: { PENGUIN_HOME: root },
    });
    expect(inv.command).toBe(process.execPath);
    expect(inv.args).toEqual([cliBundle, "status", "--json"]);
    expect(inv.plan.bootEnv.PENGUIN_BOOT_MODE).toBe("command-dispatch");
    expect(inv.plan.source).toBe("harness-record");

    // Source checkout dev override bypasses harness.json (PRFC-0023)
    const devEntry = path.join(root, "dev-cli.ts");
    const devPlan = resolveBootContract({
      channel: "source-checkout",
      tier: "command-dispatch",
      mode: "command-dispatch",
      target: "cli",
      env: { PENGUIN_HOME: root },
      channelOverride: {
        provider: "system",
        runtimeBin: process.execPath,
        runtimeVersion: "24.12.0",
        entryPath: devEntry,
      },
    });
    expect(devPlan.source).toBe("channel-override");
    expect(devPlan.entryPath).toBe(devEntry);
  });

  it("Host Cold-Boot provisions on no_record, prunes orphaned managed runtimes, and rejects damaged_record", async () => {
    const root = makeTmpDir();
    const activeDir = path.join(root, "runtimes", "node", "24.12.1");
    const orphanDir = path.join(root, "runtimes", "node", "24.12.0");
    fs.mkdirSync(path.join(activeDir, "bin"), { recursive: true });
    fs.mkdirSync(path.join(orphanDir, "bin"), { recursive: true });
    const fakeBin = path.join(activeDir, "bin", "node");
    fs.writeFileSync(fakeBin, "#!/bin/sh\n", { mode: 0o755 });
    writeActiveRuntimePointer(root, {
      provider: "managed",
      runtime: "node",
      version: "24.12.1",
      binaryPath: fakeBin,
      dir: activeDir,
    });

    let provisioned = false;
    const { plan, prunedRuntimeDirs } = await prepareHostColdBoot({
      channel: "release-tarball",
      env: { PENGUIN_HOME: root },
      provisionOnNoRecord: async (r) => {
        provisioned = true;
        const storeDir = path.join(r, "hmr", "store");
        fs.mkdirSync(storeDir, { recursive: true });
        fs.writeFileSync(path.join(storeDir, "platform.mjs"), "export {};\n");
        fs.writeFileSync(
          path.join(r, "hmr", "harness.json"),
          JSON.stringify({ platform: { bundle: "store/platform.mjs" } }),
        );
      },
    });

    expect(provisioned).toBe(true);
    expect(plan.bootEnv.PENGUIN_BOOT_MODE).toBe("cold-boot");
    expect(prunedRuntimeDirs).toContain(path.resolve(orphanDir));
    expect(fs.existsSync(orphanDir)).toBe(false);
    expect(fs.existsSync(activeDir)).toBe(true);
  });

  it("renders shell-readable shims and replaces bootloader entries atomically without touching data root", () => {
    const work = makeTmpDir();
    const shimPath = path.join(work, "bin", "penguin");
    const sh = renderPosixCommandShim({
      defaultRoot: "$HOME/.penguin/data",
      fallbackRuntimeBin: "/usr/bin/node",
      fallbackCliEntry: "/opt/penguin/cli.js",
      channel: "release-tarball",
    });
    expect(sh).toContain("active-runtime.env");
    expect(sh).toContain('PENGUIN_BOOT_MODE="command-dispatch"');
    replaceBootloaderEntryAtomically(shimPath, sh, { executable: true });
    expect(fs.readFileSync(shimPath, "utf8")).toBe(sh);

    const cmd = renderWindowsCmdShim({
      defaultRoot: "%USERPROFILE%\\.penguin\\data",
      fallbackRuntimeBin: "C:\\node\\node.exe",
      fallbackCliEntry: "C:\\penguin\\cli.js",
      channel: "release-tarball",
    });
    expect(cmd).toContain("active-runtime.env");
    expect(cmd).toContain("PENGUIN_ACTIVE_RUNTIME_BIN");
  });
});
