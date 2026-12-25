/**
 * The telemetry mechanism (PRFC-0008), its value shapes and the two helpers a measured
 * module calls: the mechanism itself (`Telemetry`), the optional-telemetry wrappers
 * (`spanIn`, `timeIn`) and the memory estimate (`estimateBytes`). The switch is off by
 * default; while off, `on()` is the one check a probe pays and nothing is allocated.
 */

/**
 * Telemetry's value shapes (PRFC-0008), shared by the mechanism and its probes.
 */

/** The keys of the scope a sample belongs to: what the sample is ABOUT, never content. */
export interface TelemetryKeys {
  request?: string;
  session?: string;
  generation?: number;
  /** The machine a connection probe measured, by its address (`ssh:<alias>`). */
  machine?: string;
}

/** A sample as a probe hands it over; the buffer stamps `ts`. */
export interface TelemetrySampleInput {
  /** The probe, named by its layer: `http.request`, `boot.module`, `session.messages`, … */
  probe: string;
  durMs?: number;
  bytes?: number;
  status?: string;
  keys?: TelemetryKeys;
  /**
   * The probe's own attributes: a fixed set per probe, each named for what it is (`messages`,
   * `route`) and documented in the probe reference — never content (no paths, no text).
   */
  attrs?: Record<string, string | number | boolean>;
}

/** One recorded fact about the platform's shape: sizes, durations, counts — never content. */
export interface TelemetrySample {
  /** Recording time, epoch ms. */
  ts: number;
  probe: string;
  durMs?: number;
  bytes?: number;
  status?: string;
  keys: TelemetryKeys;
  attrs?: Record<string, string | number | boolean>;
}

/** Which samples a read wants; every field narrows. */
export interface TelemetryQuery {
  probe?: string;
  session?: string;
  /** Only the newest `limit` of the matches. */
  limit?: number;
}

/**
 * The telemetry mechanism (PRFC-0008): what a node may require, declared apart from what
 * implements it (telemetry/service.ts).
 */
import { Interface } from "@prismshadow/penguin-core/kernel";

/**
 * Telemetry: the switch, the in-memory sample buffer and the scope that carries a request's
 * keys to the samples it causes. Off by default; while off, `on()` is the one check a probe
 * pays and nothing is allocated.
 */
export abstract class Telemetry extends Interface<{
  /** Whether the fixed probes record — one boolean held in memory, never a settings read. */
  on(): boolean;
  /** Stores the switch in the server settings and applies it at once (off drops the buffer). */
  setEnabled(enabled: boolean): void;
  /**
   * Calls `listener` with the switch now and again whenever setEnabled changes it; returns the
   * unsubscribe. For probes that cannot ask `on()` themselves — the machine transport's, whose
   * sessions outlive this App generation and read a process-wide slot (machines/transport/timings.ts).
   */
  watch(listener: (on: boolean) => void): () => void;
  /**
   * Records one sample (a no-op while off) and returns the stored copy, or null. The keys of
   * the enclosing scope (see within) are merged under the sample's own. The caller may still
   * add to the returned sample's `bytes` — a streamed response is counted as it is written.
   */
  record(sample: TelemetrySampleInput): TelemetrySample | null;
  /** The keys of the enclosing scope (the request's id among them), or undefined outside one or while off. */
  keys(): TelemetryKeys | undefined;
  /** Runs `run` with `keys` added to the scope every sample recorded inside it inherits; while off, just runs it. */
  within(keys: TelemetryKeys, run: () => Promise<unknown>): Promise<unknown>;
  /**
   * Times `run` as one `probe` sample — `ok`, or `error` when it throws — with `keys` in the
   * scope of every sample recorded inside it, and `describe` adding what the result says (a
   * count, a size, attributes). While off, just runs it: this is the one call a measured
   * module makes, so the module itself holds no clock, no scope and no sample.
   */
  span<T>(
    probe: string,
    keys: TelemetryKeys,
    run: () => Promise<T>,
    describe?: (result: T) => Pick<TelemetrySampleInput, "bytes" | "attrs">,
  ): Promise<T>;
  /** `span` for synchronous work: the same sample, status and scope. */
  time<T>(
    probe: string,
    keys: TelemetryKeys,
    run: () => T,
    describe?: (result: T) => Pick<TelemetrySampleInput, "bytes" | "attrs">,
  ): T;
  /** The buffered samples matching the query, oldest first. */
  samples(query: TelemetryQuery): TelemetrySample[];
  /** Empties the buffer. */
  clear(): void;
  /**
   * Registers something that records the current state as samples (the Sessions record one
   * `session.memory` each). Taken only when the buffer is read, never on a schedule.
   */
  addSnapshot(take: () => void): void;
  /**
   * Records the current state into the buffer: `process.memory`, then every registered
   * snapshot. The read route calls it before answering; while off it does nothing.
   */
  snapshot(): void;
}>() {}

/**
 * The calls a measured module makes (PRFC-0008), for a Telemetry dependency that may be absent
 * (narrow trees and tests omit it): with none, or with the switch off, they just run.
 */
import type { Telemetry, TelemetryKeys, TelemetrySampleInput } from "./telemetry.js";

type Describe<T> = (result: T) => Pick<TelemetrySampleInput, "bytes" | "attrs">;

export function spanIn<T>(
  telemetry: Telemetry | undefined,
  probe: string,
  keys: TelemetryKeys,
  run: () => Promise<T>,
  describe?: Describe<T>,
): Promise<T> {
  return telemetry ? telemetry.span(probe, keys, run, describe) : run();
}

export function timeIn<T>(
  telemetry: Telemetry | undefined,
  probe: string,
  keys: TelemetryKeys,
  run: () => T,
  describe?: Describe<T>,
): T {
  return telemetry ? telemetry.time(probe, keys, run, describe) : run();
}

/**
 * Telemetry's memoryCost estimate (PRFC-0008) for a value it cannot ask the engine about:
 * a walk that adds two bytes per string character, eight per number and a flat overhead per
 * object, array and property. It allocates nothing beyond its own stack and seen-set, and
 * a shared or cyclic object counts once.
 *
 * TODO(telemetry-memory): an estimate, not the heap's answer — no hidden classes, no
 * interning, no shared backing stores. Replace it with a V8 measurement (heap statistics or
 * a sampled heap profile) once one is chosen; this module is then deleted.
 */

const OBJECT_OVERHEAD = 16;
const PROPERTY_OVERHEAD = 8;
const NUMBER_BYTES = 8;

/** Walks at most this many objects; past it the estimate stops growing rather than stalling a read. */
const MAX_OBJECTS = 1_000_000;

export function estimateBytes(root: unknown): number {
  let bytes = 0;
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === "string") bytes += value.length * 2;
    else if (typeof value === "number" || typeof value === "bigint") bytes += NUMBER_BYTES;
    else if (typeof value === "object" && value !== null) {
      if (seen.has(value) || seen.size >= MAX_OBJECTS) continue;
      seen.add(value);
      bytes += OBJECT_OVERHEAD;
      for (const key of Object.keys(value)) {
        bytes += PROPERTY_OVERHEAD + key.length * 2;
        stack.push((value as Record<string, unknown>)[key]);
      }
    }
  }
  return bytes;
}
