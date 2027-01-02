/**
 * Web host Test Main (`@Module()` + `@Bind("web")`).
 *
 * Links all 14 library `*WebTestModule` classes as `@Module({ children })` with zero Node-only
 * runtime imports so browser-mode suites and Node-side lift-chain composers share the same entry.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentWebTestModule } from "../../../library/agent/test/web-testing.js";
import { MachineWebTestModule } from "../../../library/machine/test/web-testing.js";
import { MessagingWebTestModule } from "../../../library/messaging/test/web-testing.js";
import { ModelWebTestModule } from "../../../library/model/test/web-testing.js";
import { ObservabilityWebTestModule } from "../../../library/observability/test/web-testing.js";
import { OrganizationWebTestModule } from "../../../library/organization/test/web-testing.js";
import { PluginWebTestModule } from "../../../library/plugin/test/web-testing.js";
import { ProjectWebTestModule } from "../../../library/project/test/web-testing.js";
import { SessionWebTestModule } from "../../../library/session/test/web-testing.js";
import { SettingWebTestModule } from "../../../library/setting/test/web-testing.js";
import { TerminalWebTestModule } from "../../../library/terminal/test/web-testing.js";
import { TraceWebTestModule } from "../../../library/trace/test/web-testing.js";
import { WorkbenchWebTestModule } from "../../../library/workbench/test/web-testing.js";
import { WorkspaceWebTestModule } from "../../../library/workspace/test/web-testing.js";

/**
 * Host test enricher for `packages/web`, linking all 14 library web test modules.
 */
@Module({
  children: [
    AgentWebTestModule,
    MachineWebTestModule,
    MessagingWebTestModule,
    ModelWebTestModule,
    ObservabilityWebTestModule,
    OrganizationWebTestModule,
    PluginWebTestModule,
    ProjectWebTestModule,
    SessionWebTestModule,
    SettingWebTestModule,
    TerminalWebTestModule,
    TraceWebTestModule,
    WorkbenchWebTestModule,
    WorkspaceWebTestModule,
  ],
})
export class WebTestMain {
  @Bind("web") readonly web: TestEnricher = {
    domain: "packages/web",
    modules: [],
    deps: [
      AgentWebTestModule,
      MachineWebTestModule,
      MessagingWebTestModule,
      ModelWebTestModule,
      ObservabilityWebTestModule,
      OrganizationWebTestModule,
      PluginWebTestModule,
      ProjectWebTestModule,
      SessionWebTestModule,
      SettingWebTestModule,
      TerminalWebTestModule,
      TraceWebTestModule,
      WorkbenchWebTestModule,
      WorkspaceWebTestModule,
    ],
  };
}
