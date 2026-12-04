/**
 * What the sandbox's settings document means for a NEW Session — the policy reads are
 * ./policy.ts, which take the table resolver as a parameter; this file fixes that parameter to
 * the resolver bound through ./contract.ts (the settings machinery's own, bound at the server's
 * sandbox import paths), so the reads keep the signatures a caller inside the harness has
 * always used. The reads' own exports (the default preset, the switch's reading, the presets
 * table) stay in ./policy.ts.
 */
import type { SandboxConfiguration } from "./policy.js";
import { sandboxTableResolver } from "./contract.js";
import {
  prePresetNotice as libraryPrePresetNotice,
  prePresetStartOf as libraryPrePresetStartOf,
  sandboxStartOf as librarySandboxStartOf,
} from "./policy.js";

/** What a new Session starts with under a stored document, the table resolved by the bound resolver. */
export function sandboxStartOf(
  schema: SandboxConfiguration | undefined,
  doc: Record<string, unknown>,
) {
  return librarySandboxStartOf(schema, doc, sandboxTableResolver());
}

/** A pre-preset document's start, if it is one, the table resolved by the bound resolver. */
export function prePresetStartOf(
  schema: SandboxConfiguration | undefined,
  doc: Record<string, unknown>,
) {
  return libraryPrePresetStartOf(schema, doc, sandboxTableResolver());
}

/** The card's notice for a pre-preset document whose start no row gives, as the harness words it. */
export function prePresetNotice(
  stored: Record<string, unknown>,
  configuration: SandboxConfiguration,
) {
  return libraryPrePresetNotice(stored, configuration, sandboxTableResolver());
}
