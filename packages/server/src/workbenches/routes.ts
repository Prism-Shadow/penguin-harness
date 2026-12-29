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
import type { WorkbenchPlatformTable } from "@prismshadow/penguin-library-workbench/ports";
import {
  appCenterRoutes,
  manifestRoutes,
  withMachineInStartUrl,
  workbenchRoutes,
  workbenchFrames,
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
import { publicOriginOf } from "@prismshadow/penguin-library-http/public-origin";
import { frameOrigin } from "./frame-origin.js";
import type { Config, Paths } from "../hmr/capabilities.js";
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTypeExpr(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  if ("data" in value) return value.data !== undefined;
  if ("iface" in value) return typeof value.iface === "string";
  if ("opaque" in value) return typeof value.opaque === "string";
  if ("void" in value) return value.void === true;
  if ("fn" in value) return isSig(value.fn);
  if ("promise" in value) return isTypeExpr(value.promise);
  if ("stream" in value) {
    return isTypeExpr(value.stream) && (value.returns === undefined || isTypeExpr(value.returns));
  }
  if ("array" in value) return isTypeExpr(value.array);
  if ("set" in value) return isTypeExpr(value.set);
  if ("maybe" in value) return isTypeExpr(value.maybe);
  if ("map" in value) {
    return (
      Array.isArray(value.map) &&
      value.map.length === 2 &&
      isTypeExpr(value.map[0]) &&
      isTypeExpr(value.map[1])
    );
  }
  if ("oneOf" in value) {
    return Array.isArray(value.oneOf) && value.oneOf.every((branch) => isTypeExpr(branch));
  }
  if ("object" in value) {
    return (
      isPlainRecord(value.object) &&
      Object.values(value.object).every((member) => isTypeExpr(member)) &&
      (value.optional === undefined ||
        (Array.isArray(value.optional) && value.optional.every((key) => typeof key === "string")))
    );
  }
  return false;
}

function isSig(value: unknown): boolean {
  return (
    isPlainRecord(value) &&
    Array.isArray(value.params) &&
    value.params.every((param) => isTypeExpr(param)) &&
    isTypeExpr(value.returns)
  );
}

function isSlotDecl(value: unknown): boolean {
  return (
    isPlainRecord(value) &&
    "data" in value &&
    value.data !== undefined &&
    (value.code === undefined || isTypeExpr(value.code))
  );
}

function isIfaceDecl(value: unknown): boolean {
  return (
    isPlainRecord(value) &&
    typeof value.name === "string" &&
    isPlainRecord(value.methods) &&
    Object.values(value.methods).every((sig) => isSig(sig)) &&
    (value.fields === undefined ||
      (isPlainRecord(value.fields) &&
        Object.values(value.fields).every((field) => isTypeExpr(field)))) &&
    isPlainRecord(value.slots) &&
    Object.values(value.slots).every((slot) => isSlotDecl(slot))
  );
}

function isIfaceTable(value: unknown): value is IfaceTable {
  return (
    isPlainRecord(value) &&
    isPlainRecord(value.ifaces) &&
    Object.values(value.ifaces).every((decl) => isIfaceDecl(decl)) &&
    isPlainRecord(value.types) &&
    Object.values(value.types).every((def) => def !== undefined)
  );
}

/** Provides this server's generated `ifaces.json` to `WorkbenchService` per module tree. */
@Component()
export class WorkbenchPlatformTableProvider implements WorkbenchPlatformTable {
  private readonly cached: IfaceTable;
  constructor() {
    const raw: { readonly ifaces: typeof table.ifaces; readonly types: typeof table.types } = table;
    if (!isIfaceTable(raw)) {
      throw new Error("Server ifaces.json is missing required ifaces or types tables");
    }
    this.cached = raw;
  }
  table(): IfaceTable {
    return this.cached;
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "WorkbenchesModule.frames",
        prefix: "/workbench-frame",
        auth: "none",
        order: 19,
      },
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
  @Use() private readonly config!: Config;
  @Bind("WorkbenchesModule.frames") frames!: Hono<AppEnv>;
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
    const frames = workbenchFrames(this.workbenches, (c, partition) => {
      const parent = publicOriginOf(c, this.config.trustProxy);
      return { parent, origin: frameOrigin(new URL(parent), partition, this.config) };
    });
    this.frames = frames.assets;
    this.routes = workbenchRoutes({
      openFrame: frames.open,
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
