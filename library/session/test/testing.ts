/**
 * Node test module for `library/session`.
 *
 * Contributes the real session schema, repositories, runtime state registries, and agent opener
 * module with zero React/DOM imports.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { WorkspaceTestModule } from "../../workspace/test/testing.js";
import { AgentOpenerModule } from "../src/plugin.js";
import { SchedulesRepo } from "../src/repos/schedules.js";
import { SessionsRepo, type SessionRow } from "../src/repos/sessions.js";
import { AgentStateStore } from "../src/runtime/agent-state.js";
import { SessionDriverRegistry } from "../src/runtime/session-drivers.js";
import { SessionSources } from "../src/runtime/session-sources.js";
import { SessionSchema } from "../src/schema.js";

let nextSessionSeq = 0;

/** Return a monotonically incrementing test session id (`session-2026-09-01-10-00-00-<8-hex>`). */
export function uniqueSessionId(): string {
  nextSessionSeq += 1;
  return `session-2026-09-01-10-00-00-${nextSessionSeq.toString(16).padStart(8, "0")}`;
}

/** Build a valid {@link SessionRow} with standard test defaults. */
export function makeTestSessionRow(
  sessionId: string,
  fields: Partial<SessionRow> = {},
): SessionRow {
  const now = new Date().toISOString();
  return {
    sessionId,
    projectId: "default_project",
    agentId: "default_agent",
    provider: "custom",
    modelId: "m1",
    workspace: "/tmp/w",
    approvalMode: "allow-all",
    title: null,
    createdAt: now,
    lastActiveAt: now,
    ...fields,
  };
}

/** Compatibility alias for {@link makeTestSessionRow}. */
export const sessionRow = makeTestSessionRow;

@Module()
export class SessionTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/session",
    modules: [
      SessionSchema,
      SessionsRepo,
      SchedulesRepo,
      AgentStateStore,
      SessionSources,
      SessionDriverRegistry,
      AgentOpenerModule,
    ],
    deps: [DbTestModule, CliTestModule, HttpTestModule, SysTestModule, WorkspaceTestModule],
  };
}
