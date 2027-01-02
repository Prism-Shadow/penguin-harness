/**
 * Test module contributing the agent domain's real kernel modules and components.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { AuthTestModule } from "../../auth/test/testing.js";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { LogTestModule } from "../../log/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { WorkspaceTestModule } from "../../workspace/test/testing.js";
import { AgentConfigService } from "../src/agent-config-service.js";
import { AgentService } from "../src/agent-service.js";
import { InstalledAgentSkills } from "../src/agent-skills.js";
import { HostAgentTasks } from "../src/agent-tasks.js";
import { MemoryService } from "../src/memory-service.js";
import { AgentCoreModule } from "../src/plugin.js";
import { SnapshotService } from "../src/snapshot-service.js";

@Module()
export class AgentTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/agent",
    deps: [
      DbTestModule,
      AuthTestModule,
      SessionTestModule,
      TraceTestModule,
      HttpTestModule,
      LogTestModule,
      CliTestModule,
      SysTestModule,
      WorkspaceTestModule,
      AgentApiTestModule,
    ],
    modules: [
      AgentCoreModule,
      AgentConfigService,
      SnapshotService,
      MemoryService,
      AgentService,
      InstalledAgentSkills,
      HostAgentTasks,
    ],
  };
}
