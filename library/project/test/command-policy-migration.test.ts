/**
 * On startup, only Projects with no policy or the exact old defaults get the new policy.
 * Explicit choices and unknown fields survive. A failed write is retried on the next
 * startup, but a completed migration never replaces a later user edit.
 */
import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_COMMAND_POLICY_RULES, defaultProjectConfig } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import type {
  ProjectDataMigrationRow,
  ProjectDataMigrations,
} from "@prismshadow/penguin-library-setting";
import { ProjectConfigService } from "../src/project-config-service.js";
import { COMMAND_POLICY_MIGRATION } from "../src/command-policy-migration.js";
import { makeTempRoot } from "./helpers.js";

const PROJECT = "policy_upgrade";
const legacy = { rules: DEFAULT_COMMAND_POLICY_RULES };

function memoryLedger(): ProjectDataMigrations {
  const rows = new Map<string, ProjectDataMigrationRow>();
  const key = (name: string, id: string) => `${name}\u0000${id}`;
  return {
    get: (name, id) => rows.get(key(name, id)) ?? null,
    begin(name, id, at) {
      const k = key(name, id);
      if (!rows.has(k)) rows.set(k, { begunAt: at, finishedAt: null });
    },
    finish(name, id, at) {
      const k = key(name, id);
      const row = rows.get(k);
      rows.set(k, { begunAt: row?.begunAt ?? at, finishedAt: row?.finishedAt ?? at });
    },
  };
}

function editFirstRule(fields: Record<string, unknown>) {
  const [first, ...rest] = legacy.rules;
  return { rules: [{ ...first, ...fields }, ...rest] };
}

describe("the command policy migration", () => {
  let root: string;
  let ledger: ProjectDataMigrations;
  const service = () => wire(ProjectConfigService, { paths: { root }, dataMigrations: ledger });
  const seed = (policy?: Record<string, unknown>) =>
    service().writeRaw(PROJECT, { name: "Fixture", ...(policy && { command_policy: policy }) });
  const finishedAt = () => ledger.get(COMMAND_POLICY_MIGRATION, PROJECT)?.finishedAt;

  beforeEach(async () => {
    root = await makeTempRoot();
    ledger = memoryLedger();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  it.each([
    { label: "no policy", policy: undefined },
    { label: "the untouched legacy rules", policy: legacy },
  ])("gives a Project with $label the new defaults", async ({ policy }) => {
    await seed(policy);
    await service().migrateStoredConfigs();

    const stored = await service().readRaw(PROJECT);
    expect(stored.name).toBe("Fixture");
    expect(stored.command_policy).toEqual(defaultProjectConfig().command_policy);
    expect(finishedAt()).toBeTruthy();
  });

  it.each([
    { label: "enabled", policy: { ...legacy, enabled: true } },
    { label: "disabled", policy: { ...legacy, enabled: false } },
    { label: "dry run on", policy: { ...legacy, dry_run: true } },
    { label: "dry run off", policy: { ...legacy, dry_run: false } },
    { label: "empty list", policy: { rules: [] } },
    { label: "empty block", policy: {} },
    { label: "malformed switch", policy: { ...legacy, enabled: "false" } },
    { label: "reordered rules", policy: { rules: [...legacy.rules].reverse() } },
    { label: "custom pattern", policy: editFirstRule({ pattern: "^custom$" }) },
    { label: "edited description", policy: editFirstRule({ description: "Custom rule" }) },
    { label: "disabled rule", policy: editFirstRule({ enabled: false }) },
    { label: "unknown rule field", policy: editFirstRule({ future: true }) },
    { label: "unknown policy field", policy: { ...legacy, future: true } },
  ])("preserves a configured policy ($label)", async ({ policy }) => {
    await seed(policy);
    await service().migrateStoredConfigs();

    expect((await service().readRaw(PROJECT)).command_policy).toEqual(policy);
    expect(finishedAt()).toBeTruthy();
  });

  it("leaves a policy removed after the migration absent on the next startup", async () => {
    await seed(legacy);
    await service().migrateStoredConfigs();
    expect(finishedAt()).toBeTruthy();

    await seed();
    await service().migrateStoredConfigs();
    expect(await service().readRaw(PROJECT)).not.toHaveProperty("command_policy");
  });

  it("retries a failed write on the next startup", async () => {
    await seed(legacy);
    const svc = service();
    vi.spyOn(svc, "writeRaw").mockRejectedValueOnce(new Error("disk full"));
    await svc.migrateStoredConfigs();

    expect(finishedAt()).toBeNull();
    expect((await service().readRaw(PROJECT)).command_policy).toEqual(legacy);

    await service().migrateStoredConfigs();
    expect(finishedAt()).toBeTruthy();
    expect((await service().readRaw(PROJECT)).command_policy).toEqual(
      defaultProjectConfig().command_policy,
    );
  });
});
