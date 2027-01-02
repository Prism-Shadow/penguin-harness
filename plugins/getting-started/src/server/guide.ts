/**
 * The guide for one account: its steps, which are done, whose the others are, and where each button leads
 * in the Project on screen.
 *
 * A step is computed from its fact until the fact holds; from then on it is kept as done. Each
 * fact is read on its own, so one that cannot be read leaves its step undone and the others
 * unaffected.
 */
import type {
  AgentSkills,
  Settings,
  UiPrefsStore,
  Users,
} from "@prismshadow/penguin-server/plugin";
import type {
  GuideNeed,
  GuidePatch,
  GuideResponse,
  GuideStep,
  GuideStepId,
  GuideTarget,
} from "../types.js";
import {
  appsOf,
  EVOLVE_PLUGIN,
  exampleBenchmark,
  hasMessaging,
  hasSentMessage,
  hasUsableModel,
  latestConversation,
  selfEvolution,
  SUPPORT_PLUGIN,
  wasChanged,
  type AppFact,
  type FactSources,
} from "./facts.js";
import { changeAppPrompt, FIRST_MESSAGE, MAKE_APP } from "./prompts.js";
import { readState, STEP_IDS, writeState, type GuideState } from "./state.js";

/** Small apps that need no key and no setup, the first one not installed being suggested. */
const SUGGESTED_APPS = ["daily-draw", "fridge-keeper", "action-minutes", "reading-desk"];

/** The Skill for building and changing an Agent's apps. */
const APP_SKILL = "penguin-plugin";

/** Server setting: accounts older than this were using the product before the guide came. */
const SINCE_KEY = "gettingStarted.since";

export interface GuideCaller {
  userId: string;
  isAdmin: boolean;
}

export interface GuideDeps extends FactSources {
  projects: { listAll(): ReadonlyArray<{ projectId: string }> };
  prefs: Pick<UiPrefsStore, "get" | "set">;
  settings: Pick<Settings, "get" | "set">;
  users: Pick<Users, "findById">;
  skills: Pick<AgentSkills, "installedSkills">;
  now: () => Date;
  log: (line: string) => void;
}

/** What one reading of the facts found: a step missing here is undone. */
interface Found {
  done: Set<GuideStepId>;
  /** The conversation a self-evolution is going on in. */
  running?: string;
  apps: AppFact[];
}

/** The Self-Evolution Workbench of a Project. */
const workbenchOf = (projectId: string | null, apps: readonly AppFact[]): AppFact | undefined =>
  apps.find((app) => app.projectId === projectId && app.plugin === EVOLVE_PLUGIN);

export class GuideService {
  constructor(private readonly deps: GuideDeps) {}

  /**
   * Remembers when the guide came to this data root. A root that already holds conversations was
   * in use before, so its accounts are not new; on a fresh one nobody is older than the guide.
   */
  markArrival(): void {
    const { settings, projects, sessions, now } = this.deps;
    if (settings.get(SINCE_KEY) !== null) return;
    const used = projects
      .listAll()
      .some(({ projectId }) => sessions.listByProject(projectId).some((row) => row.hasTrace));
    settings.set(SINCE_KEY, used ? now().toISOString() : "");
  }

  async read(
    caller: GuideCaller,
    projectId: string | null,
    options: { steps?: boolean } = {},
  ): Promise<GuideResponse> {
    const { prefs } = this.deps;
    const state = readState(prefs, caller.userId) ?? this.begin(caller.userId);
    if (options.steps !== true && (state.view === "closed" || state.view === "finished")) {
      return { view: state.view, steps: [] };
    }
    const found = await this.look(caller.userId, state);
    return this.answer(caller, projectId, this.keep(caller.userId, found), found);
  }

  async patch(
    caller: GuideCaller,
    projectId: string | null,
    patch: GuidePatch,
  ): Promise<GuideResponse> {
    const { prefs } = this.deps;
    const state = readState(prefs, caller.userId) ?? this.begin(caller.userId);
    if ("view" in patch) state.view = patch.view;
    else state.skipped = [...new Set([...state.skipped, patch.skip])];
    writeState(prefs, caller.userId, state);
    return this.read(caller, projectId, { steps: true });
  }

  /** An account's first request: opened for a newcomer, put away for one who knows the product. */
  private begin(userId: string): GuideState {
    const since = this.deps.settings.get(SINCE_KEY) ?? "";
    const createdAt = this.deps.users.findById(userId)?.createdAt ?? "";
    const known = createdAt < since || hasSentMessage(this.deps, userId);
    const state: GuideState = { view: known ? "closed" : "open", skipped: [], done: {} };
    writeState(this.deps.prefs, userId, state);
    return state;
  }

  /** Reads the facts of the steps not seen done yet. */
  private async look(userId: string, state: GuideState): Promise<Found> {
    const { deps } = this;
    const found: Found = { done: new Set(), apps: [] };
    const step = async (id: GuideStepId, holds: () => boolean | Promise<boolean>) => {
      if (state.done[id] !== undefined) return;
      try {
        if (await holds()) found.done.add(id);
      } catch (err) {
        deps.log(`${id} could not be told: ${(err as Error).message}`);
      }
    };
    if ((["evolve", "app", "customise"] as const).some((id) => state.done[id] === undefined)) {
      try {
        found.apps = await appsOf(deps, userId);
      } catch (err) {
        deps.log(`the apps could not be listed: ${(err as Error).message}`);
      }
    }
    await step("model", () => hasUsableModel(deps, userId));
    await step("message", () => hasSentMessage(deps, userId));
    await step("evolve", async () => {
      const { done, running } = await selfEvolution(deps, userId, found.apps);
      if (running !== undefined) found.running = running;
      return done;
    });
    await step("app", () => found.apps.some((app) => app.origin === "installed"));
    await step("customise", async () => {
      if (found.apps.some((app) => app.origin === "made")) return true;
      for (const app of found.apps) if (await wasChanged(deps, app)) return true;
      return false;
    });
    await step("messaging", () => hasMessaging(deps, userId));
    return found;
  }

  /** Keeps what was found, over the state as it stands now (the user may have acted meanwhile). */
  private keep(userId: string, found: Found): GuideState {
    const { prefs, now } = this.deps;
    const state = readState(prefs, userId) ?? { view: "open", skipped: [], done: {} };
    const fresh = [...found.done].filter((id) => state.done[id] === undefined);
    if (fresh.length === 0) return state;
    for (const id of fresh) state.done[id] = now().toISOString();
    writeState(prefs, userId, state);
    return state;
  }

  private async answer(
    caller: GuideCaller,
    projectId: string | null,
    state: GuideState,
    found: Found,
  ): Promise<GuideResponse> {
    const here =
      projectId !== null && this.deps.access.find(caller.userId, projectId) !== null
        ? projectId
        : null;
    const steps: GuideStep[] = [];
    for (const id of STEP_IDS) {
      if (state.done[id] !== undefined) {
        steps.push({ id, state: "done" });
        continue;
      }
      if (id === "evolve" && found.running !== undefined) {
        steps.push({ id, state: "running", target: { sessionId: found.running } });
        continue;
      }
      if (id === "evolve" && !this.canEvolve(here, found.apps)) continue;
      const needs = here === null ? undefined : this.needs(id, caller, here);
      const target =
        here === null || needs !== undefined
          ? undefined
          : await this.target(id, caller, here, found.apps);
      steps.push({
        id,
        state: state.skipped.includes(id) ? "skipped" : "todo",
        ...(target !== undefined ? { target } : {}),
        ...(needs !== undefined ? { needs } : {}),
      });
    }
    return { view: state.view, steps };
  }

  /** Whether this product has self-evolution to lead to: on an Agent here, or to be installed. */
  private canEvolve(here: string | null, apps: readonly AppFact[]): boolean {
    return (
      workbenchOf(here, apps) !== undefined || this.deps.library.get(EVOLVE_PLUGIN) !== undefined
    );
  }

  /** Who has to act before the account can take the step; the step stays in the list and says so. */
  private needs(id: GuideStepId, caller: GuideCaller, here: string): GuideNeed | undefined {
    switch (id) {
      case "model":
      case "messaging":
        return this.deps.access.find(caller.userId, here)?.role === "owner" ? undefined : "owner";
      case "app":
        // Fetching from the market takes an administrator; what the library holds, anyone installs.
        return caller.isAdmin || this.installableHere().length > 0 ? undefined : "admin";
      default:
        return undefined;
    }
  }

  /** The app plugins the library holds that no Agent was given by the product. */
  private installableHere(): string[] {
    const given = new Set(this.deps.library.preinstalled().map((p) => p.name));
    return this.deps.library
      .list()
      .filter(
        (p) => (p.workbenches?.length ?? 0) > 0 && !given.has(p.name) && p.name !== SUPPORT_PLUGIN,
      )
      .map((p) => p.name);
  }

  private async target(
    id: GuideStepId,
    { userId, isAdmin }: GuideCaller,
    projectId: string,
    apps: AppFact[],
  ): Promise<GuideTarget | undefined> {
    const { deps } = this;
    switch (id) {
      case "message":
        return { prompt: FIRST_MESSAGE };
      case "evolve": {
        const workbench = workbenchOf(projectId, apps);
        // While no Agent of the Project has it, the plugin's page is the way in.
        if (workbench === undefined) return { plugin: EVOLVE_PLUGIN };
        const at = await exampleBenchmark(deps, workbench);
        return {
          agentId: workbench.agentId,
          workbenchId: workbench.workbenchId,
          ...(at !== undefined ? { at } : {}),
        };
      }
      case "app": {
        const here = this.installableHere();
        const pick =
          SUGGESTED_APPS.find(
            (name) => here.includes(name) || (isAdmin && deps.library.get(name) === undefined),
          ) ?? here[0];
        return pick === undefined ? {} : { plugin: pick };
      }
      case "customise": {
        const inProject = apps.filter((app) => app.projectId === projectId);
        const app = inProject.find((a) => a.origin === "installed") ?? inProject[0];
        if (app === undefined) return { prompt: MAKE_APP };
        const skills = await deps.skills
          .installedSkills(projectId, app.agentId)
          .catch(() => [] as string[]);
        const named = {
          title: app.title,
          ...(app.titleZh !== undefined ? { titleZh: app.titleZh } : {}),
        };
        return {
          agentId: app.agentId,
          prompt: changeAppPrompt(named),
          app: named,
          ...(skills.includes(APP_SKILL) ? { skills: [APP_SKILL] } : {}),
        };
      }
      case "messaging": {
        const sessionId = latestConversation(deps, userId, projectId);
        // A binding needs a conversation: without one, the way in is a first message.
        return sessionId === null ? { prompt: FIRST_MESSAGE } : { sessionId };
      }
      default:
        return undefined;
    }
  }
}
