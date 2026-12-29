/**
 * What the sandbox's settings document means for a NEW Session — the policy reads in `./policy.ts`
 * parameterized with the plugin config table resolver (`@prismshadow/penguin-library-plugin/config`),
 * with no module-global state or import-order coupling.
 */
import { resolveTable } from "@prismshadow/penguin-library-plugin/config-table";
import type { SandboxConfiguration } from "./policy.js";
import {
  prePresetNotice as libraryPrePresetNotice,
  prePresetStartOf as libraryPrePresetStartOf,
  sandboxStartOf as librarySandboxStartOf,
} from "./policy.js";

/** What a new Session starts with under a stored document. */
export function sandboxStartOf(
  schema: SandboxConfiguration | undefined,
  doc: Record<string, unknown>,
) {
  return librarySandboxStartOf(schema, doc, resolveTable);
}

/** A pre-preset document's start, if it is one. */
export function prePresetStartOf(
  schema: SandboxConfiguration | undefined,
  doc: Record<string, unknown>,
) {
  return libraryPrePresetStartOf(schema, doc, resolveTable);
}

/** The card's notice for a pre-preset document whose start no row gives, as the harness words it. */
export function prePresetNotice(
  stored: Record<string, unknown>,
  configuration: SandboxConfiguration,
) {
  return libraryPrePresetNotice(stored, configuration, resolveTable);
}
