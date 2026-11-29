/**
 * The Git engines a plugin may contribute to the Agent State repository (./repo.ts), and which one
 * records versions now.
 *
 * A contribution to `AgentStateHistoryModule.engines` is `{ id, name }` in the manifest and a
 * `GitEngineSource` bound by the contributor: a function the module calls once per App, handing it
 * a directory under the data root to keep files in (`<root>/cache/<contribution id>/`) and a log
 * line. The answer may take a while (a plugin that probes or fetches its program first), and a
 * source that fails answers with nothing: either way the deployment has no engine from it, and
 * asking for the repository is an error, said with every contribution's reason. The first
 * contribution that is ready wins, in contribution order.
 *
 * A node of the tree rather than a module singleton, like every other plugin floor: a hot swap
 * that removes the plugin builds an App without its contribution, and the engine goes with it.
 */
import path from "node:path";
import {
  Interface,
  Module,
  Provide,
  Use,
  type ClassCtx,
  type Slot,
} from "@prismshadow/penguin-core/kernel";
import { pathToFileURL } from "node:url";
import type { GitEngine, GitEngineSource } from "@prismshadow/penguin-core/plugin";
import type { Log, Paths } from "../hmr/capabilities.js";
import { committedAssetsDir, pluginBases, resolvePluginPackage } from "../plugin/loader.js";

export interface AgentStateEnginesSlots {
  /** One engine: its name here, its source bound by the contributor. */
  engines: Slot<{ name: string }, GitEngineSource>;
}

/** Which engine records Agent State versions. */
@Interface()
export abstract class AgentStateEngines {
  /**
   * The first contributed engine that is ready. An error when none is — no contribution, one
   * that failed, or one that has not answered yet: nothing records versions without it.
   */
  abstract current(): GitEngine;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const engineReadyListeners = new WeakMap<AgentStateEngines, Set<() => void>>();

/** Subscribes to engine readiness transitions so early boots can record their first revision (R7 Minor #15). */
export function onAgentStateEngineReady(
  engines: AgentStateEngines,
  listener: () => void,
): () => void {
  let set = engineReadyListeners.get(engines);
  if (!set) {
    set = new Set();
    engineReadyListeners.set(engines, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export class EngineChoice implements AgentStateEngines {
  private readonly ready = new Map<string, GitEngine>();
  /** Why a contribution has no engine, said again if asking for the repository is an error. */
  private readonly without = new Map<string, string>();
  private readonly order: string[] = [];

  private markReady(id: string, engine: GitEngine): void {
    this.ready.set(id, engine);
    const set = engineReadyListeners.get(this);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener();
      } catch {
        // isolate individual readiness listeners
      }
    }
  }

  constructor(
    contributions: ReadonlyArray<{ id: string; name: string; source: GitEngineSource }>,
    opts: { root: string; assetsDir?: string | null; log: (line: string) => void },
  ) {
    for (const { id, name, source } of contributions) {
      this.order.push(id);
      const say = (line: string) => opts.log(`[agent-state] ${name}: ${line}`);
      let answer: ReturnType<GitEngineSource>;
      try {
        answer = source({
          cacheDir: path.join(opts.root, "cache", id),
          log: (line) => opts.log(line),
        });
      } catch (err) {
        this.without.set(id, `not started (${messageOf(err)})`);
        say(`not started (${messageOf(err)})`);
        continue;
      }
      void Promise.resolve(answer).then(
        (engine) => {
          if (engine === null || engine === undefined) {
            this.without.set(id, "answered without an engine");
            say("answered without an engine");
            return;
          }
          if (typeof engine.open !== "function") {
            // If an active data-root copy of `@penguinharness/agent-state-git` predates the
            // unified `GitEngine.open()` contract, fall back to the compatible bundled copy
            // (preserving explicit administrator declines because declined plugins are absent
            // from `contributions`, R6 Major #16).
            void this.tryBundledFallback(id, name, opts)
              .then((fallback) => {
                if (fallback !== null) {
                  this.markReady(id, fallback);
                  say(`installed override lacked GitEngine.open; using bundled ${fallback.name}`);
                } else {
                  this.without.set(id, "incompatible engine (missing GitEngine.open)");
                  say("incompatible engine (missing GitEngine.open)");
                }
              })
              .catch((fbErr: unknown) => {
                this.without.set(
                  id,
                  `incompatible engine (missing GitEngine.open; bundled fallback failed: ${messageOf(fbErr)})`,
                );
                say(
                  `incompatible engine (missing GitEngine.open; bundled fallback failed: ${messageOf(fbErr)})`,
                );
              });
            return;
          }
          this.markReady(id, engine);
          say(`${engine.name} records Agent State versions`);
        },
        (err: unknown) => {
          this.without.set(id, `failed (${messageOf(err)})`);
          say(`failed (${messageOf(err)})`);
        },
      );
    }
  }

  private async tryBundledFallback(
    id: string,
    name: string,
    opts: { root: string; assetsDir?: string | null; log: (line: string) => void },
  ): Promise<GitEngine | null> {
    if (id !== "agent-state-git.engine" && name !== "agent-state-git") return null;
    const assetsDir =
      opts.assetsDir !== undefined
        ? opts.assetsDir
        : await committedAssetsDir(opts.root).catch(() => null);
    const builtinBases = pluginBases(undefined, assetsDir).filter((b) => b.builtin);
    const found = resolvePluginPackage("@penguinharness/agent-state-git", builtinBases);
    if (found === null) return null;
    const pkgEntry = path.join(found.dir, "dist", "index.js");
    const mod = (await import(pathToFileURL(pkgEntry).href)) as {
      openGitEngine?: GitEngineSource;
    };
    if (typeof mod.openGitEngine !== "function") return null;
    const engine = await mod.openGitEngine({
      cacheDir: path.join(opts.root, "cache", id),
      log: (line) => opts.log(line),
    });
    return engine && typeof engine.open === "function" ? engine : null;
  }

  current(): GitEngine {
    for (const id of this.order) {
      const engine = this.ready.get(id);
      if (engine !== undefined) return engine;
    }
    const why =
      this.order
        .map((id) => `${id} ${this.without.get(id) ?? "has not answered yet"}`)
        .join(", ") || "none contributed";
    throw new Error(`no Agent State engine is ready (${why})`);
  }
}

@Module()
export class AgentStateHistoryModule {
  @Use() private readonly paths!: Paths;
  @Use() private readonly log!: Log;
  @Provide() engines!: AgentStateEngines;

  setup({ contributions }: ClassCtx) {
    this.engines = new EngineChoice(
      (contributions.engines ?? []).map((c) => ({
        id: c.id,
        name: c.data.name as string,
        source: c.code as GitEngineSource,
      })),
      { root: this.paths.root, log: (line) => this.log.line(line) },
    );
  }
}
