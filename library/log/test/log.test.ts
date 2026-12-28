import { describe, expect, it, vi } from "vitest";
import {
  bootModules,
  defineModule,
  moduleDefOf,
  parseManifest,
  type IfaceDecl,
  type ManifestTable,
  type ModuleDef,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import { ConsoleLog, Log, sinkLog, type LogLevel } from "../src/log.js";
import { LogModule } from "../src/plugin.js";

const LOG_IFACE: IfaceDecl = {
  name: "Log",
  methods: {
    debug: { params: [{ data: "string" }], returns: { void: true } },
    info: { params: [{ data: "string" }], returns: { void: true } },
    warn: { params: [{ data: "string" }], returns: { void: true } },
    error: { params: [{ data: "string" }], returns: { void: true } },
  },
  slots: {},
};

const resources: Resources = { register: () => () => {}, claim: () => undefined };
const logManifests: ManifestTable = {
  ConsoleLog: parseManifest({
    name: "ConsoleLog",
    provides: { ConsoleLog: "penguin#ConsoleLog", Log: "penguin#Log" },
  }),
  LogModule: parseManifest({
    name: "LogModule",
    provides: { Log: "penguin#Log" },
    children: ["ConsoleLog"],
    exports: ["Log"],
  }),
};
const ifaces: Record<string, IfaceDecl> = {
  "penguin#Log": LOG_IFACE,
  "penguin#ConsoleLog": { ...LOG_IFACE, name: "ConsoleLog" },
  "test#Runner": {
    name: "Runner",
    methods: { run: { params: [], returns: { void: true } } },
    slots: {},
  },
};

function consumer(name: string, run: (log: Log) => void): ModuleDef {
  return defineModule(
    parseManifest({
      name,
      requires: { log: { iface: "penguin#Log" } },
      provides: { runner: "test#Runner" },
    }),
    { create: (ctx) => ({ api: { runner: { run: () => run(ctx.use.log as Log) } } }) },
  );
}

function spyConsole() {
  const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  return {
    debug,
    log,
    warn,
    error,
    restore() {
      debug.mockRestore();
      log.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    },
  };
}

function sampleTree(filter: string, runs: Record<string, (log: Log) => void>): ModuleDef {
  const pluginRoot: ModuleDef = {
    ...defineModule(parseManifest({ name: "BackupPluginRoot", children: ["BackupWorker"] }), {
      create: () => ({ api: {} }),
      children: [consumer("BackupWorker", runs.BackupWorker ?? (() => {}))],
    }),
    plugin: "backup",
  };
  const group = defineModule(
    parseManifest({ name: "WorkbenchesGroup", children: ["WorkbenchWorker", "WorkbenchSibling"] }),
    {
      create: () => ({ api: {} }),
      children: [
        consumer("WorkbenchWorker", runs.WorkbenchWorker ?? (() => {})),
        consumer("WorkbenchSibling", runs.WorkbenchSibling ?? (() => {})),
      ],
    },
  );
  return defineModule(
    parseManifest({ name: "PlatformRoot", children: ["LogModule", "WorkbenchesGroup", "*"] }),
    {
      create: () => ({ api: {} }),
      children: [
        moduleDefOf(LogModule, {
          manifests: logManifests,
          instances: new Map([[ConsoleLog, new ConsoleLog({ filter })]]),
        }),
        group,
        pluginRoot,
      ],
    },
  );
}

describe("ConsoleLog", () => {
  it("formats default console streams, suppresses debug, and honors PENGUIN_LOG", () => {
    const prev = process.env.PENGUIN_LOG;
    delete process.env.PENGUIN_LOG;
    const spies = spyConsole();
    try {
      const logger = new ConsoleLog();
      logger.debug("hidden");
      logger.info("ready");
      logger.warn("degraded");
      logger.error("failed");
      expect(spies.debug).not.toHaveBeenCalled();
      expect(spies.log).toHaveBeenCalledWith("INFO  ready");
      expect(spies.warn).toHaveBeenCalledWith("WARN  degraded");
      expect(spies.error).toHaveBeenCalledWith("ERROR failed");

      process.env.PENGUIN_LOG = "debug";
      new ConsoleLog().debug("from env");
      expect(spies.debug).toHaveBeenCalledWith("DEBUG from env");
      expect(logger.resolveFor("ConsoleLog", { name: "Host", path: ["Host"] })).toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.PENGUIN_LOG;
      else process.env.PENGUIN_LOG = prev;
      spies.restore();
    }
  });

  it("auto-binds plugin/component targets and applies per-target filter precedence", async () => {
    const spies = spyConsole();
    let t1: Awaited<ReturnType<typeof bootModules>> | undefined;
    let t2: Awaited<ReturnType<typeof bootModules>> | undefined;
    try {
      t1 = await bootModules(
        sampleTree("info", {
          BackupWorker: (log) => {
            log.info("packed");
            log.warn("symlink");
          },
          WorkbenchWorker: (log) => log.error("reload failed"),
        }),
        { ifaces, resources },
      );
      t1.api<{ run(): void }>("BackupWorker", "runner").run();
      t1.api<{ run(): void }>("WorkbenchWorker", "runner").run();
      expect(spies.log).toHaveBeenCalledWith("INFO  [backup] packed");
      expect(spies.warn).toHaveBeenCalledWith("WARN  [backup] symlink");
      expect(spies.error).toHaveBeenCalledWith("ERROR [WorkbenchWorker] reload failed");

      spies.error.mockClear();
      t2 = await bootModules(
        sampleTree(
          "bogus, =warn, backup=nope, info, backup=off, WorkbenchesGroup=off, WorkbenchWorker=debug",
          {
            BackupWorker: (log) => log.error("silenced"),
            WorkbenchSibling: (log) => log.error("silenced by group"),
            WorkbenchWorker: (log) => log.debug("override active"),
          },
        ),
        { ifaces, resources },
      );
      t2.api<{ run(): void }>("BackupWorker", "runner").run();
      t2.api<{ run(): void }>("WorkbenchSibling", "runner").run();
      t2.api<{ run(): void }>("WorkbenchWorker", "runner").run();
      expect(spies.error).not.toHaveBeenCalled();
      expect(spies.debug).toHaveBeenCalledWith("DEBUG [WorkbenchWorker] override active");
    } finally {
      t1?.dispose();
      t2?.dispose();
      spies.restore();
    }
  });
});

describe("sinkLog", () => {
  it("forwards all four severities with their level tag", () => {
    const captured: Array<[LogLevel, string]> = [];
    const log = sinkLog((text, level) => captured.push([level, text]));
    log.debug("d");
    log.info("i");
    log.warn("w");
    log.error("e");
    expect(captured).toEqual([
      ["debug", "d"],
      ["info", "i"],
      ["warn", "w"],
      ["error", "e"],
    ]);
  });
});
