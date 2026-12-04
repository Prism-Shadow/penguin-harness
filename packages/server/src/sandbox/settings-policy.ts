/**
 * What the sandbox's settings document means for a NEW Session — the policy reads are
 * `@prismshadow/penguin-library-sandbox`, which reads the table resolver through an injected
 * port; this module re-exports them where the harness has always found them. The resolver
 * itself is the settings machinery's (../plugin/config.js): bound here once, so the reads keep
 * the signatures a caller inside the server has always used.
 */
import type { PluginConfigNotice, PluginConfiguration } from "../api/types.js";
import { resolveTable } from "@prismshadow/penguin-library-plugin/config";
import {
  DEFAULT_PRESET,
  prePresetNotice as libraryPrePresetNotice,
  prePresetStartOf as libraryPrePresetStartOf,
  sandboxEnabledOf,
  sandboxPresetsOf,
  sandboxStartOf as librarySandboxStartOf,
} from "@prismshadow/penguin-library-sandbox/policy";

export { DEFAULT_PRESET, sandboxEnabledOf, sandboxPresetsOf };
export type {
  SandboxConfiguration,
  SandboxStart,
  SandboxTableResolver,
  PrePresetStart,
} from "@prismshadow/penguin-library-sandbox/policy";

/** What a new Session starts with under a stored document, the table resolved in-server. */
export function sandboxStartOf(
  schema: PluginConfiguration | undefined,
  doc: Record<string, unknown>,
) {
  return librarySandboxStartOf(schema, doc, resolveTable);
}

/** A pre-preset document's start, if it is one, the table resolved in-server. */
export function prePresetStartOf(
  schema: PluginConfiguration | undefined,
  doc: Record<string, unknown>,
) {
  return libraryPrePresetStartOf(schema, doc, resolveTable);
}

/** The card's notice for a pre-preset document whose start no row gives, as the harness words it. */
export function prePresetNotice(
  stored: Record<string, unknown>,
  configuration: PluginConfiguration,
): PluginConfigNotice | undefined {
  return libraryPrePresetNotice(stored, configuration, resolveTable);
}
