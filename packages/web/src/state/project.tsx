/**
 * Current Project / Agent context:
 * - Project list (owned + authorized); the current selection is remembered in localStorage and
 *   synced to server-side prefs (lastProjectId, best-effort);
 * - the current Project's Agent list and current Agent (switched via the top-bar breadcrumb
 *   dropdown; remembered per Project).
 *
 * State lives in a zustand vanilla store (one instance per Provider mount, so an unmount
 * still resets everything); the Provider is a thin lifecycle component that triggers the
 * initial fetches and republishes the store's state through the same context value as before.
 *
 * The Agent list follows lib/project-scope.ts: it is held tagged with the Project it was listed
 * for, an answer is applied only while that Project is still current (a late list of the
 * Project just left is dropped), and the context publishes only the current Project's list.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import type { AgentSummary, ProjectSummary } from "@prismshadow/penguin-server/api";
import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";
import * as api from "../api/endpoints";
import { ApiError } from "../api/client";
import { apiSocket } from "../api/socket";
import { openDomainEvents } from "../api/sse";
import { isCurrentProject, scoped, scopedValue, type Scoped } from "../lib/project-scope";
import { isConversationAgent, isSystemAgent } from "../lib/builtin-agents";
import { rereadWhileEmpty } from "../lib/empty-project-reread";
import { S } from "../lib/strings";
import {
  WORKBENCH_BUILDING_EVENT,
  WORKBENCH_UPDATED_EVENT,
  type WorkbenchUpdatedDetail,
} from "../lib/workbench-tabs";

const PROJECT_KEY = "penguin.lastProjectId";
const agentKey = (projectId: string) => `penguin.lastAgentId.${projectId}`;

/**
 * Remembers a Project and Agent the way the store does, for a surface that sits outside the
 * ProjectProvider (the full-page workbench route) and wants the shell to open on them next.
 */
export function rememberSelection(projectId: string, agentId: string): void {
  localStorage.setItem(PROJECT_KEY, projectId);
  localStorage.setItem(agentKey(projectId), agentId);
}

/** Remembers a Project as rememberSelection does, leaving the Agent it had current as it was. */
export function rememberProject(projectId: string): void {
  localStorage.setItem(PROJECT_KEY, projectId);
}

interface ProjectContextValue {
  projects: ProjectSummary[];
  projectsLoading: boolean;
  /**
   * The list was read and holds no Project: the user owns none and was granted none. Not a load
   * that is still to finish — the Agent and Session lists settle as empty and the pages show the
   * empty state, while the list is read again in the background (lib/empty-project-reread.ts).
   */
  noProjects: boolean;
  currentProject: ProjectSummary | null;
  setCurrentProjectId: (projectId: string) => void;
  reloadProjects: () => Promise<void>;

  agents: AgentSummary[];
  agentsLoading: boolean;
  currentAgent: AgentSummary | null;
  setCurrentAgentId: (agentId: string) => void;
  reloadAgents: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

/** Project display name fallback: falls back to projectId when name is absent. */
export function projectDisplayName(p: ProjectSummary): string {
  return p.name ?? p.projectId;
}

/**
 * Agent display name fallback: falls back to agentId when name is absent. The system Agent is
 * named by the dictionary, never by its file.
 */
export function agentDisplayName(a: AgentSummary): string {
  if (isSystemAgent(a)) return S.agent.systemName;
  return a.name ?? a.agentId;
}

/** Store state: the context value's raw ingredients (currentProject/agents/currentAgent are derived by projectView) plus the mutation functions. */
interface ProjectStoreState {
  /** Null until a Project list has been applied; an empty list is still a successful read. */
  projects: ProjectSummary[] | null;
  /** No list has been applied yet, and one is being read. */
  projectsLoading: boolean;
  currentProjectId: string | null;

  /** The last Agent list applied, tagged with the Project it was listed for; null before any. */
  agents: Scoped<AgentSummary[]> | null;
  /** No list of the current Project has been applied yet, and one is being read. */
  agentsLoading: boolean;
  currentAgentId: string | null;

  setCurrentProjectId: (projectId: string) => void;
  reloadProjects: () => Promise<void>;
  setCurrentAgentId: (agentId: string) => void;
  reloadAgents: () => Promise<void>;
}

/**
 * What moving to another Project resets, in the same update that moves it: the current Agent
 * and the Agent list are the previous Project's, and nothing may read them as the new one's.
 */
function enteredProject(projectId: string | null): Partial<ProjectStoreState> {
  // No Project has no Agents to read: the flag says "a list is being read", and none ever is.
  return {
    currentProjectId: projectId,
    currentAgentId: null,
    agents: null,
    agentsLoading: projectId !== null,
  };
}

function createProjectStore(initialProjectId?: string) {
  // Only the latest request for each list can publish its answer or clear its loading flag.
  let projectsAsked = 0;
  let agentsAsked = 0;
  return createStore<ProjectStoreState>((set, get) => ({
    projects: null,
    projectsLoading: true,
    currentProjectId: initialProjectId ?? null,

    agents: null,
    agentsLoading: true,
    currentAgentId: null,

    reloadProjects: async () => {
      const ask = ++projectsAsked;
      const gen = apiSocket.generation;
      // Loading means no list yet, as for the Agents below. A re-read — after a create, or of an
      // empty list (lib/empty-project-reread.ts) — keeps what is shown until its answer lands:
      // raising the flag would swap the empty state for the skeleton and back on every read.
      if (get().projects === null) set({ projectsLoading: true });
      try {
        const res = await api.listProjects();
        if (ask !== projectsAsked || apiSocket.generation !== gen) return;
        const wanted = get().currentProjectId ?? localStorage.getItem(PROJECT_KEY);
        const found = res.projects.find((p) => p.projectId === wanted);
        const next = (found ?? res.projects[0])?.projectId ?? null;
        // The current Project gone from the list (deleted, access lost) moves the app to another
        // one: a switch like any other, so it resets what a switch resets, in the same update.
        set({
          projects: res.projects,
          ...(next === get().currentProjectId ? {} : enteredProject(next)),
          // No Project to enter, already none current: the first read of an empty list lands
          // here, and the Agent list that starts out loading has nothing to wait for.
          ...(next === null ? { agentsLoading: false } : {}),
        });
      } finally {
        if (ask === projectsAsked) set({ projectsLoading: false });
      }
    },

    setCurrentProjectId: (projectId) => {
      // If the selection is already the current Project, return immediately. Otherwise the
      // code below would clear agents and set loading back to true while currentProjectId
      // stays unchanged — the Provider's reloadAgents effect depends on it and wouldn't rerun,
      // so the Agent list (and the Session list mounted under it) would disappear for good
      // (reproducible by clicking the already-current Project in the dropdown).
      if (projectId === get().currentProjectId) return;
      localStorage.setItem(PROJECT_KEY, projectId);
      // Clear the Agent list in sync: avoids a transient render with "new projectId + old
      // Project's agents" that would make downstream consumers (Sessions) fetch with the
      // wrong Agent set (which could create spurious Sessions under the new Project).
      set(enteredProject(projectId));
      // Sync server-side prefs (best-effort; failure doesn't affect the local experience).
      void api.putPrefs({ lastProjectId: projectId }).catch(() => undefined);
    },

    reloadAgents: async () => {
      const projectId = get().currentProjectId;
      // No Project, no Agents — settled, not pending, once the Project list says there is none:
      // a flag left up here stays up for good. Before that list, the boot read decides.
      if (!projectId) {
        if (get().projects !== null && get().agentsLoading) set({ agentsLoading: false });
        return;
      }
      const ask = ++agentsAsked;
      const gen = apiSocket.generation;
      // The answer is applied only while it is the newest ask and its Project is still the
      // current one. A list of the Project just left that answers after the switch — slow
      // network, slow machine, a reload fired by the turn that just ended there — would
      // otherwise land as the new Project's Agents, and every page would then pair the new
      // Project with Agents it does not have.
      const isLatest = () =>
        ask === agentsAsked && isCurrentProject(projectId, get().currentProjectId);
      // Loading means no list of this Project yet. A reload (after a delete, a create, a kernel
      // update, a finished turn) keeps the list it has on screen until the new one lands: raising
      // the flag would swap every page that waits on it for its skeleton and back.
      if (scopedValue(get().agents, projectId) === null) set({ agentsLoading: true });
      try {
        const res = await api.listAgents(projectId, null);
        if (!isLatest() || apiSocket.generation !== gen) return;
        const wanted = get().currentAgentId ?? localStorage.getItem(agentKey(projectId));
        set({
          agents: scoped(projectId, res.agents),
          currentAgentId: agentOf(res.agents, wanted)?.agentId ?? null,
        });
      } finally {
        if (isLatest()) set({ agentsLoading: false });
      }
    },

    setCurrentAgentId: (agentId) => {
      const currentProjectId = get().currentProjectId;
      // Opening the system Agent's card or settings keeps the Agent the user talks to.
      const named = scopedValue(get().agents, currentProjectId)?.find((a) => a.agentId === agentId);
      if (named !== undefined && !isConversationAgent(named)) return;
      if (currentProjectId) localStorage.setItem(agentKey(currentProjectId), agentId);
      set({ currentAgentId: agentId });
    },
  }));
}

/**
 * The Agent an id names among THIS server's, else the one a conversation defaults to
 * (`default_agent`, then the first). The id may name an Agent only a machine has — a draft or
 * a Session on that machine follows its pick through to the current Agent — and the current
 * Agent is never one of those: the chat page renders nothing until there is a current Agent,
 * so resolving such an id to null left every chat route on its placeholder until a reload. Nor
 * is it ever the system Agent, which holds no conversation: opening its card or its settings
 * leaves the current Agent where it was.
 */
export function agentOf(
  agents: readonly AgentSummary[],
  agentId: string | null,
): AgentSummary | null {
  const chat = agents.filter(isConversationAgent);
  return (
    chat.find((a) => a.agentId === agentId) ??
    chat.find((a) => a.agentId === "default_agent") ??
    chat[0] ??
    null
  );
}

/** Stable empty lists until the corresponding read applies. */
const NO_PROJECTS: ProjectSummary[] = [];
const NO_AGENTS: AgentSummary[] = [];

/**
 * What the context publishes from the store: the current Project, its Agents and the current
 * Agent. The Agent list is handed out only when it was listed for the current Project — never
 * another Project's, whichever write left it there — and the current Agent is one of it.
 */
function projectView(
  state: Pick<ProjectStoreState, "projects" | "currentProjectId" | "agents" | "currentAgentId">,
): {
  currentProject: ProjectSummary | null;
  agents: AgentSummary[];
  currentAgent: AgentSummary | null;
} {
  const currentProject =
    state.projects?.find((p) => p.projectId === state.currentProjectId) ?? null;
  const agents = scopedValue(state.agents, state.currentProjectId) ?? NO_AGENTS;
  return { currentProject, agents, currentAgent: agentOf(agents, state.currentAgentId) };
}

const MAX_BOOT_RETRIES = 3;

/** Retry initial boot reads up to MAX_BOOT_RETRIES times on transient failures. */
function retryBootRead(
  reload: () => Promise<void>,
  needsList: () => boolean,
  isLoading: () => boolean,
): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  const startGeneration = apiSocket.generation;
  const stale = () => cancelled || apiSocket.generation !== startGeneration;
  const load = async (initial = false) => {
    if (stale() || !needsList()) return;
    if (!initial && isLoading()) {
      timer = setTimeout(() => void load(), 1_000);
      return;
    }
    try {
      await reload();
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === "identity_changed" ||
          err.code === "session_revoked" ||
          err.code === "host_upgrade_required" ||
          err.status === 401 ||
          err.status === 403)
      ) {
        return;
      }
    }
    if (stale() || !needsList() || retries >= MAX_BOOT_RETRIES) return;
    timer = setTimeout(() => void load(), 1_000 * 2 ** retries++);
  };
  void load(true);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

export function ProjectProvider({
  initialProjectId,
  children,
}: {
  initialProjectId?: string;
  children: ReactNode;
}) {
  const [store] = useState(() => createProjectStore(initialProjectId));
  const state = useStore(store);

  useEffect(
    () =>
      retryBootRead(
        store.getState().reloadProjects,
        () => store.getState().projects === null,
        () => store.getState().projectsLoading,
      ),
    [store],
  );

  // An empty list is an answer, not a failure, so the boot retries above stop at it. It is read
  // again while it stays empty: the Project that appears later — the first start's
  // default_project, one created in another window, a grant — opens without a reload.
  const noProjects = state.projects !== null && state.projects.length === 0;
  useEffect(
    () => (noProjects ? rereadWhileEmpty(store.getState().reloadProjects) : undefined),
    [store, noProjects],
  );

  const { currentProjectId } = state;
  useEffect(() => {
    if (!currentProjectId) return;
    return retryBootRead(
      store.getState().reloadAgents,
      () => {
        const { currentProjectId: current, agents } = store.getState();
        return current === currentProjectId && scopedValue(agents, currentProjectId) === null;
      },
      () => store.getState().agentsLoading,
    );
  }, [store, currentProjectId]);

  useEffect(() => {
    // One read in flight and at most one more after it: right after a start, listing an Agent's
    // workbenches loads every one of them and each load says so, which is one burst of news, not
    // one Agent list per workbench.
    let reading = false;
    let owed = false;
    const reread = async () => {
      if (reading) {
        owed = true;
        return;
      }
      reading = true;
      try {
        do {
          owed = false;
          await store
            .getState()
            .reloadAgents()
            .catch(() => undefined);
        } while (owed);
      } finally {
        reading = false;
      }
    };
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<WorkbenchUpdatedDetail>).detail;
      if (detail.projectId === store.getState().currentProjectId) void reread();
    };
    window.addEventListener(WORKBENCH_UPDATED_EVENT, changed);
    return () => window.removeEventListener(WORKBENCH_UPDATED_EVENT, changed);
  }, [store]);

  useEffect(() => {
    if (!currentProjectId) return;
    let openedOnce = false;
    const conn = openDomainEvents(
      `/api/projects/${encodeURIComponent(currentProjectId)}/app-center/events`,
      {
        onEvent: (raw) => {
          const ev = raw as {
            type?: string;
            projectId?: string;
            agentId?: string;
            workbenchId?: string;
          };
          if (ev.type === "workbench_updated" || ev.type === "workbench_removed") {
            window.dispatchEvent(
              new CustomEvent(WORKBENCH_UPDATED_EVENT, {
                detail: { projectId: ev.projectId, agentId: ev.agentId },
              }),
            );
          } else if (ev.type === "workbench_building") {
            window.dispatchEvent(
              new CustomEvent(WORKBENCH_BUILDING_EVENT, {
                detail: {
                  projectId: ev.projectId,
                  agentId: ev.agentId,
                  workbenchId: ev.workbenchId,
                },
              }),
            );
          }
        },
        onOpen: () => {
          if (openedOnce) {
            window.dispatchEvent(
              new CustomEvent(WORKBENCH_UPDATED_EVENT, {
                detail: { projectId: currentProjectId },
              }),
            );
          }
          openedOnce = true;
        },
      },
    );
    return () => conn.close();
  }, [currentProjectId]);

  const value = useMemo<ProjectContextValue>(() => {
    const { currentProject, agents, currentAgent } = projectView(state);
    return {
      projects: state.projects ?? NO_PROJECTS,
      projectsLoading: state.projectsLoading,
      noProjects: state.projects !== null && state.projects.length === 0,
      currentProject,
      setCurrentProjectId: state.setCurrentProjectId,
      reloadProjects: state.reloadProjects,
      agents,
      agentsLoading: state.agentsLoading,
      currentAgent,
      setCurrentAgentId: state.setCurrentAgentId,
      reloadAgents: state.reloadAgents,
    };
  }, [state]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject must be used within a ProjectProvider");
  return ctx;
}

/**
 * The Project state when there is one, null outside a ProjectProvider: for a reader that only
 * decorates what a component already shows (an Agent's picture) and has nothing to say without
 * a Project, where `useProject` would refuse.
 */
export function useProjectIfAny(): ProjectContextValue | null {
  return useContext(ProjectContext);
}
