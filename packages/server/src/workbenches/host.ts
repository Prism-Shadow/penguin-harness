import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { WorkbenchManifestForwarder } from "@prismshadow/penguin-library-workbench/full";
import table from "../ifaces.json" with { type: "json" };
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { WorkbenchPlatformTable } from "@prismshadow/penguin-library-workbench/ports";
import { forwardToMachine } from "@prismshadow/penguin-library-machine/proxy";
import { MachineSocketRelay } from "@prismshadow/penguin-library-machine/socket-relay";
import type { Machines } from "../machines/service.js";
import type {
  AppCenterLayoutResponse,
  AppCenterResponse,
  WorkbenchAppCenterResponse,
  WorkbenchArchiveInstallResponse,
  WorkbenchesResponse,
  WorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse,
} from "../api/types.js";

import type {
  AppCenterLayoutResponse as LibAppCenterLayoutResponse,
  AppCenterResponse as LibAppCenterResponse,
  WorkbenchAppCenterResponse as LibWorkbenchAppCenterResponse,
  WorkbenchArchiveInstallResponse as LibWorkbenchArchiveInstallResponse,
  WorkbenchesResponse as LibWorkbenchesResponse,
  WorkbenchSidebarResponse as LibWorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse as LibWorkbenchSidebarSetResponse,
} from "@prismshadow/penguin-library-workbench/api-types";

@Component()
export class MachineManifestForwarder implements WorkbenchManifestForwarder {
  @Use() private readonly machines!: Machines;
  /** One manifest request to a remote machine's identical auth-less gate: the machine proxy's
   * forward (this server's admin session on that machine, cookies dropped) answering the
   * manifest's JSON body verbatim — null when there is no live forward to the machine (the
   * gate answers 503, the proxy's own answer for it). The query's `machine` parameter is not
   * forwarded: on THAT server the request is a local one.
   */
  async forwardManifest(
    projectId: string,
    agentId: string,
    machineId: string,
    id: string,
    tabKey: string | undefined,
  ): Promise<Response | null> {
    const target = await this.machines.proxyTarget(machineId).catch(() => null);
    if (target === null) return null;
    const remotePath =
      `/api/projects/${encodeURIComponent(projectId)}` +
      `/agents/${encodeURIComponent(agentId)}` +
      `/workbenches/${encodeURIComponent(id)}` +
      (tabKey === undefined ? "" : `/tabs/${encodeURIComponent(tabKey)}`) +
      "/manifest.webmanifest";
    const request = new Request(`http://localhost${remotePath}`, { method: "GET" });
    return forwardToMachine(
      request,
      { machineId, remotePath },
      target,
      // No stream can be asked here (a manifest is a JSON GET), so a fresh relay stands in —
      // the shared one lives with the machines service, which this read does not reach.
      new MachineSocketRelay((line) => console.log(line)),
    );
  }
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
