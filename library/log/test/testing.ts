import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { ConsoleLog, LogModule, sinkLog, type LogLevel } from "../src/index.js";

/** Callback accepted via `opts.logSink` to capture process log lines in tests. */
export type LogSink = (text: string, level: LogLevel) => void;

const SILENT_SINK: LogSink = () => {};

/**
 * Layer-1 test enricher for `library/log`.
 *
 * Contributes the real {@link LogModule} and replaces the {@link ConsoleLog}
 * system edge with {@link sinkLog} (using `opts.logSink` when provided, or a
 * silent sink otherwise).
 */
@Module()
export class LogTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/log",
    modules: [LogModule],
    edgeReplacements: (opts) => {
      const sink = typeof opts.logSink === "function" ? (opts.logSink as LogSink) : SILENT_SINK;
      return [[ConsoleLog, sinkLog(sink)]];
    },
  };
}
