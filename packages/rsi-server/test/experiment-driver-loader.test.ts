/**
 * Trusted experiment-driver module loading:
 * - Given a module exporting `createExperimentDrivers`, serve starts with those drivers and
 *   `/console/v1/session` reports every stage as available.
 * - Given a missing module or one without a factory, serve fails before listening.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveConfig } from "../src/config.js";
import {
  loadExperimentDrivers,
  type ExperimentDriverContext,
} from "../src/experiments/drivers/loader.js";
import { startRsiServer } from "../src/server.js";
import { admin } from "./helpers.js";

describe("experiment driver module loading", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  it("starts with drivers from a trusted module and reports every stage", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-drivers-"));
    dirs.push(dir);
    const modulePath = path.join(dir, "drivers.mjs");
    await writeFile(
      modulePath,
      `export function createExperimentDrivers() {
  return {
    async evaluateSide() { throw new Error("not used"); },
    async diagnoseDefects() { throw new Error("not used"); },
    async proposeCandidate() { throw new Error("not used"); },
  };
}
`,
      "utf8",
    );
    const started = await startRsiServer({
      host: "127.0.0.1",
      port: 0,
      dataDir: path.join(dir, "data"),
      adminToken: "driver-admin",
      experimentDriversModule: modulePath,
    });
    try {
      const minted = await admin(
        started.app,
        "/admin/v1/console-tokens",
        {
          method: "POST",
          body: JSON.stringify({ project_id: "p1", name: "driver-wb" }),
        },
        "driver-admin",
      );
      const secret = ((await minted.json()) as { secret: string }).secret;
      const session = await started.app.request("/console/v1/session", {
        headers: { authorization: `Bearer ${secret}` },
      });
      expect(session.status).toBe(200);
      expect(await session.json()).toMatchObject({
        features: {
          experiment_stages: {
            diagnose_eval: true,
            diagnose: true,
            propose: true,
            holdout_eval: true,
            auto: true,
          },
        },
      });
    } finally {
      await started.close();
    }
  });

  it("fails before listening when the module is missing or has no factory", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-drivers-"));
    dirs.push(dir);
    await expect(
      startRsiServer({
        host: "127.0.0.1",
        port: 0,
        dataDir: path.join(dir, "missing-data"),
        adminToken: "driver-admin",
        experimentDriversModule: path.join(dir, "missing.mjs"),
      }),
    ).rejects.toThrow(/Cannot load experiment drivers module/);

    const invalid = path.join(dir, "invalid.mjs");
    await writeFile(invalid, "export default 42;\n", "utf8");
    await expect(
      startRsiServer({
        host: "127.0.0.1",
        port: 0,
        dataDir: path.join(dir, "invalid-data"),
        adminToken: "driver-admin",
        experimentDriversModule: invalid,
      }),
    ).rejects.toThrow(/must export createExperimentDrivers/);
  });

  it("supports a default factory and rejects invalid driver objects", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-drivers-"));
    dirs.push(dir);
    const write = async (name: string, source: string) => {
      const file = path.join(dir, name);
      await writeFile(file, source, "utf8");
      return file;
    };
    const ctx = {} as ExperimentDriverContext;

    await expect(
      loadExperimentDrivers(
        await write("ok.mjs", "export default () => ({ evaluateSide: async () => ({}) });"),
        ctx,
      ),
    ).resolves.toMatchObject({ evaluateSide: expect.any(Function) });
    await expect(
      loadExperimentDrivers(await write("null.mjs", "export default () => null;"), ctx),
    ).rejects.toThrow(/returned no driver object/);
    await expect(
      loadExperimentDrivers(await write("number.mjs", "export default () => 42;"), ctx),
    ).rejects.toThrow(/returned no driver object/);
    await expect(
      loadExperimentDrivers(await write("empty.mjs", "export default () => ({});"), ctx),
    ).rejects.toThrow(/returned no drivers/);
    await expect(
      loadExperimentDrivers(
        await write("bad.mjs", "export default () => ({ evaluateSide: 42 });"),
        ctx,
      ),
    ).rejects.toThrow(/not a function/);
    await expect(
      loadExperimentDrivers(
        await write("unknown.mjs", "export default () => ({ bogus: async () => ({}) });"),
        ctx,
      ),
    ).rejects.toThrow(/Unknown experiment driver/);
  });

  it("reads the module from env and prefers programmatic drivers", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-drivers-"));
    dirs.push(dir);
    const previous = process.env.RSI_EXPERIMENT_DRIVERS_MODULE;
    process.env.RSI_EXPERIMENT_DRIVERS_MODULE = "env-drivers.mjs";
    try {
      expect(resolveConfig({}).experimentDriversModule).toBe(path.resolve("env-drivers.mjs"));
    } finally {
      if (previous === undefined) delete process.env.RSI_EXPERIMENT_DRIVERS_MODULE;
      else process.env.RSI_EXPERIMENT_DRIVERS_MODULE = previous;
    }

    const started = await startRsiServer({
      host: "127.0.0.1",
      port: 0,
      dataDir: path.join(dir, "data"),
      adminToken: "driver-admin",
      experimentDrivers: {
        async evaluateSide() {
          throw new Error("not used");
        },
      },
      experimentDriversModule: path.join(dir, "missing.mjs"),
    });
    try {
      const minted = await admin(
        started.app,
        "/admin/v1/console-tokens",
        {
          method: "POST",
          body: JSON.stringify({ project_id: "p1", name: "driver-wb" }),
        },
        "driver-admin",
      );
      const secret = ((await minted.json()) as { secret: string }).secret;
      const session = await started.app.request("/console/v1/session", {
        headers: { authorization: `Bearer ${secret}` },
      });
      expect(await session.json()).toMatchObject({
        features: {
          experiment_stages: {
            diagnose_eval: true,
            diagnose: false,
            propose: false,
            holdout_eval: true,
            auto: false,
          },
        },
      });
    } finally {
      await started.close();
    }
  });
});
