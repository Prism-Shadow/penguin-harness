/**
 * Node test module for `library/workspace`.
 *
 * Contributes the real `WorkspaceFilesModule` (which wraps `WorkspaceFilesService` and exports
 * `WorkspaceFiles`). `ProjectsRoutes` (`src/dirs-routes.ts`) depends on host-bound `DirsAccess`
 * and `DirsDesktop` ports plus `HttpModule.routes`, so it is wired by the host assembly rather
 * than in this standalone library enricher.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { SysTestModule } from "../../sys/test/testing.js";
import { WorkspaceFilesModule } from "../src/plugin.js";

@Module()
export class WorkspaceTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/workspace",
    modules: [WorkspaceFilesModule],
    deps: [SysTestModule],
  };
}
