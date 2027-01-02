/**
 * Node test module for `library/project`.
 *
 * Contributes the real project schema, store module, services, notifier, model-request
 * service, and semantic-id module with zero React/DOM imports. Route and CLI components
 * (`SuggestIdRoutes`, `ConfigCommand`, `ProjectCommand`) bind host-level HTTP/CLI slots
 * and are omitted here.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { AgentTestModule } from "../../agent/test/testing.js";
import { AuthTestModule } from "../../auth/test/testing.js";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { LogTestModule } from "../../log/test/testing.js";
import { ModelTestModule } from "../../model/test/testing.js";
import { PrincipalTestModule } from "../../principal/test/testing.js";
import { ScopeTestModule } from "../../scope/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { WorkbenchTestModule } from "../../workbench/test/testing.js";
import { ProjectAccess } from "../src/access.js";
import { ProjectNotifier } from "../src/events.js";
import { ProjectModelRequestsService } from "../src/model-requests.js";
import { ProjectsStoreModule } from "../src/plugin.js";
import { ProjectConfigService } from "../src/project-config-service.js";
import { ProjectService } from "../src/project-service.js";
import { ProjectsSchema } from "../src/schema.js";
import { SemanticIdModule } from "../src/semantic-id-kinds.js";

@Module()
export class ProjectTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/project",
    modules: [
      ProjectsSchema,
      ProjectsStoreModule,
      ProjectAccess,
      ProjectConfigService,
      ProjectService,
      ProjectNotifier,
      ProjectModelRequestsService,
      SemanticIdModule,
    ],
    deps: [
      AgentTestModule,
      AgentApiTestModule,
      AuthTestModule,
      CliTestModule,
      DbTestModule,
      HttpTestModule,
      LogTestModule,
      ModelTestModule,
      PrincipalTestModule,
      ScopeTestModule,
      SessionTestModule,
      SettingTestModule,
      SysTestModule,
      TraceTestModule,
      WorkbenchTestModule,
    ],
  };
}
