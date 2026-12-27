/** Shared Workbench activation. Package I/O and state persistence belong to the host. */
import {
  bootModules,
  parseManifest,
  type IfaceDecl,
  type IfaceTable,
  type Manifest,
  type ModuleDef,
  type ModuleTree,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import type { WorkbenchHostContext, WorkbenchOpenOptions, WorkbenchPage } from "./page.js";
import type { PageSource } from "@prismshadow/amsp/records";
import type { WorkbenchHost, WorkbenchMain } from "./mechanism.js";
import { normalizeLegacyWorkbenchManifest } from "./workbench-compat.js";

const HOST_MODULE = "Host";
const ROOT_MODULE = "Workbench";
const HOST_IFACE = "penguin#WorkbenchHost";
const MAIN_IFACE = "penguin#WorkbenchMain";
const WEB_MODULE = "WebModule";
const WEB_IFACE = "penguin.server#WebShell";
const OPEN_WEB_SLOTS = ["sessionTabs"] as const;

/**
 * Builds a minimal `WorkbenchHost` backed by `pageId`, `state.json`, and `log`.
 * Callers supply partial `overrides` only for the host members they support; unprovided
 * Session/Agent/dataDir members throw a clear error when called.
 */
function createMinimalWorkbenchHost(
  ctx: WorkbenchHostContext,
  overrides: Partial<Omit<WorkbenchHost, "pageId">> = {},
): WorkbenchHost {
  const unavailable = (name: string): never => {
    throw new Error(`WorkbenchHost.${name} is not available in this host`);
  };
  return {
    pageId: ctx.pageId,
    listAgents: overrides.listAgents ?? (() => unavailable("listAgents")),
    createSession: overrides.createSession ?? (() => unavailable("createSession")),
    run: overrides.run ?? (() => unavailable("run")),
    sessionStatus: overrides.sessionStatus ?? (() => unavailable("sessionStatus")),
    sessionTitle: overrides.sessionTitle ?? (() => unavailable("sessionTitle")),
    sessionResult: overrides.sessionResult ?? (() => unavailable("sessionResult")),
    subscribe: overrides.subscribe ?? (() => unavailable("subscribe")),
    dataPaths: overrides.dataPaths ?? (() => unavailable("dataPaths")),
    socketPath: overrides.socketPath ?? (() => unavailable("socketPath")),
    getState: overrides.getState ?? (() => ctx.state.get()),
    setState: overrides.setState ?? ((next) => ctx.state.set(next)),
    log: overrides.log ?? ((message) => ctx.log(message)),
  };
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface ParsedPackage {
  main: string | null;
  manifests: Manifest[];
}

export function parseWorkbenchPackage(raw: {
  type?: unknown;
  main?: unknown;
  penguin?: { modules?: unknown };
}): ParsedPackage {
  if (raw.type !== "module") {
    throw new Error('package.json must set "type": "module" (a workbench is an ES module)');
  }
  const list = raw.penguin?.modules;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("package.json#penguin.modules must list at least the `Workbench` module");
  }
  const manifests = list.map((doc, i) => {
    try {
      return normalizeLegacyWorkbenchManifest(parseManifest(doc), HOST_IFACE, MAIN_IFACE);
    } catch (err) {
      throw new Error(`package.json#penguin.modules[${i}]: ${messageOf(err)}`);
    }
  });
  return {
    main: typeof raw.main === "string" && raw.main.trim() !== "" ? raw.main.trim() : null,
    manifests,
  };
}

/** Pairs declared manifests with the ESM module's default export `{ modules }` and injects `pageId`. */
export function workbenchDefs(
  manifests: readonly Manifest[],
  mod: {
    default?: { modules?: Record<string, ModuleDef["create"] | { create: ModuleDef["create"] }> };
  },
  pageId: PageSource,
  opts: { requireMain?: boolean } = {},
): ModuleDef {
  const code = mod.default?.modules;
  if (code === null || typeof code !== "object") {
    throw new Error("the default export must be { modules: { <name>: { create } } }");
  }
  const defs = new Map<string, ModuleDef>();
  for (const manifest of manifests) {
    const found = code[manifest.name];
    const rawCreate = typeof found === "function" ? found : found?.create;
    if (typeof rawCreate !== "function") {
      throw new Error(
        `package.json names module '${manifest.name}' but the default export has no create() for it`,
      );
    }
    const bound = typeof found === "function" ? rawCreate : rawCreate.bind(found);
    defs.set(manifest.name, {
      manifest,
      create: (ctx, context) => bound(Object.assign(ctx, { pageId }), context),
    });
  }
  for (const def of defs.values()) {
    def.children = def.manifest.children.map((ref) => {
      const name = typeof ref === "string" ? ref : ref.keyed;
      const child = defs.get(name);
      if (!child) {
        throw new Error(
          `module '${def.manifest.name}' lists child '${name}', which package.json does not declare`,
        );
      }
      return child;
    });
  }
  const root = defs.get(ROOT_MODULE);
  if (!root) {
    throw new Error(`package.json#penguin.modules must include a module named '${ROOT_MODULE}'`);
  }
  if (
    opts.requireMain &&
    !Object.values(root.manifest.provides).some((ref) => ref === MAIN_IFACE)
  ) {
    throw new Error(`module '${ROOT_MODULE}' must provide "${MAIN_IFACE}"`);
  }
  return root;
}

const noResources: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

/** Published `WorkbenchHost` declaration from the host's interface table. */
export function hostDecl(table: IfaceTable): IfaceDecl {
  const decl = table.ifaces[HOST_IFACE];
  if (!decl) throw new Error(`${HOST_IFACE} is not in ifaces.json (regenerate it)`);
  return decl;
}

/** Published `WebModule` slots opened to workbenches from the host's interface table. */
export function webSlotsDecl(table: IfaceTable): IfaceDecl {
  const decl = table.ifaces[WEB_IFACE];
  if (!decl) throw new Error(`${WEB_IFACE} is not in ifaces.json (regenerate it)`);
  const slots: IfaceDecl["slots"] = {};
  for (const name of OPEN_WEB_SLOTS) {
    const slot = decl.slots[name];
    if (!slot) throw new Error(`${WEB_IFACE} declares no slot '${name}' (regenerate it)`);
    slots[name] = slot;
  }
  return { name: "WorkbenchWebSlots", methods: {}, slots };
}

export async function bootWorkbenchPage(
  root: ModuleDef,
  manifests: readonly Manifest[],
  table: IfaceTable,
  ctx: WorkbenchHostContext,
  revision: string,
  opts: WorkbenchOpenOptions = {},
  resources: Resources | null = null,
  onDispose?: (page: WorkbenchPage) => void,
): Promise<WorkbenchPage> {
  let pageDisposed = false;
  const hostCtx: WorkbenchHostContext = {
    ...ctx,
    isDisposed: () => pageDisposed || ctx.isDisposed(),
    state: {
      get: ctx.state.get,
      async set(value) {
        if (hostCtx.isDisposed()) throw new Error("workbench instance disposed");
        await ctx.state.set(value);
      },
    },
  };
  let tree: ModuleTree;
  try {
    const hostOverrides = opts.createHost ? await opts.createHost(hostCtx) : undefined;
    if (ctx.isDisposed()) throw new Error("workbench service disposed");
    const host = createMinimalWorkbenchHost(hostCtx, hostOverrides);
    tree = await bootModules(root, {
      ifaces: table,
      resources: resources ?? noResources,
      published: {
        ifaces: {
          [HOST_MODULE]: { host: hostDecl(table) },
          [WEB_MODULE]: { web: webSlotsDecl(table) },
        },
        values: { [HOST_MODULE]: { host }, [WEB_MODULE]: { web: {} } },
      },
    });
  } catch (err) {
    pageDisposed = true;
    throw err;
  }
  if (ctx.isDisposed()) {
    pageDisposed = true;
    tree.dispose();
    throw new Error("workbench service disposed");
  }

  let main: WorkbenchMain | null;
  try {
    const mainAlias = Object.entries(root.manifest.provides).find(
      ([, ref]) => ref === MAIN_IFACE,
    )?.[0];
    main = mainAlias === undefined ? null : tree.api<WorkbenchMain>(ROOT_MODULE, mainAlias);
  } catch (err) {
    pageDisposed = true;
    tree.dispose();
    throw err;
  }

  const page: WorkbenchPage = {
    dir: ctx.dir,
    pageId: ctx.pageId,
    revision,
    manifests,
    tree,
    get main() {
      return pageDisposed ? null : main;
    },
    get disposed() {
      return pageDisposed;
    },
    dispose: () => {
      if (pageDisposed) return;
      pageDisposed = true;
      onDispose?.(page);
      tree.dispose();
    },
  };
  return page;
}
