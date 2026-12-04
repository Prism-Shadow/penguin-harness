import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BenchmarkStore } from "../../benchmarks/store.js";
import type { AdapterClient } from "../../client/adapter-client.js";
import type { ProofKeyStore } from "../../proof/key-store.js";
import type { RsiRepo } from "../../store/repo.js";
import type { ExperimentDrivers } from "../engine.js";

export interface ExperimentDriverContext {
  dataDir: string;
  repo: RsiRepo;
  benchmarks: BenchmarkStore;
  adapterClient: AdapterClient;
  proofKeys: ProofKeyStore;
  now: () => Date;
}

export type ExperimentDriverFactory = (
  ctx: ExperimentDriverContext,
) => Partial<ExperimentDrivers> | Promise<Partial<ExperimentDrivers>>;

const KNOWN_DRIVERS = [
  "evaluateSide",
  "diagnoseDefects",
  "proposeCandidate",
] as const satisfies ReadonlyArray<keyof ExperimentDrivers>;

/**
 * Loads a trusted operator-configured module. The module must export
 * `createExperimentDrivers(ctx)` (or a default factory) returning driver functions.
 */
export async function loadExperimentDrivers(
  modulePath: string,
  ctx: ExperimentDriverContext,
): Promise<Partial<ExperimentDrivers>> {
  const resolved = path.resolve(modulePath);
  let mod: unknown;
  try {
    mod = await import(pathToFileURL(resolved).href);
  } catch (err) {
    throw new Error(
      `Cannot load experiment drivers module ${resolved}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const record = mod as Record<string, unknown>;
  const factory = record.createExperimentDrivers ?? record.default;
  if (typeof factory !== "function") {
    throw new Error(
      `Experiment drivers module ${resolved} must export createExperimentDrivers(ctx) or a default factory.`,
    );
  }
  const drivers = await (factory as ExperimentDriverFactory)(ctx);
  if (typeof drivers !== "object" || drivers === null || Array.isArray(drivers)) {
    throw new Error(`Experiment drivers module ${resolved} returned no driver object.`);
  }
  let recognized = 0;
  for (const [name, value] of Object.entries(drivers)) {
    if (!(KNOWN_DRIVERS as readonly string[]).includes(name)) {
      throw new Error(`Unknown experiment driver "${name}" from ${resolved}.`);
    }
    if (typeof value !== "function") {
      throw new Error(`Experiment driver "${name}" from ${resolved} is not a function.`);
    }
    recognized += 1;
  }
  if (recognized === 0) {
    throw new Error(`Experiment drivers module ${resolved} returned no drivers.`);
  }
  return drivers;
}
