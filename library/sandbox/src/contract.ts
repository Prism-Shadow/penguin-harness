/**
 * The sandbox domain's ports to the harness's assembly: the settings machinery's PluginConfig
 * surface as the settings card reads it, the plugin host as the module and the status
 * contributor read it, the table resolver and the backend defaults the server binds, and the
 * status report's own DTO shapes. The package defines the shapes so it never imports the
 * server or the plugin machinery; the server's import paths bind the two callbacks (see the
 * barrels in packages/server/src/sandbox).
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef, Resources } from "@prismshadow/penguin-core/kernel";
import type { SandboxConfigNotice, SandboxConfiguration, SandboxTableResolver } from "./policy.js";
import type { SandboxConfigUnavailable, SandboxStatusCheck } from "./status.js";

/**
 * The settings machinery's config surface, as far as the sandbox's settings card reads it (the
 * server's `PluginConfig` satisfies this structurally). Its own interface key — a bare
 * `@Interface()`, so the generator derives it from this package — is what keeps the move
 * harmless: the plugin machinery's own `PluginConfig` declaration already claims its key
 * (`@prismshadow/penguin-server#PluginConfig`), and two declarations of one key are refused.
 * Nothing provides this port by name either, so boot wires the field to whatever visible
 * provider has the shape — the same PluginConfigModule instance the pinned key reached.
 */
@Interface()
export abstract class SandboxPluginConfig {
  /** The stored values merged onto the declared defaults; `{}` for a name no group answers to. */
  abstract get(name: string): Record<string, unknown>;
  /** Fires with the new document after every save of `name`; returns the unsubscribe. */
  abstract watch(name: string, cb: (values: Record<string, unknown>) => void): () => void;
  /** Whether anything was ever saved under `name` — what tells a default from a choice. */
  abstract saved(name: string): boolean;
  /** The configuration `name` was declared with (what `resolveTable` reads a table by); undefined for none. */
  abstract schema(name: string): SandboxConfiguration | undefined;
}

/** One loaded plugin, as far as the sandbox reads it: its package specifier and its nodes. */
export interface SandboxLoadedPlugin {
  specifier: string;
  /** Nodes the plugin adds under the root. */
  modules: readonly ModuleDef[];
  /** Nodes the plugin stands in for, by the replaced node's name. */
  replaces: readonly ModuleDef[];
}

/** The plugins this process loaded, by specifier — what the sandbox names backends' pages by. */
export interface SandboxPluginHost {
  entries(): ReadonlyMap<string, SandboxLoadedPlugin>;
}

/** What the runtime parks under the registry key, as far as recognizing it needs. */
type ClaimedHost = {
  modules?(): readonly ModuleDef[];
  replacements?(): ReadonlyMap<string, ModuleDef>;
  entries?(): ReadonlyMap<string, SandboxLoadedPlugin>;
};

/** Registry key of the loaded plugin host: the same entry the platform's runtime parks it under. */
export const SANDBOX_PLUGINS_RESOURCE_ID = "platform.plugins";

/**
 * The plugin host the runtime loaded (see the platform's loader), or an empty one — the honest
 * reading of "this runtime knows nothing about plugins". CLAIMED, not imported: a pushed bundle
 * is compiled standalone, so a module-level host inside it would be a second, empty one and
 * every configured plugin would go missing on the first hot push.
 *
 * A runtime older than the contract publishes a host of another shape (one without
 * replacements). A pushed platform must still boot on it, so an unrecognized host reads as
 * "no plugins": what it registered belongs to a generation this platform cannot honor, and the
 * seam says so rather than crashing.
 */
export function sandboxPluginHostFrom(resources: Resources): SandboxPluginHost {
  const claimed = resources.claim<ClaimedHost | null>(SANDBOX_PLUGINS_RESOURCE_ID);
  if (claimed === null || claimed === undefined || typeof claimed.modules !== "function") {
    return { entries: () => new Map<string, SandboxLoadedPlugin>() };
  }
  if (typeof claimed.replacements !== "function") {
    const plugins = new Map<string, SandboxLoadedPlugin>();
    for (const m of claimed.modules()) {
      plugins.set(m.manifest.name, { specifier: m.manifest.name, modules: [m], replaces: [] });
    }
    return { entries: () => plugins };
  }
  if (typeof claimed.entries !== "function") {
    return { entries: () => new Map<string, SandboxLoadedPlugin>() };
  }
  // The generation's own host: its entries are what the walks read, asked per read. Bound, not
  // detached — the host's own entries() reads its instance state, and a bare reference would
  // drop the receiver and find nothing there.
  const generationEntries = claimed.entries.bind(claimed);
  return { entries: () => generationEntries() };
}

/**
 * The package (its specifier) of the loaded plugin that adds `module` to the tree — one of its
 * modules or stand-ins, or a child of one — or undefined for a module of the host's own. What a
 * backend registered by a plugin is said to belong to.
 */
export function sandboxPluginPackageOf(
  host: SandboxPluginHost,
  module: string,
): string | undefined {
  const declares = (def: ModuleDef): boolean =>
    def.manifest.name === module || (def.children ?? []).some(declares);
  for (const plugin of host.entries().values()) {
    if ([...plugin.modules, ...plugin.replaces].some(declares)) return plugin.specifier;
  }
  return undefined;
}

/**
 * A loaded plugin's display name, from its card (`PluginLibraryModule.cards`, which any of its
 * modules may contribute): what a page that names another plugin calls it. Undefined when the
 * package is not loaded or carries no titled card.
 */
export function sandboxPluginTitleOf(
  host: SandboxPluginHost,
  specifier: string,
): { title: string; titleZh?: string } | undefined {
  const plugin = host.entries().get(specifier);
  if (plugin === undefined) return undefined;
  const walk = (def: ModuleDef): { title: string; titleZh?: string } | undefined => {
    for (const card of def.manifest.contributes["PluginLibraryModule.cards"] ?? []) {
      if (typeof card.title === "string") {
        return {
          title: card.title,
          ...(typeof card.titleZh === "string" ? { titleZh: card.titleZh } : {}),
        };
      }
    }
    for (const child of def.children ?? []) {
      const found = walk(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  for (const def of [...plugin.modules, ...plugin.replaces]) {
    const found = walk(def);
    if (found !== undefined) return found;
  }
  return undefined;
}

let tableResolver: SandboxTableResolver | null = null;

/** Binds the settings machinery's table resolver; the server's sandbox import paths call this. */
export function bindSandboxTableResolver(next: SandboxTableResolver): void {
  tableResolver = next;
}

/** The bound table resolver; throws when nothing bound it (a server import path always has). */
export function sandboxTableResolver(): SandboxTableResolver {
  if (tableResolver === null) {
    throw new Error(
      "the sandbox table resolver is not bound: import the server's sandbox settings path first",
    );
  }
  return tableResolver;
}

let backendDefaults: ((platform: string) => string[]) | null = null;

/**
 * Binds the backend defaults for a platform (the embedded plugin index's `sandboxDefaultFor`
 * rows); the server's sandbox import paths call this.
 */
export function bindSandboxBackendDefaults(next: (platform: string) => string[]): void {
  backendDefaults = next;
}

/** The bound backend defaults; throws when nothing bound it (a server import path always has). */
export function sandboxBackendDefaultsFor(platform: string): string[] {
  if (backendDefaults === null) {
    throw new Error(
      "the sandbox backend defaults are not bound: import the server's sandbox settings path first",
    );
  }
  return backendDefaults(platform);
}

/** One button under a settings group: what it is called, and what pressing it will do. */
export interface SandboxConfigAction {
  id: string;
  title: string;
  titleZh?: string;
  /** What pressing it will do, shown beside the button — a person consents to what they read. */
  description?: string;
  descriptionZh?: string;
}

/** What an action reports: whether it did what it said, and what to tell the person. */
export interface SandboxConfigActionResult {
  ok: boolean;
  message: string;
  messageZh?: string;
}

/** The card's status report: one row per registered backend, plus the re-check action's id. */
export interface SandboxStatusReport {
  /** Every precondition, in display order. */
  checks?: SandboxStatusCheck[];
  /** The action that checks everything again: drawn at the checks' heading and run without asking. */
  recheck?: string;
}

/** Whether a backend that applies to this machine is installed, and this OS's default ones. */
export interface SandboxConfigBackend {
  /** A backend for this OS is installed: loaded, or installed and failing its check. */
  installed: boolean;
  /** The npm packages this OS defaults to, installed together; absent when none is declared. */
  recommended?: string[];
}

/**
 * A settings group's live status, as the sandbox's card contributes it — the harness's status
 * shape with this package's types: the document and its declaration cross as
 * `SandboxConfiguration` (a structural subset the declaration passes for as it is), and the
 * notices, checks and unavailable options are the shapes ./policy.ts and ./status.ts declare.
 */
export interface SandboxSettingsGroupStatus {
  /**
   * The live notices, asked per read. `stored` and `configuration` are the group's document
   * whole and its declaration, as `derive` gets them, for a notice about what is stored.
   */
  notices(
    stored: Record<string, unknown>,
    configuration: SandboxConfiguration,
  ): SandboxConfigNotice[];
  /**
   * After a save of this group or of one drawn inside its card: does what that save sets in
   * motion beyond the group's own watchers, and resolves once it has settled.
   */
  saved?(): Promise<void>;
  /** What this group offers to do, drawn as buttons beneath its notices. */
  actions?(): SandboxConfigAction[];
  /** The group's status in the plugin page's shape — asked per read, like the notices. */
  report?(): SandboxStatusReport | undefined;
  /** Enum options this machine cannot honour right now: drawn greyed out, and a save is refused. */
  unavailable?(): SandboxConfigUnavailable[];
  /** Explains a known action that the card no longer offers, without executing it. */
  unavailableAction?(
    action: string,
  ): Pick<SandboxConfigActionResult, "message" | "messageZh"> | undefined;
  /** Runs one, by its id. Told what happened, in words the page shows as they are. */
  run?(action: string): Promise<SandboxConfigActionResult>;
  /**
   * The values the page reads, with what the group derives for a document saved before one of
   * its fields existed (the sandbox's `enabled`, read off its old mode). Read-side only: the
   * document on disk is never rewritten.
   */
  derive?(
    values: Record<string, unknown>,
    stored: Record<string, unknown>,
    configuration: SandboxConfiguration,
  ): Record<string, unknown>;
  /** For a group a backend plugin enforces: whether one for this OS is installed, and the default. */
  backend?(): SandboxConfigBackend;
  /**
   * Completes a save of this group before it is validated and stored: what every save must
   * write besides the fields the page changed.
   */
  saving?(
    update: Record<string, unknown>,
    current: Record<string, unknown>,
  ): Record<string, unknown>;
}
