/**
 * Upgrade only the previous factory policy. The 1.0 release maintainer removes this
 * migration, its startup and Project creation registrations, and its tests.
 */
import { isDeepStrictEqual } from "node:util";
import { DEFAULT_COMMAND_POLICY_RULES, defaultProjectConfig } from "@prismshadow/penguin-core";
import { systemClock } from "@prismshadow/penguin-library-sys";
import type { MaxOutputTokensMigrationDeps } from "./max-output-tokens-migration.js";

export const COMMAND_POLICY_MIGRATION = "2026-12-30-command-policy-dry-run";

export async function migrateCommandPolicyOnce({
  ledger,
  projectId,
  table,
  write,
  clock = systemClock,
}: MaxOutputTokensMigrationDeps): Promise<void> {
  if (ledger.get(COMMAND_POLICY_MIGRATION, projectId)?.finishedAt != null) return;

  // Read the raw block: normalizing it would erase explicit switches and unknown fields.
  // TOML tables have null prototypes. Clone the block to compare plain objects by value.
  const policy = table?.command_policy;
  if (
    table !== null &&
    (policy === undefined ||
      isDeepStrictEqual(structuredClone(policy), { rules: DEFAULT_COMMAND_POLICY_RULES }))
  ) {
    ledger.begin(COMMAND_POLICY_MIGRATION, projectId, clock.now().toISOString());
    await write({ ...table, command_policy: defaultProjectConfig().command_policy });
  }
  // An explicit choice also finishes the migration, even though no file was written.
  ledger.finish(COMMAND_POLICY_MIGRATION, projectId, clock.now().toISOString());
}
