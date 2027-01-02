/**
 * Minimal test-host enricher and clock edge helper for `@prismshadow/penguin-library-sys`.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { manualClock, type ManualClock, type TestEnricher } from "@prismshadow/penguin-testing";
import { Clock, SystemClock, SysModule } from "../src/index.js";

/** Deterministic {@link Clock} double backed by `manualClock`. */
export interface FixedClock extends Clock, ManualClock {}

/** Create a deterministic {@link Clock} implementation with explicit `advance`/`set` control. */
export function fixedClock(initial: Date | number = Date.UTC(2027, 0, 1, 0, 0, 0)): FixedClock {
  return manualClock(initial);
}

/** Optional edge overrides accepted by {@link SysTestModule}. */
export interface SysTestOpts {
  /** Replace `SystemClock` with a supplied `Clock` or a `fixedClock` initialized at this instant. */
  readonly clock?: Clock | Date | number;
  /** Replace `SystemClock` with `{ now: opts.now }`. */
  readonly now?: () => Date;
}

/** Layer-1 test enricher contributing `SysModule` and an optional deterministic `Clock` edge. */
@Module()
export class SysTestModule {
  @Bind("default") readonly default: TestEnricher<SysTestOpts> = {
    domain: "library/sys",
    modules: [SysModule],
    edgeReplacements: (opts) => {
      if (opts?.now !== undefined) return [[SystemClock, { now: opts.now }]];
      if (opts?.clock === undefined) return [];
      const impl: Clock =
        typeof opts.clock === "number" || opts.clock instanceof Date
          ? fixedClock(opts.clock)
          : opts.clock;
      return [[SystemClock, impl]];
    },
  };
}
