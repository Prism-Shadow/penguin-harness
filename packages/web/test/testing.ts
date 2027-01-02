/**
 * Web host Test Main (`@Module()` + `@Bind("web")`).
 *
 * Composes all 14 library `*WebTestModule` classes as `@Module({ children })` so
 * {@link loadWebLiftChain} resolves the full web test lift chain in deterministic topological
 * order once per worker. Zero Node-only imports are used in this file; browser-edge helpers
 * stay in `test/helpers/` (separate from `test/helpers/roots.ts`).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { composeLiftChain, type LiftChain, type TestEnricher } from "@prismshadow/penguin-testing";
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

const DEFAULT_REPO_ROOT = decodeURIComponent(
  new URL("../../../", import.meta.url).pathname,
).replace(/^\/([A-Za-z]:\/)/, "$1");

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

let cachedWebLiftChain: Promise<LiftChain> | undefined;

/**
 * Boot Layer 1 for the `"web"` environment and return the topologically ordered lift chain.
 * Lazily cached once per worker when called without an explicit `repoRoot`.
 */
export function loadWebLiftChain(repoRoot?: string): Promise<LiftChain> {
  if (repoRoot !== undefined) {
    return composeLiftChain([WebTestMain], "web", { repoRoot });
  }
  cachedWebLiftChain ??= composeLiftChain([WebTestMain], "web", { repoRoot: DEFAULT_REPO_ROOT });
  return cachedWebLiftChain;
}
