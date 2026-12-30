/**
 * The new-chat page's world (features/chat/draft-view.tsx): a server behind the package's fetch
 * fake ({@link stubFetch}) and the app frame the draft renders in.
 *
 * The server holds one Project with one Agent (`helper`) here, and one connected machine
 * ({@link MACHINE}) holding an Agent of the same id. It creates, lists, reads and deletes
 * Sessions the way the real routes do, each on the server the request reached, and pushes the
 * user events the real server pushes over its `/api/events` stream on the API socket (played by
 * {@link socketWorld}): a create here announces `session_created`, a delete here
 * `session_deleted`, which is how a row reaches, and leaves, every tab's list. A test can refuse
 * the next create or the next task with an error, hold creates or tasks until
 * {@link DraftWorld.release}, and have the next task answer with a self-healed id, as a
 * restarted server does for a Session with no Trace. Given a plugin library, it answers the
 * library and the Agent's plugin lists, and installs a plugin's hook package on the Agent as the
 * plugin routes do (refusable too). A world can also give the Project another model table (one
 * with no default model, say) and make the signed-in user a member of it.
 *
 * The frame is the app's own shape at the route level: a memory data router at `/chat/new`
 * whose root holds the Project, machines and Session-list providers around the draft and a
 * probe that prints the listed rows; a conversation page at `/chat/:sessionId` is where a sent
 * draft lands.
 */
import { vi } from "vitest";
import { createElement as h, useEffect, useState, useSyncExternalStore } from "react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import type {
  ChatDefaultsDto,
  MachinesResponse,
  ProjectRole,
  ModelsResponse,
  PluginItem,
  ServerEvent,
  SessionInfo,
  SessionsBatchRequest,
  UiPrefs,
} from "@prismshadow/penguin-server/api";
import { AuthProvider } from "../../src/state/auth";
import { LocaleProvider } from "../../src/state/locale";
import { ProjectProvider, useProject } from "../../src/state/project";
import { MachinesProvider } from "../../src/state/machines";
import { SessionsProvider, useSessions } from "../../src/state/sessions";
import { readUntilAnswered } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-helpers";
import { DraftView } from "@prismshadow/penguin-library-session/web/chat/body/draft-view";
import { ADMIN_ME } from "./admin-settings";
import { socketWorld } from "./api-socket-world";
import { mount } from "./dom";
import { SignedIn } from "./signed-in";
import { apiError, json, stubFetch } from "./fetch";
import type { FakeFetch, FetchRequest } from "./fetch";

export const PROJECT_ID = "proj";
export const AGENT_ID = "helper";
export const MACHINE = "M7kQ2vT9cRb2LmN0";

/** The one model the Project (and the machine) offers. */
export const MODELS: ModelsResponse = {
  providers: {},
  models: [{ provider: "custom", modelId: "m-1", contextWindow: 200_000 }],
  defaultModel: { provider: "custom", modelId: "m-1" },
} as unknown as ModelsResponse;

const machines: MachinesResponse = {
  machines: [
    {
      id: "local",
      alias: "this-box",
      installed: { version: "0.2.16", at: "2026-10-01T00:00:00Z" },
      machineId: "local-machine",
      local: true,
      connection: null,
      socket: null,
      api: null,
      status: null,
      root: "/data",
    },
    {
      id: "ssh:lab",
      alias: "lab",
      installed: { version: "0.2.16", at: "2026-10-01T00:00:00Z" },
      member: true,
      machineId: MACHINE,
      local: false,
      connection: { pid: 4242 },
      socket: null,
      keepConnected: true,
      api: null,
      status: { state: "running", checkedAt: "2026-10-15T00:00:00Z", port: 7371 },
      root: "/home/penguin/.penguin/data",
    },
  ],
  imageVersion: "0.2.16",
  job: null,
  jobs: [],
};

/** A request a test refuses: the answer's status, error code, and optional details. */
interface Refusal {
  status: number;
  code: string;
  details?: Record<string, string>;
}

export interface DraftWorld {
  fetch: FakeFetch;
  /** The Sessions each server holds now, by id: this server's under null. */
  sessionsOn(machine: string | null): string[];
  /** The page has read the model table (a world made with `modelsLate`). */
  modelsRead(): void;
  /** The model table the page holds from now on (null: not read, or not readable); the caller settles it. */
  giveModels(models: ModelsResponse | null): void;
  /** Times the page asked for the model table again. */
  modelAsks(): number;
  /** Creates (POST …/sessions), on any server, so far. */
  creates(): FetchRequest[];
  /** Tasks (POST /api/sessions/:id/tasks), on any server, so far. */
  tasks(): FetchRequest[];
  /** Deletes (DELETE /api/sessions/:id), on any server, so far. */
  deletes(): FetchRequest[];
  /** Plugin installs on the Agent (POST …/agents/helper/plugins), on any server, so far. */
  installs(): FetchRequest[];
  /** The next create, task, plugin install or delete answers this error instead. */
  refuseNext(what: "create" | "task" | "install" | "delete", refusal: Refusal): void;
  /** Creates, or tasks, wait until {@link release}. */
  hold(what: "create" | "task"): void;
  /** Lets every held request go on (and holds no more); the caller settles the page. */
  release(): void;
  /** The next task answers with a new id, the way a Session with no Trace self-heals. */
  healNext(): void;
  /**
   * The Session leaves the list and no event says why: `deleted` (the server has it no more),
   * `unlisted` (it is there, on no page read so far), or `unanswered` (asked for it, the server
   * fails).
   */
  lose(sessionId: string, how: "deleted" | "unlisted" | "unanswered"): void;
}

/** The model table the current world's Project answers with, and the draft is handed. */
let projectModels: ModelsResponse | null = MODELS;
/** Times the page asked for it again. */
let modelAsks = 0;
/** Whether the page has read that table yet, and the drafts that wait to be told. */
let modelsKnown = true;
const modelReaders = new Set<() => void>();
/** How the page reads it for the draft, when the test decides that. */
let readModels: (() => Promise<ModelsResponse>) | undefined;

/**
 * `chatDefaults` is the Project's `[default_chat]` block the server answers with (none by
 * default), or what each server answers (null for this one: a block, a refusal, or a promise
 * the test settles); `models` its model table ({@link MODELS} by default), which with
 * `modelsLate` the draft is handed only once {@link DraftWorld.modelsRead} says so; `readModels` the
 * page's own read of it, which may take its time or fail; `beforeAgents` runs before its Agents are
 * listed, and an answer it gives goes out instead; `role` the signed-in
 * user's role in it (owner by default). `plugins` is the plugin library and the hook packages the
 * Agent starts with; without it the plugin routes are not there. `account` is the signed-in
 * user's preferences as GET /api/me/prefs answers them (none by default). `agents` answers the list
 * of Agents in this world's place, or passes with undefined. `extra` answers what
 * this world does not (another surface's routes, on any server), or passes with undefined.
 */
export function draftWorld(
  options: {
    chatDefaults?:
      | ChatDefaultsDto
      | ((machine: string | null) => ChatDefaultsDto | Response | Promise<ChatDefaultsDto>);
    models?: ModelsResponse | null;
    modelsLate?: boolean;
    readModels?: () => Promise<ModelsResponse>;
    beforeAgents?: () => Promise<Response | void>;
    role?: ProjectRole;
    plugins?: { library: PluginItem[]; hooks: string[] };
    account?: UiPrefs;
    agents?: () => Response | Promise<Response> | undefined;
    extra?: (request: FetchRequest) => Response | Promise<Response> | undefined;
  } = {},
): DraftWorld {
  socketWorld.reset();
  projectModels = options.models === undefined ? MODELS : options.models;
  modelAsks = 0;
  modelsKnown = options.modelsLate !== true;
  readModels = options.readModels;
  /** Every Session by id, with the server that holds it (null = this one). */
  const sessions = new Map<string, { info: SessionInfo; machine: string | null }>();
  let seq = 0;
  const refusals: Record<"create" | "task" | "install" | "delete", Refusal | null> = {
    create: null,
    task: null,
    install: null,
    delete: null,
  };
  /** The hook packages the Agent has (the same on every server). */
  const hooks = [...(options.plugins?.hooks ?? [])];
  const pluginLists = () => ({
    skills: [],
    hooks: hooks.map((name) => ({ name, description: "", version: "", events: ["user_prompt"] })),
    mcpServers: [],
    workbenches: [],
  });
  const holding = { create: false, task: false };
  let waiting: Array<() => void> = [];
  let heal = false;
  const lost = new Map<string, "unlisted" | "unanswered">();

  /** A user event, pushed the way the server pushes it: on this server's own stream. */
  const push = (event: ServerEvent) => {
    socketWorld.push("/api/events", event);
  };
  const row = (sessionId: string, workspace: string): SessionInfo =>
    ({
      sessionId,
      projectId: PROJECT_ID,
      agentId: AGENT_ID,
      provider: "custom",
      modelId: "m-1",
      workspace,
      approvalMode: "allow-all",
      sandbox: { mode: "danger-full-access", network: "open" },
      source: "user",
      createdAt: "2026-10-18T09:00:00.000Z",
      lastActiveAt: "2026-10-18T09:00:00.000Z",
      status: "idle",
      pendingApprovalCount: 0,
      pendingFollowUpCount: 0,
      hasTrace: false,
      archived: false,
    }) as SessionInfo;
  const wait = async (what: "create" | "task") => {
    if (holding[what]) await new Promise<void>((resolve) => waiting.push(resolve));
  };
  const refused = (what: "create" | "task" | "install" | "delete") => {
    const refusal = refusals[what];
    refusals[what] = null;
    if (refusal === null) return null;
    return refusal.details
      ? json(
          { error: { code: refusal.code, message: refusal.code, details: refusal.details } },
          refusal.status,
        )
      : apiError(refusal.status, refusal.code);
  };

  const answer = async (request: FetchRequest): Promise<Response> => {
    const { method, path, machine } = request;
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: options.account ?? {} });
    if (path === "/api/projects") {
      return json({
        projects: [
          {
            projectId: PROJECT_ID,
            name: "Project",
            role: options.role ?? "owner",
            ownerUserId: "admin",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
    }
    const project = `/api/projects/${PROJECT_ID}`;
    if (path === `${project}/machines`) return json(machines);
    if (path === `${project}/chat-defaults`) {
      const defaults = options.chatDefaults;
      if (typeof defaults !== "function") return json(defaults ?? {});
      const answered = await defaults(machine);
      return answered instanceof Response ? answered : json(answered);
    }
    if (path === `${project}/models`) return json(projectModels);
    if (path === `${project}/agents` && method === "GET") {
      const answered = machine === null ? await options.agents?.() : undefined;
      if (answered !== undefined) return answered;
      const instead = await options.beforeAgents?.();
      if (instead) return instead;
      return json({
        agents: [
          {
            agentId: AGENT_ID,
            name: "Helper",
            createdAt: "2026-01-01T00:00:00Z",
            activeSessionCount: 0,
            sessionCount: 0,
          },
        ],
      });
    }
    if (path === `${project}/agents/${AGENT_ID}/skills`) return json({ skills: [] });
    if (options.plugins !== undefined && path === "/api/plugins") {
      return json({ groups: [{ id: "other", title: "Other", plugins: options.plugins.library }] });
    }
    if (options.plugins !== undefined && path === `${project}/agents/${AGENT_ID}/plugins`) {
      if (method !== "POST") return json(pluginLists());
      const refusal = refused("install");
      if (refusal !== null) return refusal;
      for (const name of (request.body as { names: string[] }).names) {
        if (!hooks.includes(name)) hooks.push(name);
      }
      return json(pluginLists(), 201);
    }
    if (path === `${project}/sessions/batch` && method === "POST") {
      const { requests } = request.body as SessionsBatchRequest;
      const here = [...sessions.values()].filter(
        (s) => s.machine === machine && !lost.has(s.info.sessionId),
      );
      return json({
        results: requests.map((r) => ({
          agentId: r.agentId,
          ok: true,
          sessions: here.filter((s) => s.info.agentId === r.agentId).map((s) => s.info),
        })),
      });
    }
    if (path === `${project}/agents/${AGENT_ID}/sessions` && method === "POST") {
      await wait("create");
      const refusal = refused("create");
      if (refusal !== null) return refusal;
      seq += 1;
      const sessionId = `session-${seq}`;
      const body = request.body as { workspace?: string };
      const info = row(sessionId, body.workspace ?? `/tmp/workspaces/${sessionId}`);
      sessions.set(sessionId, { info, machine });
      if (machine === null) {
        push({
          type: "session_created",
          projectId: PROJECT_ID,
          agentId: AGENT_ID,
          sessionId,
          source: "user",
          session: info,
        });
      }
      return json({ session: info }, 201);
    }
    const one = /^\/api\/sessions\/([^/]+)(\/tasks)?$/.exec(path);
    const held = one === null ? undefined : sessions.get(decodeURIComponent(one[1]!));
    if (one !== null && (held === undefined || held.machine !== machine)) {
      return apiError(404, "session_not_found");
    }
    if (one !== null && held !== undefined && one[2] === "/tasks" && method === "POST") {
      await wait("task");
      const refusal = refused("task");
      if (refusal !== null) return refusal;
      let sessionId = held.info.sessionId;
      if (heal) {
        heal = false;
        sessions.delete(sessionId);
        sessionId = `${sessionId}-healed`;
        sessions.set(sessionId, { info: { ...held.info, sessionId }, machine });
      }
      return json({ sessionId }, 202);
    }
    if (one !== null && held !== undefined && method === "GET") {
      return lost.get(held.info.sessionId) === "unanswered"
        ? apiError(503, "unavailable")
        : json({ session: held.info });
    }
    if (one !== null && held !== undefined && method === "DELETE") {
      const refusal = refused("delete");
      if (refusal !== null) return refusal;
      sessions.delete(held.info.sessionId);
      if (machine === null) {
        push({ type: "session_deleted", sessionId: held.info.sessionId, projectId: PROJECT_ID });
      }
      return new Response(null, { status: 204 });
    }
    const extra = options.extra?.(request);
    if (extra !== undefined) return extra;
    return apiError(404, "not_found");
  };

  const fetch = stubFetch(answer);
  const ofKind = (test: (r: FetchRequest) => boolean) => () => fetch.requests.filter(test);
  return {
    fetch,
    sessionsOn: (machine) =>
      [...sessions].filter(([, s]) => s.machine === machine).map(([id]) => id),
    modelsRead: () => {
      modelsKnown = true;
      for (const tell of [...modelReaders]) tell();
    },
    giveModels: (models) => {
      projectModels = models;
      for (const tell of [...modelReaders]) tell();
    },
    modelAsks: () => modelAsks,
    creates: ofKind((r) => r.method === "POST" && r.path.endsWith(`/agents/${AGENT_ID}/sessions`)),
    tasks: ofKind((r) => r.method === "POST" && /^\/api\/sessions\/[^/]+\/tasks$/.test(r.path)),
    deletes: ofKind((r) => r.method === "DELETE" && r.path.startsWith("/api/sessions/")),
    installs: ofKind((r) => r.method === "POST" && r.path.endsWith(`/agents/${AGENT_ID}/plugins`)),
    refuseNext: (what, refusal) => {
      refusals[what] = refusal;
    },
    hold: (what) => {
      holding[what] = true;
    },
    release: () => {
      holding.create = false;
      holding.task = false;
      const resume = waiting;
      waiting = [];
      for (const go of resume) go();
    },
    healNext: () => {
      heal = true;
    },
    lose: (sessionId, how) => {
      if (how === "deleted") sessions.delete(sessionId);
      else lost.set(sessionId, how);
    },
  };
}

/** The Session ids the list shows, in its order. */
function Rows() {
  const { sessions } = useSessions();
  return h(
    "ul",
    { "data-testid": "rows" },
    sessions.map((s) => h("li", { key: s.sessionId }, s.sessionId)),
  );
}

/** The draft, once the Project is known (the chat page renders it the same way). */
function Draft() {
  const { currentProject } = useProject();
  const known = useSyncExternalStore(
    (tell) => {
      modelReaders.add(tell);
      return () => void modelReaders.delete(tell);
    },
    () => (modelsKnown ? projectModels : null),
  );
  const [read, setRead] = useState<ModelsResponse | null>(null);
  const [state, setState] = useState<"loading" | "failed">("loading");
  const again = () => {
    setState("loading");
    readModels?.().then(setRead, () => setState("failed"));
  };
  // As the page reads them: until they come (main-chat-lifecycle.tsx).
  useEffect(() => {
    if (!readModels) return;
    let ended = false;
    const failed = () => setState("failed");
    void readUntilAnswered(readModels, () => ended, failed).then((res) => res && setRead(res));
    return () => {
      ended = true;
    };
  }, []);
  if (currentProject === null) return null;
  const models = readModels ? read : known;
  return h(DraftView, {
    projectId: currentProject.projectId,
    models,
    onModelsNeeded: () => {
      modelAsks += 1;
      again();
    },
    modelsRead: readModels && models === null ? { state, again } : undefined,
    ownsDocks: true,
  });
}

/** A media query that never matches, and never changes (jsdom has no `matchMedia`). */
const unmatchedQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

/** Mounts the new-chat page at `/chat/new` and returns the router. */
export async function mountDraft() {
  const router = createMemoryRouter(
    [
      {
        element: h(
          SignedIn,
          null,
          h(
            ProjectProvider,
            null,
            h(MachinesProvider, null, h(SessionsProvider, null, h(Rows), h(Outlet))),
          ),
        ),
        children: [
          { path: "/chat/new", element: h(Draft) },
          { path: "/chat/:sessionId", element: h("p", null, "Conversation") },
        ],
      },
    ],
    { initialEntries: ["/chat/new"] },
  );
  vi.stubGlobal("matchMedia", unmatchedQuery);
  await mount(h(LocaleProvider, null, h(AuthProvider, null, h(RouterProvider, { router }))));
  return router;
}

/**
 * Mounts `element` inside the same frame — the Project, machines and Session-list providers, under
 * the sign-in gate — for a surface that reads the Project's connected machines. At `address`; any
 * path matches.
 */
/** Mounts `element` in the signed-in world, at `address`; any path matches. */
export async function mountInWorld(element: ReturnType<typeof h>, address = "/") {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: h(
          SignedIn,
          null,
          h(ProjectProvider, null, h(MachinesProvider, null, h(SessionsProvider, null, element))),
        ),
      },
    ],
    { initialEntries: [address] },
  );
  vi.stubGlobal("matchMedia", unmatchedQuery);
  await mount(h(LocaleProvider, null, h(AuthProvider, null, h(RouterProvider, { router }))));
  return router;
}

/** The Session ids the list shows. */
export const listedRows = (): string[] =>
  [...document.querySelectorAll('[data-testid="rows"] li')].map((li) => li.textContent ?? "");
