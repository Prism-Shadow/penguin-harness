import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { ConsoleLog, LogModule, sinkLog, type LogLevel } from "../src/index.js";

/** Callback accepted via `opts.log` to capture process log lines in tests. */
export type LogSink = (text: string, level: LogLevel) => void;

export interface LogTestOptions {
  /** Replace `ConsoleLog` with a sink; when omitted, production `ConsoleLog` stays intact. */
  readonly log?: LogSink;
}

/**
 * Layer-1 test enricher for `library/log`.
 *
 * Contributes the real {@link LogModule} and replaces {@link ConsoleLog} only when `opts.log`
 * is provided (matching `origin/main` behavior).
 */
@Module()
export class LogTestModule {
  @Bind("default") readonly default: TestEnricher<LogTestOptions> = {
    domain: "library/log",
    modules: [LogModule],
    edgeReplacements: (opts) => (opts.log !== undefined ? [[ConsoleLog, sinkLog(opts.log)]] : []),
  };
}
