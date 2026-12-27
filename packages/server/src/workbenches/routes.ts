/**
 * The workbench routes moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `routes`); this path re-exports the route
 * builders unchanged so the server's own import paths keep one site, and keeps the one piece
 * that is the server's own assembly: the `WorkbenchRoutes` component that wires the builders
 * to the server's mechanisms, and the binding of the two platform facts the service reads
 * outside the module tree (the platform's interface table and the Session-creation path).
 */
import table from "../ifaces.json" with { type: "json" };
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import {
  sliceWorkbenchTable,
  type HashedIfaceTable,
} from "@prismshadow/penguin-library-workbench/harness-types";
import type { WorkbenchPlatformTable } from "@prismshadow/penguin-library-workbench/ports";
import {
  HOST_IFACE,
  MAIN_IFACE,
  TABS_SLOT,
  WEB_IFACE,
} from "@prismshadow/penguin-library-workbench/service";
import {
  appCenterRoutes,
  manifestRoutes,
  withMachineInStartUrl,
  workbenchRoutes,
} from "@prismshadow/penguin-library-workbench/routes";
import type {
  AppCenterRouteDeps,
  ThroughMachine,
  WorkbenchRouteDeps,
} from "@prismshadow/penguin-library-workbench/routes";
import { forwardToMachine } from "@prismshadow/penguin-library-machine/proxy";
import { MachineSocketRelay } from "@prismshadow/penguin-library-machine/socket-relay";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { Access, Projects } from "@prismshadow/penguin-library-project";
import type { UiPrefsStore } from "@prismshadow/penguin-library-setting";
import type { Paths } from "../hmr/capabilities.js";
import type { Machines } from "../machines/service.js";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type {
  AppCenterLayoutResponse,
  AppCenterResponse,
  WorkbenchAppCenterResponse,
  WorkbenchArchiveInstallResponse,
  WorkbenchesResponse,
  WorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse,
} from "../api/types.js";
import type { AgentStateEngines } from "@prismshadow/penguin-library-workbench/engines";
import type {
  AppCenterLayoutResponse as LibAppCenterLayoutResponse,
  AppCenterResponse as LibAppCenterResponse,
  WorkbenchAppCenterResponse as LibWorkbenchAppCenterResponse,
  WorkbenchArchiveInstallResponse as LibWorkbenchArchiveInstallResponse,
  WorkbenchesResponse as LibWorkbenchesResponse,
  WorkbenchSidebarResponse as LibWorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse as LibWorkbenchSidebarSetResponse,
} from "@prismshadow/penguin-library-workbench/api-types";

export { appCenterRoutes, manifestRoutes, withMachineInStartUrl, workbenchRoutes };
export type { AppCenterRouteDeps, ThroughMachine, WorkbenchRouteDeps };

/** One manifest request to a remote machine's identical auth-less gate: the machine proxy's
 * forward (this server's admin session on that machine, cookies dropped) answering the
 * manifest's JSON body verbatim — null when there is no live forward to the machine (the
 * gate answers 503, the proxy's own answer for it). The query's `machine` parameter is not
 * forwarded: on THAT server the request is a local one.
 */
async function manifestThroughMachine(deps: {
  machines: Machines;
  projectId: string;
  agentId: string;
  machineId: string;
  id: string;
  tabKey: string | undefined;
}): Promise<Response | null> {
  const target = await deps.machines.proxyTarget(deps.machineId).catch(() => null);
  if (target === null) return null;
  const remotePath =
    `/api/projects/${encodeURIComponent(deps.projectId)}` +
    `/agents/${encodeURIComponent(deps.agentId)}` +
    `/workbenches/${encodeURIComponent(deps.id)}` +
    (deps.tabKey === undefined ? "" : `/tabs/${encodeURIComponent(deps.tabKey)}`) +
    "/manifest.webmanifest";
  const request = new Request(`http://localhost${remotePath}`, { method: "GET" });
  const response = await forwardToMachine(
    request,
    { machineId: deps.machineId, remotePath },
    target,
    // No stream can be asked here (a manifest is a JSON GET), so a fresh relay stands in —
    // the shared one lives with the machines service, which this read does not reach.
    new MachineSocketRelay((line) => console.log(line)),
  );
  return response;
}

const rawTable = table as unknown as IfaceTable;

/** Provides the 3-key closed slice of this server's `ifaces.json` to `WorkbenchService`, expanding lazily on demand. */
@Component()
export class WorkbenchPlatformTableProvider implements WorkbenchPlatformTable {
  private cached: HashedIfaceTable | null = null;
  constructor() {
    if (
      typeof rawTable.ifaces !== "object" ||
      rawTable.ifaces === null ||
      typeof rawTable.types !== "object" ||
      rawTable.types === null
    ) {
      throw new Error("Server ifaces.json is missing required ifaces or types tables");
    }
  }
  table(extraIfaces?: readonly string[]): IfaceTable {
    const base = (this.cached ??= sliceWorkbenchTable(rawTable, [HOST_IFACE, MAIN_IFACE], {
      [WEB_IFACE]: [TABS_SLOT],
    }));
    if (!extraIfaces || extraIfaces.every((key) => key === HOST_IFACE || key === MAIN_IFACE)) {
      return base;
    }
    const present = extraIfaces.filter(
      (key) => key !== HOST_IFACE && key !== MAIN_IFACE && Object.hasOwn(rawTable.ifaces, key),
    );
    if (present.length === 0) return base;
    return sliceWorkbenchTable(rawTable, [HOST_IFACE, MAIN_IFACE, ...present], {
      [WEB_IFACE]: [TABS_SLOT],
    });
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "WorkbenchManifestModule.routes",
        prefix: "/api/projects/:projectId/agents/:agentId/workbenches",
        auth: "none",
        order: 19,
      },
      {
        id: "WorkbenchesModule.routes",
        prefix: "/api/projects/:projectId/agents/:agentId/workbenches",
        auth: "user",
        order: 20,
      },
      {
        id: "WorkbenchesModule.appCenterRoutes",
        prefix: "/api/projects/:projectId/app-center",
        auth: "user",
        order: 20,
      },
    ],
  },
})
export class WorkbenchRoutes {
  @Use() private readonly access!: Access;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly engines!: AgentStateEngines;
  @Use() private readonly paths!: Paths;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly prefs!: UiPrefsStore;
  @Use() private readonly projects!: Projects;
  @Use() private readonly machines!: Machines;
  @Bind("WorkbenchesModule.routes") routes!: Hono<AppEnv>;
  @Bind("WorkbenchesModule.appCenterRoutes") appCenterRoutes!: Hono<AppEnv>;
  /** The manifest on its own auth-less gate, ahead of the session gate — see manifestRoutes. */
  @Bind("WorkbenchManifestModule.routes") manifestRoutes!: Hono<AppEnv>;
  setup() {
    this.routes = workbenchRoutes({
      access: this.access,
      workbenches: this.workbenches,
      root: this.paths.root,
      agentConfig: this.agentConfig,
      engines: this.engines,
    });
    this.appCenterRoutes = appCenterRoutes({
      access: this.access,
      workbenches: this.workbenches,
      prefs: this.prefs,
      projects: this.projects,
    });
    // The manifest answers without a session (see manifestRoutes): it reads only the
    // workbench's own registration — its name, version, tabs and icon — nothing per-user.
    // A remote machine's manifest rides the same forward the machine proxy uses: this
    // server's admin session, minted over its ssh access to that machine.
    this.manifestRoutes = manifestRoutes(
      this.workbenches,
      (projectId, agentId, machineId, id, tabKey) =>
        manifestThroughMachine({
          machines: this.machines,
          projectId,
          agentId,
          machineId,
          id,
          tabKey,
        }),
    );
  }
}

/**
 * The route responses the library's builders build are the server's own API types, declared
 * unchanged in the domain package; each pair below must stay mutually assignable, so a one-
 * sided edit of either fails this file's typecheck.
 */
export type WorkbenchRoutesMatchTheServerApi = [
  Assert<Same<AppCenterLayoutResponse, LibAppCenterLayoutResponse>>,
  Assert<Same<AppCenterResponse, LibAppCenterResponse>>,
  Assert<Same<WorkbenchAppCenterResponse, LibWorkbenchAppCenterResponse>>,
  Assert<Same<WorkbenchArchiveInstallResponse, LibWorkbenchArchiveInstallResponse>>,
  Assert<Same<WorkbenchesResponse, LibWorkbenchesResponse>>,
  Assert<Same<WorkbenchSidebarResponse, LibWorkbenchSidebarResponse>>,
  Assert<Same<WorkbenchSidebarSetResponse, LibWorkbenchSidebarSetResponse>>,
];
type Assert<T extends true> = T;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
