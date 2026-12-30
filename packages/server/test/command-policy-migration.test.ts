/**
 * Startup upgrades the CLI's old default policy once. Both a migrated Project and a
 * Project created by this build keep subsequent edits across a server restart.
 */
import { expect, it } from "vitest";
import { DEFAULT_COMMAND_POLICY_RULES, defaultProjectConfig } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { ProjectConfigService } from "@prismshadow/penguin-library-project/project-config-service";
import { createTestApp, provisionUser, restartTestApp } from "./helpers.js";

it("upgrades an adopted CLI policy once and never reseeds a new Project", async () => {
  const existing = "default_project";
  const legacy = { rules: DEFAULT_COMMAND_POLICY_RULES };
  let t = await createTestApp({
    durableDatabase: true,
    beforeSeed: async (root) => {
      const config = wire(ProjectConfigService, { paths: { root } });
      await config.writeRaw(existing, { name: "CLI", command_policy: legacy });
    },
  });
  try {
    const config = t.deps.projectConfigService;
    expect((await config.readRaw(existing)).command_policy).toEqual(
      defaultProjectConfig().command_policy,
    );
    const { user } = await provisionUser(t.app, "policy_owner");
    const fresh = `${user.userId}-default_project`;
    for (const id of [existing, fresh]) {
      const raw = await config.readRaw(id);
      await config.writeRaw(id, { ...raw, command_policy: legacy });
    }
    t = await restartTestApp(t);
    for (const id of [existing, fresh]) {
      expect((await t.deps.projectConfigService.readRaw(id)).command_policy).toEqual(legacy);
    }
  } finally {
    await t.cleanup();
  }
});
