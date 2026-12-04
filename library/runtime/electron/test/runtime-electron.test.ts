import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  activeRuntimeEnvPath,
  parseActiveRuntimeEnv,
  readActiveRuntimePointer,
} from "@prismshadow/penguin-library-runtime-node/pointer";
import {
  parseGuiSupervisorTransferNotice,
  publishElectronActiveRuntime,
  resolveElectronEmbeddedRuntime,
} from "../src/provider.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-p12-rt-elec-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    await fsp.rm(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("PRFC-0012 library/runtime/electron", () => {
  it("resolves and publishes Electron embedded provider without materializing runtimes/", () => {
    const root = makeTmpDir();
    const resolved = resolveElectronEmbeddedRuntime({
      electronExecPath: "/opt/PenguinHarness/PenguinHarness",
      nodeVersion: "24.12.0",
    });
    expect(resolved.provider).toBe("embedded");

    publishElectronActiveRuntime(root, {
      electronExecPath: "/opt/PenguinHarness/PenguinHarness",
      nodeVersion: "24.12.0",
    });
    expect(fs.existsSync(path.join(root, "runtimes"))).toBe(false);

    const read = readActiveRuntimePointer(root);
    expect(read.kind).toBe("ok");
    if (read.kind === "ok") {
      expect(read.pointer.provider).toBe("embedded");
      expect(read.pointer.runtime).toBe("electron");
      expect(read.pointer.binaryPath).toBe("/opt/PenguinHarness/PenguinHarness");
    }
    const env = parseActiveRuntimeEnv(fs.readFileSync(activeRuntimeEnvPath(root), "utf8"));
    expect(env.PENGUIN_ACTIVE_RUNTIME_PROVIDER).toBe("embedded");
  });

  it("parses GUI supervision handoff_transferred notices safely", () => {
    expect(parseGuiSupervisorTransferNotice({ type: "other" })).toBeNull();
    const notice = parseGuiSupervisorTransferNotice({
      type: "handoff_transferred",
      fromPid: 100,
      toPid: 200,
      port: 60640,
      runtimeVersion: "24.12.1",
      hmrLayerVersion: "0.2.21",
    });
    expect(notice?.toPid).toBe(200);
    expect(notice?.hmrLayerVersion).toBe("0.2.21");
  });
});
