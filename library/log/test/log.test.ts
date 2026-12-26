/**
 * Process logging (`@prismshadow/penguin-library-log`).
 *
 * Scenarios:
 * - Given a default ConsoleLog, info/warn/error write aligned formatted lines to stdout/stderr
 *   and debug is suppressed until enabled.
 * - Given a ConsoleLog with debug enabled (explicitly or via PENGUIN_LOG), debug writes a
 *   formatted line to console.debug.
 * - Given a booted module tree using LogModule, consumers under a plugin subtree emit lines
 *   attributed to the plugin name and non-plugin consumers emit lines attributed to their own
 *   name, with no manual scope calls.
 * - Given a filter silencing a plugin or enclosing module group, matching consumers emit nothing
 *   while siblings continue emitting, and a more specific component rule overrides its ancestor.
 * - Given a filter containing unrecognized tokens alongside valid overrides, invalid entries are
 *   ignored and valid rules still apply.
 * - Given sinkLog, all four severity methods forward text and level to the supplied sink.
 */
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

const RUNNER_IFACE: IfaceDecl = {
  name: "Runner",
  methods: { run: { params: [], returns: { void: true } } },
  slots: {},
};

const resources: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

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

const baseIfaces: Record<string, IfaceDecl> = {
  "penguin#Log": LOG_IFACE,
  "penguin#ConsoleLog": { ...LOG_IFACE, name: "ConsoleLog" },
  "test#Runner": RUNNER_IFACE,
};

function consumerNode(name: string, run: (log: Log) => void): ModuleDef {
  return defineModule(
    parseManifest({
      name,
      requires: { log: { iface: "penguin#Log" } },
      provides: { runner: "test#Runner" },
    }),
    {
      create(ctx) {
        const log = ctx.use.log as Log;
        return { api: { runner: { run: () => run(log) } } };
      },
    },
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

describe("ConsoleLog", () => {
  it("routes info, warn, and error to formatted console streams while suppressing debug by default", () => {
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
    } finally {
      if (prev === undefined) delete process.env.PENGUIN_LOG;
      else process.env.PENGUIN_LOG = prev;
      spies.restore();
    }
  });

  it("emits debug lines when enabled explicitly or through PENGUIN_LOG", () => {
    const spies = spyConsole();
    const prev = process.env.PENGUIN_LOG;
    try {
      new ConsoleLog({ filter: "debug" }).debug("explicit");
      expect(spies.debug).toHaveBeenCalledWith("DEBUG explicit");

      spies.debug.mockClear();
      process.env.PENGUIN_LOG = "debug";
      new ConsoleLog().debug("from env");
      expect(spies.debug).toHaveBeenCalledWith("DEBUG from env");
    } finally {
      if (prev === undefined) delete process.env.PENGUIN_LOG;
      else process.env.PENGUIN_LOG = prev;
      spies.restore();
    }
  });

  it("binds plugin and component targets automatically during boot without manual scopes", async () => {
    const backupPluginRoot: ModuleDef = {
      ...defineModule(parseManifest({ name: "BackupPluginRoot", children: ["BackupWorker"] }), {
        create: () => ({ api: {} }),
        children: [
          consumerNode("BackupWorker", (log) => {
            log.info("packed archive");
            log.warn("skipped symlink");
          }),
        ],
      }),
      plugin: "backup",
    };

    const workbenchesGroup = defineModule(
      parseManifest({ name: "WorkbenchesGroup", children: ["WorkbenchWorker"] }),
      {
        create: () => ({ api: {} }),
        children: [
          consumerNode("WorkbenchWorker", (log) => {
            log.error("reload failed");
          }),
        ],
      },
    );

    const consoleLog = new ConsoleLog({ filter: "info" });
    const rootDef = defineModule(
      parseManifest({
        name: "PlatformRoot",
        children: ["LogModule", "WorkbenchesGroup", "*"],
      }),
      {
        create: () => ({ api: {} }),
        children: [
          moduleDefOf(LogModule, {
            manifests: logManifests,
            instances: new Map([[ConsoleLog, consoleLog]]),
          }),
          workbenchesGroup,
          backupPluginRoot,
        ],
      },
    );

    const spies = spyConsole();
    let tree: Awaited<ReturnType<typeof bootModules>> | undefined;
    try {
      tree = await bootModules(rootDef, { ifaces: baseIfaces, resources });
      tree.api<{ run(): void }>("BackupWorker", "runner").run();
      tree.api<{ run(): void }>("WorkbenchWorker", "runner").run();

      expect(spies.log).toHaveBeenCalledWith("INFO  [backup] packed archive");
      expect(spies.warn).toHaveBeenCalledWith("WARN  [backup] skipped symlink");
      expect(spies.error).toHaveBeenCalledWith("ERROR [WorkbenchWorker] reload failed");
    } finally {
      tree?.dispose();
      spies.restore();
    }
  });

  it("silences a plugin or ancestor group while letting a specific component rule override", async () => {
    const backupPluginRoot: ModuleDef = {
      ...defineModule(parseManifest({ name: "BackupPluginRoot", children: ["BackupWorker"] }), {
        create: () => ({ api: {} }),
        children: [
          consumerNode("BackupWorker", (log) => {
            log.error("must stay silent");
          }),
        ],
      }),
      plugin: "backup",
    };

    const workbenchesGroup = defineModule(
      parseManifest({
        name: "WorkbenchesGroup",
        children: ["WorkbenchWorker", "WorkbenchSibling"],
      }),
      {
        create: () => ({ api: {} }),
        children: [
          consumerNode("WorkbenchWorker", (log) => {
            log.debug("trace enabled for one component");
          }),
          consumerNode("WorkbenchSibling", (log) => {
            log.error("silenced by parent module");
          }),
        ],
      },
    );

    const consoleLog = new ConsoleLog({
      filter:
        "bogus, =warn, backup=nope, info, backup=off, WorkbenchesGroup=off, WorkbenchWorker=debug",
    });
    const rootDef = defineModule(
      parseManifest({
        name: "PlatformRoot",
        children: ["LogModule", "WorkbenchesGroup", "*"],
      }),
      {
        create: () => ({ api: {} }),
        children: [
          moduleDefOf(LogModule, {
            manifests: logManifests,
            instances: new Map([[ConsoleLog, consoleLog]]),
          }),
          workbenchesGroup,
          backupPluginRoot,
        ],
      },
    );

    const spies = spyConsole();
    let tree: Awaited<ReturnType<typeof bootModules>> | undefined;
    try {
      tree = await bootModules(rootDef, { ifaces: baseIfaces, resources });
      tree.api<{ run(): void }>("BackupWorker", "runner").run();
      tree.api<{ run(): void }>("WorkbenchSibling", "runner").run();
      tree.api<{ run(): void }>("WorkbenchWorker", "runner").run();

      expect(spies.error).not.toHaveBeenCalled();
      expect(spies.debug).toHaveBeenCalledWith(
        "DEBUG [WorkbenchWorker] trace enabled for one component",
      );
    } finally {
      tree?.dispose();
      spies.restore();
    }
  });

  it("keeps every distinct error from the same consumer visible after a burst", () => {
    const spies = spyConsole();
    try {
      const bound = new ConsoleLog({ filter: "info" }).resolveFor("Log", {
        name: "HttpModule",
        path: ["PlatformModule", "HttpModule"],
      })!;
      for (let i = 1; i <= 50; i++) bound.error(`distinct failure #${i}`);

      expect(spies.error).toHaveBeenCalledTimes(50);
      expect(spies.error).toHaveBeenNthCalledWith(33, "ERROR [HttpModule] distinct failure #33");
      expect(spies.error).toHaveBeenNthCalledWith(50, "ERROR [HttpModule] distinct failure #50");
    } finally {
      spies.restore();
    }
  });

  it("leaves concrete ConsoleLog injection unmodified", () => {
    const logger = new ConsoleLog({ filter: "info" });
    expect(logger.resolveFor("ConsoleLog", { name: "Host", path: ["Host"] })).toBeUndefined();
  });
});

describe("sinkLog", () => {
  it("forwards all four severities with their level tag to the sink callback", () => {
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
