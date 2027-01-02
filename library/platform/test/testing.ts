/**
 * Test module blueprint for `library/platform`.
 *
 * Contributes the platform runtime modules and the `CoreSessionLoaders` / `DefaultTitleGenerators`
 * minimal system-edge replacements (moved out of `packages/server/test/helpers.ts`).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { NodeReplacement, TestEnricher } from "@prismshadow/penguin-testing";
import type { TitleNotifier } from "@prismshadow/penguin-library-session/runtime/title-generator";
import { AgentTestModule } from "../../agent/test/testing.js";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { AuthTestModule } from "../../auth/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { LogTestModule } from "../../log/test/testing.js";
import { MachineTestModule } from "../../machine/test/testing.js";
import { MessagingTestModule } from "../../messaging/test/testing.js";
import { ModelTestModule } from "../../model/test/testing.js";
import { ObservabilityTestModule } from "../../observability/test/testing.js";
import { OrganizationTestModule } from "../../organization/test/testing.js";
import { PluginTestModule } from "../../plugin/test/testing.js";
import { ProjectTestModule } from "../../project/test/testing.js";
import { SandboxTestModule } from "../../sandbox/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TerminalTestModule } from "../../terminal/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { WorkbenchTestModule } from "../../workbench/test/testing.js";
import { WorkspaceTestModule } from "../../workspace/test/testing.js";
import { AppInitializersHostModule } from "../src/app-initializers.js";
import { Scheduler } from "../src/scheduler.js";
import {
  CoreSessionLoaders,
  DefaultTitleGenerators,
  SessionsModule,
  type SessionLoader,
} from "../src/session-manager.js";

/** System-edge overrides accepted by {@link PlatformTestModule}. */
export interface PlatformTestOptions {
  /** Test double: session-manager's underlying loader (avoids the real LLM/SDK path). */
  loader?: SessionLoader;
  /** Test double: Session title generator (avoids real LLM requests). */
  titles?: TitleNotifier;
}

@Module()
export class PlatformTestModule {
  @Bind("default") readonly default: TestEnricher<PlatformTestOptions> = {
    domain: "library/platform",
    modules: [AppInitializersHostModule, SessionsModule, Scheduler],
    deps: [
      AgentTestModule,
      AgentApiTestModule,
      AuthTestModule,
      DbTestModule,
      HttpTestModule,
      LogTestModule,
      MachineTestModule,
      MessagingTestModule,
      ModelTestModule,
      ObservabilityTestModule,
      OrganizationTestModule,
      PluginTestModule,
      ProjectTestModule,
      SandboxTestModule,
      SessionTestModule,
      SettingTestModule,
      SysTestModule,
      TerminalTestModule,
      TraceTestModule,
      WorkbenchTestModule,
      WorkspaceTestModule,
    ],
    edgeReplacements: (opts) => {
      const out: NodeReplacement[] = [];
      if (opts.loader) {
        const loader = opts.loader;
        out.push([CoreSessionLoaders, { create: () => loader }]);
      }
      if (opts.titles) {
        const titles = opts.titles;
        out.push([DefaultTitleGenerators, { create: () => titles }]);
      }
      return out;
    },
  };
}
