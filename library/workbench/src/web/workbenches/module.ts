import type { UserEventHandler } from "@prismshadow/penguin-web/internal";
import { WORKBENCH_BUILDING_EVENT, WORKBENCH_UPDATED_EVENT } from "./workbench-tabs";
/**
 * The Agent's workbench pages as the whole app: one page, outside the shell like the terminal
 * (with and without a tab key). Everywhere else a workbench opens in the App Center's window,
 * from the App Center or the sidebar's app list.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { AgentWorkbenchProvider } from "./agent-section";
import { WorkbenchAppPage } from "./workbench-app-page";

@Module({
  contributes: {
    "WebAppModule.sessionProviders": [{ id: "workbenches.agent", order: 40 }],
    "SessionsModule.userEvents": [{ id: "workbenches.events", order: 40 }],
    "WebAppModule.pages": [
      {
        id: "workbenches.app",
        key: "workbench-app",
        path: "/app/:projectId/:agentId/:workbenchId",
        frame: "bare",
        nav: "none",
        admin: false,
        released: true,
        order: 110,
      },
      {
        id: "workbenches.app-tab",
        key: "workbench-app-tab",
        path: "/app/:projectId/:agentId/:workbenchId/:tabKey",
        frame: "bare",
        nav: "none",
        admin: false,
        released: true,
        order: 111,
      },
    ],
  },
})
export class WorkbenchesModule {
  @Bind("workbenches.agent") agent = AgentWorkbenchProvider;
  @Bind("workbenches.events") events: UserEventHandler = {
    event(ev, source) {
      if (ev.type === "workbench_updated" || ev.type === "workbench_removed") {
        window.dispatchEvent(
          new CustomEvent(WORKBENCH_UPDATED_EVENT, {
            detail: {
              projectId: ev.projectId,
              agentId: ev.agentId,
              ...(source ? { machineId: source } : {}),
            },
          }),
        );
        return;
      }
      if (ev.type === "workbench_building") {
        window.dispatchEvent(
          new CustomEvent(WORKBENCH_BUILDING_EVENT, {
            detail: {
              projectId: ev.projectId,
              agentId: ev.agentId,
              workbenchId: ev.workbenchId,
              ...(source ? { machineId: source } : {}),
            },
          }),
        );
        return;
      }
    },
    resync(source, projectId, allMachines) {
      if (projectId === null || projectId === undefined || typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent(WORKBENCH_UPDATED_EVENT, {
          detail: {
            projectId,
            ...(allMachines ? { allMachines: true } : source ? { machineId: source } : {}),
          },
        }),
      );
    },
  };
  @Bind("workbenches.app") app = WorkbenchAppPage;
  @Bind("workbenches.app-tab") appTab = WorkbenchAppPage;
}
