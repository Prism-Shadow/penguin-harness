import { Component, Interface } from "@prismshadow/penguin-core/kernel";
import type { UseConsumer } from "@prismshadow/penguin-core/kernel";

/** Severity level emitted through {@link Log}. */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** Minimum enabled level for a target, or `"off"` to silence it completely. */
export type LogFilterLevel = LogLevel | "off";

/** Parsed filter specification controlling default and per-target minimum log levels. */
export interface LogFilter {
  readonly defaultLevel: LogFilterLevel;
  readonly targets: ReadonlyMap<string, LogFilterLevel>;
}

/** Optional configuration for {@link ConsoleLog}; omitted in standard zero-arg DI construction. */
export interface ConsoleLogOptions {
  /** Comma-separated filter spec such as `"info,WorkbenchesModule=off,backup=debug"`. Defaults to `PENGUIN_LOG` or `"info"`. */
  readonly filter?: string;
}

const LEVEL_RANK: Record<LogFilterLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  off: 4,
};

const LEVEL_TAG: Record<LogLevel, string> = {
  debug: "DEBUG",
  info: "INFO ",
  warn: "WARN ",
  error: "ERROR",
};

const NOOP_LOG: Log = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

function isFilterLevel(value: string): value is LogFilterLevel {
  return (
    value === "debug" ||
    value === "info" ||
    value === "warn" ||
    value === "error" ||
    value === "off"
  );
}

function readEnvFilter(): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.PENGUIN_LOG;
}

/**
 * Parses a compact filter expression (`"info,WorkbenchesModule=off,backup=debug"`).
 * Unrecognized tokens are ignored so a malformed environment override never prevents boot.
 */
export function parseLogFilter(spec?: string): LogFilter {
  let defaultLevel: LogFilterLevel = "info";
  const targets = new Map<string, LogFilterLevel>();
  if (!spec) return { defaultLevel, targets };
  for (const raw of spec.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    const eq = token.indexOf("=");
    if (eq === -1) {
      const lower = token.toLowerCase();
      if (isFilterLevel(lower)) defaultLevel = lower;
      continue;
    }
    const target = token.slice(0, eq).trim();
    const level = token
      .slice(eq + 1)
      .trim()
      .toLowerCase();
    if (target && isFilterLevel(level)) {
      targets.set(target, level);
    }
  }
  return { defaultLevel, targets };
}

function thresholdFor(filter: LogFilter, consumer?: UseConsumer): LogFilterLevel {
  if (consumer !== undefined) {
    const byName = filter.targets.get(consumer.name);
    if (byName !== undefined) return byName;
    if (consumer.plugin !== undefined) {
      const byPlugin = filter.targets.get(consumer.plugin);
      if (byPlugin !== undefined) return byPlugin;
    }
    for (let i = consumer.path.length - 2; i >= 0; i--) {
      const ancestor = consumer.path[i];
      if (ancestor === undefined) continue;
      const byAncestor = filter.targets.get(ancestor);
      if (byAncestor !== undefined) return byAncestor;
    }
  }
  return filter.defaultLevel;
}

/** Formats one process log line with its aligned level tag and optional auto-bound target. */
export function formatLogLine(level: LogLevel, text: string, target?: string): string {
  const tag = LEVEL_TAG[level];
  return target ? `${tag} [${target}] ${text}` : `${tag} ${text}`;
}

function writeConsole(level: LogLevel, line: string): void {
  switch (level) {
    case "debug":
      console.debug(line);
      return;
    case "info":
      console.log(line);
      return;
    case "warn":
      console.warn(line);
      return;
    case "error":
      console.error(line);
      return;
  }
}

function createBoundLog(threshold: LogFilterLevel, target?: string): Log {
  if (threshold === "off") return NOOP_LOG;
  const minRank = LEVEL_RANK[threshold];
  const emit = (level: LogLevel, text: string): void => {
    if (LEVEL_RANK[level] < minRank) return;
    writeConsole(level, formatLogLine(level, text, target));
  };
  return {
    debug: (text) => emit("debug", text),
    info: (text) => emit("info", text),
    warn: (text) => emit("warn", text),
    error: (text) => emit("error", text),
  };
}

/** Wraps a single callback as a {@link Log} double for tests and ad-hoc capture sinks. */
export function sinkLog(sink: (text: string, level: LogLevel) => void): Log {
  return {
    debug: (text) => sink(text, "debug"),
    info: (text) => sink(text, "info"),
    warn: (text) => sink(text, "warn"),
    error: (text) => sink(text, "error"),
  };
}

/** The process log; a test replaces {@link ConsoleLog} with a sink. */
@Interface()
export abstract class Log {
  abstract debug(text: string): void;
  abstract info(text: string): void;
  abstract warn(text: string): void;
  abstract error(text: string): void;
}

/**
 * Default process log emitting formatted lines to the console and automatically binding each
 * `@Use()` consumer to its plugin name (or component name) during kernel boot.
 */
@Component()
export class ConsoleLog implements Log {
  private readonly filter: LogFilter;
  private readonly root: Log;

  constructor(opts?: ConsoleLogOptions) {
    this.filter = parseLogFilter(opts?.filter ?? readEnvFilter());
    this.root = createBoundLog(this.filter.defaultLevel);
  }

  debug(text: string): void {
    this.root.debug(text);
  }

  info(text: string): void {
    this.root.info(text);
  }

  warn(text: string): void {
    this.root.warn(text);
  }

  error(text: string): void {
    this.root.error(text);
  }

  /** Kernel boot hook: returns a formatted, filtered view bound to the consuming plugin or component. */
  resolveFor(alias: string, consumer: UseConsumer): Log | undefined {
    if (alias !== "Log" && alias !== "ConsoleLog") return undefined;
    const target = consumer.plugin ?? consumer.name;
    return createBoundLog(thresholdFor(this.filter, consumer), target);
  }
}
