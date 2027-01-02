/**
 * A module's manifest: its static description, as a JSON file that is read and checked
 * WITHOUT executing the module — the same split VS Code makes between package.json's
 * `contributes` and the plugin's code.
 *
 *   {
 *     "name": "agents",
 *     "requires": { "projects": { "iface": "ProjectsNeeded", "from": "projects" } },
 *     "provides": { "agents": "Agents" },
 *     "contributes": { "http.routes": [{ "id": "agents.routes", "prefix": "/api/…", "auth": "user" }] },
 *     "context": { "version": 1, "schema": "{ collapsed?: string[] }" },
 *     "children": ["vault", { "keyed": "workbenches" }]
 *   }
 *
 * - `provides`: alias → an interface class this module declares, keyed
 *   `<name>#<Export>` in the bundle's iface table.
 * - `requires`: alias → the SHAPE needed (an interface class the consumer declares —
 *   the Go habit of declaring the interface where it is consumed — or `<pkg>#<Export>`,
 *   copied into this bundle's table at build) and `from`, the module WIRED to provide
 *   it. Satisfaction is structural; `from` only says whose implementation.
 * - `contributes`: `<module>.<slot>` → entries, each with a unique `id`. Pure data.
 * - `context`: the parked state's version and schema; migrations are code and live on
 *   the module implementation.
 */
import type { Json, JsonObject } from "./json.js";
import { isJsonObject } from "./json.js";

/** One dependency entry in a {@link Manifest}'s `requires` map, naming the required interface and optional provider module. */
export interface Requirement {
  readonly iface: string;
  readonly from?: string;
}

/** Serializable context version and optional arktype schema declared by a {@link Manifest}. */
export interface ContextDecl {
  readonly version: number;
  /** An arktype definition; absent = opaque (anything parks). */
  readonly schema?: Json;
}

/** Reference to a static child module by name or a keyed collection of child modules. */
export type ChildRef = string | { readonly keyed: string };

/** Pure-data module manifest declaring requirements, provided interfaces, contribution slots, children, and parked context. */
export interface Manifest {
  readonly name: string;
  readonly requires: Readonly<Record<string, Requirement>>;
  readonly provides: Readonly<Record<string, string>>;
  readonly contributes: Readonly<
    Record<string, ReadonlyArray<{ readonly id: string } & JsonObject>>
  >;
  readonly context?: ContextDecl;
  readonly children: ReadonlyArray<ChildRef>;
  /**
   * Aliases in `provides` that are FORWARDED from a child: the module exports what one of
   * its children provides under that interface, so the subtree's other provisions stay
   * private to it. Resolved at boot to the child declaring the interface (else the one
   * child whose provision satisfies it).
   */
  readonly exports?: ReadonlyArray<string>;
  /** What the class was declared as: a component exports itself, a module exports others. Informational. */
  readonly kind?: "module" | "component";
}

function fail(where: string, detail: string): never {
  throw new Error(`${where}: ${detail}`);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

/**
 * Strict parse of a manifest document; throws on failure. An empty
 * `requires`, `provides`, `contributes` or `children` may be left out of the document — a
 * plugin that only contributes writes its name and its contributions — and reads as empty.
 */
export function parseManifest(doc: unknown, where = "manifest"): Manifest {
  if (!isJsonObject(doc as Json)) fail(where, "must be an object");
  const obj = doc as Record<string, unknown>;
  if (!isNonEmptyString(obj.name)) fail(where, "name must be a non-empty string");

  if (obj.requires !== undefined) {
    if (!isJsonObject(obj.requires as Json)) fail(where, "requires must be an object");
    for (const [alias, req] of Object.entries(obj.requires as Record<string, unknown>)) {
      if (!isJsonObject(req as Json)) fail(where, `requires.${alias} must be an object`);
      const r = req as Record<string, unknown>;
      if (!isNonEmptyString(r.iface)) {
        fail(where, `requires.${alias}.iface must be a non-empty string`);
      }
      if (r.from !== undefined && !isNonEmptyString(r.from)) {
        fail(where, `requires.${alias}.from must be a non-empty string`);
      }
    }
  }

  if (obj.provides !== undefined) {
    if (!isJsonObject(obj.provides as Json)) fail(where, "provides must be an object");
    for (const [alias, ref] of Object.entries(obj.provides as Record<string, unknown>)) {
      if (!isNonEmptyString(ref)) fail(where, `provides.${alias} must be a non-empty string`);
    }
  }

  if (obj.contributes !== undefined) {
    if (!isJsonObject(obj.contributes as Json)) fail(where, "contributes must be an object");
    for (const [slot, entries] of Object.entries(obj.contributes as Record<string, unknown>)) {
      if (!Array.isArray(entries)) fail(where, `contributes.${slot} must be an array`);
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (
          !isJsonObject(entry as Json) ||
          !isNonEmptyString((entry as Record<string, unknown>).id)
        ) {
          fail(where, `contributes.${slot}[${i}].id must be a non-empty string`);
        }
      }
    }
  }

  if (obj.context !== undefined) {
    if (!isJsonObject(obj.context as Json)) fail(where, "context must be an object");
    const ctx = obj.context as Record<string, unknown>;
    if (typeof ctx.version !== "number" || !Number.isInteger(ctx.version) || ctx.version < 1) {
      fail(where, "context.version must be an integer >= 1");
    }
  }

  if (obj.children !== undefined) {
    if (!Array.isArray(obj.children)) fail(where, "children must be an array");
    for (let i = 0; i < obj.children.length; i++) {
      const child = obj.children[i];
      if (typeof child === "string") continue;
      if (
        isJsonObject(child as Json) &&
        typeof (child as Record<string, unknown>).keyed === "string"
      ) {
        continue;
      }
      fail(where, `children[${i}] must be a string or { keyed: string }`);
    }
  }

  if (obj.exports !== undefined) {
    if (!Array.isArray(obj.exports) || !obj.exports.every((e) => typeof e === "string")) {
      fail(where, "exports must be an array of strings");
    }
  }

  if (obj.kind !== undefined && obj.kind !== "module" && obj.kind !== "component") {
    fail(where, "kind must be 'module' or 'component'");
  }

  return {
    ...obj,
    requires: (obj.requires as Manifest["requires"]) ?? {},
    provides: (obj.provides as Manifest["provides"]) ?? {},
    contributes: (obj.contributes as Manifest["contributes"]) ?? {},
    children: (obj.children as Manifest["children"]) ?? [],
  } as unknown as Manifest;
}

/** The iface-table key a manifest reference resolves to. */
export function ifaceKey(moduleName: string, ref: string): string {
  return ref.includes("#") ? ref : `${moduleName}#${ref}`;
}

/**
 * Human demangled display form of a wire key (`<namespace>#<Name>`):
 * - `penguin#Db` → `penguin::Db`
 * - `penguin.server#ProjectMachines` → `penguin::server::ProjectMachines`
 * - `@acme/git#Repo` → `@acme/git::Repo`
 */
export function formatIfaceKey(key: string): string {
  const hash = key.indexOf("#");
  if (hash <= 0 || hash === key.length - 1) return key;
  const ns = key.slice(0, hash);
  const displayNs = ns === "penguin.server" ? "penguin::server" : ns;
  return `${displayNs}::${key.slice(hash + 1)}`;
}

/** `<module>.<slot>` → its two halves. */
export function splitSlotKey(key: string): { module: string; slot: string } | null {
  const at = key.lastIndexOf(".");
  if (at <= 0 || at === key.length - 1) return null;
  return { module: key.slice(0, at), slot: key.slice(at + 1) };
}
