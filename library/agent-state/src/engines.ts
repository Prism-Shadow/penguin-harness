/**
 * The Git engines a plugin may contribute to the Agent State repository (./repo.ts), and which one
 * records versions now.
 *
 * A contribution to `AgentStateHistoryModule.engines` is `{ id, name }` in the manifest and a
 * `GitEngineSource` bound by the contributor: a function the module calls once per App, handing it
 * a directory under the data root to keep files in (`<root>/cache/<contribution id>/`) and a log
 * line. The answer may take a while (a plugin that probes or fetches its program first), and a
 * source that fails answers with nothing: either way the deployment has no engine from it, and
 * asking for the repository is an error, said with every contribution's reason.
 *
 * Selection order: an administrator's explicit preference (`setPreferred`) wins when ready; under
 * automatic selection, `agent-state-gix` is preferred when ready, otherwise the first ready
 * contribution in contribution order.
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
  type Opaque,
} from "@prismshadow/penguin-core/kernel";
import type { GitEngine, GitEngineSource } from "@prismshadow/penguin-core/plugin";
import type { Paths } from "@prismshadow/penguin-library-http/host-ports";
import type { Log } from "@prismshadow/penguin-library-log";
import type { Clock } from "@prismshadow/penguin-library-sys";

import { AgentStateRepo, agentStateRepoDir } from "./repo.js";
export const DEFAULT_PREFERRED_ENGINE = "agent-state-gix";
export type VersionStore = Pick<
  AgentStateRepo,
  "commitPath" | "removePath" | "history" | "extractAt" | "filesAt"
>;

@Interface()
export abstract class AgentStateHistory {
  abstract open(agentDir: string): Opaque<"VersionStore", VersionStore>;
}

export interface AgentStateEnginesSlots {
  /** One engine: its name here, its source bound by the contributor. */
  engines: Slot<{ name: string }, GitEngineSource>;
}

/** Live snapshot of contributed Agent State engines, shown on the Settings page. */
export interface AgentStateEngineStatus {
  preferred: string | null;
  active: { name: string; label: string } | null;
  ready: Array<{ name: string; label: string }>;
  failed: Array<{ name: string; reason: string }>;
  pending: string[];
}

/** Which engine records Agent State versions (published under the stable `penguin#AgentStateEngines` key). */
@Interface()
export abstract class AgentStateEngines {
  /**
   * The active ready engine. An error when none is — no contribution, one that failed, or one
   * that has not answered yet: nothing records versions without it.
   */
  abstract current(): GitEngine;
  /** Sets the preferred engine contribution name (`null` or `"auto"` for automatic selection). */
  abstract setPreferred(engine: string | null): void;
  /** Live status of all contributed engines for the Settings UI. */
  abstract status(): AgentStateEngineStatus;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class EngineChoice implements AgentStateEngines {
  private readonly ready = new Map<string, GitEngine>();
  /** Why a contribution has no engine, said again if asking for the repository is an error. */
  private readonly without = new Map<string, string>();
  private readonly names = new Map<string, string>();
  private readonly order: string[] = [];
  private preferred: string | null = null;

  constructor(
    contributions: ReadonlyArray<{ id: string; name: string; source: GitEngineSource }>,
    opts: { root: string; log: (line: string) => void },
  ) {
    for (const { id, name, source } of contributions) {
      this.order.push(id);
      this.names.set(id, name);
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
          if (typeof (engine as Partial<GitEngine>).open !== "function") {
            this.without.set(id, "incompatible engine (missing open())");
            say("incompatible engine (missing open())");
            return;
          }
          this.ready.set(id, engine);
          say(`${engine.name} records Agent State versions`);
        },
        (err: unknown) => {
          this.without.set(id, `failed (${messageOf(err)})`);
          say(`failed (${messageOf(err)})`);
        },
      );
    }
  }

  setPreferred(engine: string | null): void {
    this.preferred = engine === null || engine === "" || engine === "auto" ? null : engine;
  }

  private pickActive(): { id: string; name: string; engine: GitEngine } | null {
    const target = this.preferred ?? DEFAULT_PREFERRED_ENGINE;
    for (const id of this.order) {
      const engine = this.ready.get(id);
      if (engine !== undefined && this.names.get(id) === target) {
        return { id, name: target, engine };
      }
    }
    for (const id of this.order) {
      const engine = this.ready.get(id);
      if (engine !== undefined) {
        return { id, name: this.names.get(id) ?? id, engine };
      }
    }
    return null;
  }

  current(): GitEngine {
    const picked = this.pickActive();
    if (picked !== null) return picked.engine;
    const why =
      this.order
        .map((id) => `${id} ${this.without.get(id) ?? "has not answered yet"}`)
        .join(", ") || "none contributed";
    throw new Error(`no Agent State engine is ready (${why})`);
  }

  status(): AgentStateEngineStatus {
    const picked = this.pickActive();
    const ready: Array<{ name: string; label: string }> = [];
    const failed: Array<{ name: string; reason: string }> = [];
    const pending: string[] = [];
    for (const id of this.order) {
      const name = this.names.get(id) ?? id;
      const engine = this.ready.get(id);
      if (engine !== undefined) {
        ready.push({ name, label: engine.name });
      } else {
        const reason = this.without.get(id);
        if (reason !== undefined) failed.push({ name, reason });
        else pending.push(name);
      }
    }
    return {
      preferred: this.preferred,
      active: picked ? { name: picked.name, label: picked.engine.name } : null,
      ready,
      failed,
      pending,
    };
  }
}

@Module()
export class AgentStateHistoryModule {
  @Use() private readonly paths!: Paths;
  @Use() private readonly log!: Log;
  @Use() private readonly clock!: Clock;
  @Provide() history!: AgentStateHistory;
  @Provide() engines!: AgentStateEngines;

  setup({ contributions }: ClassCtx) {
    const engines = new EngineChoice(
      (contributions.engines ?? []).map((c) => ({
        id: c.id,
        name: c.data.name as string,
        source: c.code as GitEngineSource,
      })),
      { root: this.paths.root, log: (line) => this.log.info(line) },
    );
    this.engines = engines;
    this.history = {
      open: (dir) =>
        new AgentStateRepo({
          gitdir: agentStateRepoDir(dir),
          clock: this.clock,
          log: (line) => this.log.info(line),
          engine: engines.current(),
        }),
    };
  }
}
