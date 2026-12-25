/**
 * In-process fake PenguinHarness server for CLI tests: stubs `globalThis.fetch` with a
 * handler covering exactly the endpoints the server-backed commands touch (the current
 * user, session create/get/patch/delete, tasks/steer/compact/switch-model/abort, SSE stream,
 * messages, agents, their packages and their public API settings, projects, usage, schedules, the admin settings,
 * organizations and their channels, the plugins installed on the server, and — through
 * the `builtinBrowser` handler a test sets — the built-in browser). Connection resolution is pinned via PENGUIN_API_URL
 * (a loopback URL, so no token gate) and PENGUIN_HOME points at a scratch directory so
 * nothing of the developer's real data root is read.
 *
 * Credentials, as the server reads them: a request without one is let through (the token gate
 * above); a Bearer header is the local API token, which the agent API writes and the admin's
 * `agentApiEnabled` refuse with 403 `human_required`; a `penguin_session` cookie is a sign-in,
 * accepted only when it is one of `logins` (401 otherwise). Each request records what it sent.
 *
 * The SSE stream is real: a ReadableStream whose frames follow the server's wire shape
 * (default-event AmspRecord frames, `event: server_event` control frames, `<epoch>-<seq>`
 * ids). A task POST synchronously emits `task_state running`, the script's messages,
 * then `task_state idle` — enough for watchTask's full lifecycle. A Session that is not idle
 * takes a task POST's input as steering when it asks `steerIfBusy` (queues it while
 * compacting, republishing `task_state` with the queue's `pendingFollowUps`; `finishRun` ends
 * the run ahead and starts the queued ones in turn, and DELETE /follow-ups/:id withdraws one)
 * and refuses it with 409 `task_in_progress` otherwise; GET /messages with
 * `live=run` answers `history` (the transcript before the run under way) with the run form of
 * the live tail (`liveRun` under the current cursor); a new subscriber gets
 * `pendingApprovals` replayed after its `task_state` snapshot — all as the server does.
 * `legacyServer` answers as a server from before `live=run` and `steerIfBusy`.
 *
 * A CLI started as a process of its own (a test in a pseudo-terminal) cannot reach the fetch
 * stub: `listen()` serves the same routes over real HTTP instead, recorded the same way. Only
 * it reaches `POST /api/auth/login`, which `penguin auth login` sends with `node:http`.
 */
import { isTicketId, TICKET_SLUG_PATTERN } from "@prismshadow/penguin-server/ticket-id";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

type Json = Record<string, unknown>;

export interface FakeSessionState {
  sessionId: string;
  projectId: string;
  agentId: string;
  provider: string;
  modelId: string;
  workspace: string;
  approvalMode: string;
  thinkingLevel?: string;
  title?: string;
  archived: boolean;
  /** The source its Trace head records (`SessionInfo.source`); absent reads as a person's. */
  source?: string;
  status: "idle" | "running" | "compacting";
  createdAt: string;
  lastActiveAt: string;
  /** Bodies of every POST /tasks, in order. */
  tasks: Json[];
  /** What the Session took as steering, in order: POST /steer bodies, and `{ text }` of a task POST it steered with (`steerIfBusy`). */
  steers: Json[];
  /** Task POST bodies queued behind a compaction (`steerIfBusy`), in order. */
  followUps: Json[];
  /** PATCH bodies, in order. */
  patches: Json[];
  aborts: number;
  /** Background reports the Session still owes (absent = none): an idle `task_state` then says `quiescent: false`. */
  owedReports?: number;
}

/** One subagent child as the Agent panel's listing serves it (GET /api/sessions/:id/subagents). */
export interface FakeSubagentChild {
  sessionId: string;
  agentId: string | null;
  spawnedAt: string;
  turnKey: string;
  title: string | null;
  subagentId?: string | null;
  running: boolean;
  taskBeganAt?: string;
  lastTaskEnd?: string;
}

/**
 * One channel of a fake organization: the `channel.toml` fields plus the day files, which
 * the fake keeps as one flat list per channel. `everyone` is the all-hands channel's
 * implicit membership — `members` is unused there and resolved from the employee tree and
 * the Project's people, exactly as the server resolves it.
 */
export interface FakeChannelState {
  channelId: string;
  name: string;
  purpose: string;
  everyone: boolean;
  archived: boolean;
  createdBy: string;
  createdAt: string;
  members: string[];
  messages: Json[];
  /** What a person is told is unread here; an employee caller is always told 0, as on the server. */
  unread: number;
  mentionsMe: number;
  /** The default recipients, as the server stores them: members only, each once. */
  notify?: string[];
}

/**
 * One organization of the fake (company mode). Employees, calendar events, tickets and
 * channels are kept in the DTO shapes the server projects from its files; a ticket
 * record is the detail shape minus `body`, which is rendered on read the way the server
 * serializes the file.
 */
export interface FakeOrgState {
  orgId: string;
  projectId: string;
  name: string;
  mission: string;
  status: "active" | "paused";
  createdBy: string;
  timezone: string;
  /** The working language the settings DTO always carries. */
  language: "zh" | "en";
  invalid?: string;
  ceoAgentId: string;
  ceoDeskSessionId?: string;
  spend: { period: string; cost: number; budget?: number; ratio?: number };
  employees: Json[];
  /** Calendar events keyed `<agentId>/<name>`. */
  calendar: Map<string, Json>;
  calendarInvalidFiles: Json[];
  /** Rota advice a calendar write answers with (`OrgCalendarWriteResponse.warnings`). */
  calendarWarnings: string[];
  /** Ticket records keyed by ticket id, in creation order. */
  tickets: Map<string, Json>;
  ticketInvalidFiles: Json[];
  /** Channels keyed by id; the all-hands channel is seeded with the organization. */
  channels: Map<string, FakeChannelState>;
  /** Handbook files keyed by path relative to `handbook/` (the index is seeded). */
  handbook: Map<string, string>;
  /** Desk sessions keyed by employee. */
  desks: Map<string, Json>;
  /** The `unpriced` flag of the finance response. */
  unpriced: boolean;
  /** The company-proposals plugin's ledger, keyed by number; absent (undefined) = the plugin is not installed, every proposals route is a plain 404. */
  proposals?: Map<number, Json>;
  /** What `GET …/proposals/graph` answers (ProposalGraphResponse); absent = 409 graph_not_configured. */
  proposalGraph?: Json;
  /** Action keys the registry answers 409 action_ambiguous for, with the contributions answering each. */
  actionConflicts?: Record<string, string[]>;
  /** The registry `…/proposals/deployments` answers; empty until a POST adds one (a repeated id is 409). */
  proposalDeployments?: Json[];
}

/** One agent's public API settings: the management DTO's shape, keys included. */
export interface FakeAgentApiState {
  enabled: boolean;
  open: boolean;
  approvalMode: string;
  keys: Json[];
}

/** Who a fake request is attributed to, or the error response that settles it. */
type FakeCaller =
  | { ok: true; principal: string; agentId: string | null; sessionId?: string }
  | { ok: false; res: Response };

interface Subscriber {
  controller: ReadableStreamDefaultController<Uint8Array>;
  closed: boolean;
}

const encoder = new TextEncoder();

/** The epoch half of every event id the fake assigns (`<epoch>-<seq>`, the server channel's shape). */
const EVENT_EPOCH = "fake";

/** The fake's fixed clock for company mode (the day file, the period, minted ids). */
const ORG_NOW = "2026-09-02T10:00:00.000Z";
const ORG_TODAY = "2026-09-02";
const DEFAULT_CHANNEL_ID = "default_channel";
/** The server's default for the CEO's monthly budget when creation names none. */
const DEFAULT_CEO_BUDGET = 100;
const ORG_PERIOD = "2026-09";
const TICKET_COLUMNS = ["proposed", "in_progress", "review", "done", "rejected"] as const;
const OPEN_COLUMNS: readonly string[] = ["proposed", "in_progress", "review"];
/** The server's CHANNEL_ID_PATTERN. */
const CHANNEL_ID_RE = /^[a-z][a-z0-9_]{1,63}$/;
/** `agent:<id>` / `user:<id>`, the only two principal kinds a channel holds. */
const PRINCIPAL_RE = /^(agent|user):([A-Za-z0-9_-]+)$/;
/** The keys of an OrgTicketItem (the list shape) within a ticket record. */
const TICKET_ITEM_KEYS = [
  "ticketId",
  "title",
  "status",
  "owner",
  "parent",
  "notify",
  "priority",
  "due",
  "blocked",
  "blockedBy",
  "sessions",
  "running",
  "cost",
  "invalid",
] as const;

/** The server's slugify: ASCII letters only, at most six words of at most twenty characters. */
function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w !== "")
    .slice(0, 6)
    .map((w) => w.slice(0, 20))
    .join("-");
}

/** The principals a chat text mentions (`@all`, `@agent:<id>`, `@user:<id>`). */
function mentionsOf(text: string): string[] {
  return [...text.matchAll(/@(all|agent:[A-Za-z0-9_]+|user:[A-Za-z0-9_]+)/g)].map((m) => m[1]!);
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

/**
 * The plugin's agent-facing rendering, small enough to keep in step here: each section's
 * source (paragraphs joined by a blank line) with every listed comment's range wrapped in
 * `⟦<id>⟧…⟦/<id>⟧`, then the comments by id.
 */
function markedProposalText(
  proposal: Record<string, Json>,
  comments: ReadonlyArray<Record<string, Json>>,
): string {
  const out: string[] = [];
  for (const section of (proposal.sections ?? []) as Array<Record<string, Json>>) {
    const source = ((section.paragraphs ?? []) as Array<Record<string, Json>>)
      .map((p) => String(p.text))
      .join("\n\n");
    const marks = comments
      .filter((c) => c.sectionId === section.id && c.revision === proposal.revision)
      .flatMap((c) => {
        const range = c.range as { start: number; end: number };
        return [
          { at: range.start, open: true, id: String(c.id) },
          { at: range.end, open: false, id: String(c.id) },
        ];
      })
      .sort((a, b) => a.at - b.at || (a.open === b.open ? 0 : a.open ? 1 : -1));
    let text = "";
    let at = 0;
    for (const m of marks) {
      text += source.slice(at, m.at) + (m.open ? `⟦${m.id}⟧` : `⟦/${m.id}⟧`);
      at = m.at;
    }
    out.push(`## ${section.heading}`, "", text + source.slice(at), "");
  }
  if (comments.length > 0) {
    out.push("### Comments", "");
    for (const c of comments) {
      const resolved = c.resolved as { text?: string } | undefined;
      const state =
        resolved !== undefined
          ? `resolved: ${resolved.text === "" ? "(no note)" : resolved.text}`
          : c.batchId === null
            ? "pending"
            : "open";
      out.push(`⟦${c.id}⟧ ${c.by} (${state}): ${c.text}`);
    }
  }
  return `${out.join("\n").trimEnd()}\n`;
}

export class FakeServer {
  /**
   * Every request, in order: the path without its query, the query on its own, the parsed body,
   * and the credential it carried (`authorization` / `cookie`, each only when sent).
   */
  readonly requests: Array<{
    method: string;
    path: string;
    search: string;
    body?: Json;
    credential?: { authorization?: string; cookie?: string };
  }> = [];
  /** Sign-in tokens a `penguin_session` cookie is accepted with; any other cookie is a 401. */
  readonly logins = new Set<string>();
  /** When set, a request that carries no credential at all is a 401, as a server behind its token gate answers it. */
  refuseAnonymous = false;
  readonly sessions = new Map<string, FakeSessionState>();
  /**
   * Each parent Session's direct subagent children, oldest first, as its Trace orders them:
   * what GET /api/sessions/:id/subagents serves, newest first, a page at a time.
   */
  readonly subagents = new Map<string, FakeSubagentChild[]>();
  agents: Array<Json> = [
    {
      agentId: "default_agent",
      name: "Default Agent",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    },
  ];
  projects: Array<Json> = [
    { projectId: "default_project", name: "Default", role: "owner", ownerUserId: "admin" },
  ];
  /** The signed-in user behind the API token: what GET /api/me reports and whom a body-less write is attributed to. */
  userId = "admin";
  /**
   * What GET /api/telemetry answers: every view is served from these fixed lists (the fake
   * does not summarize); `enabled` also backs the admin setting that PUT /api/admin/settings flips.
   */
  telemetry: { enabled: boolean; probes: Json[]; sessions: Json[]; samples: Json[] } = {
    enabled: true,
    probes: [],
    sessions: [],
    samples: [],
  };
  /** What GET /api/projects/:p/usage/errors answers (the fake does not filter; the query is in `requests`). */
  errors: { items: Json[]; total: number; suppressed: Json[] } = {
    items: [],
    total: 0,
    suppressed: [],
  };
  /** Messages a task emits between running and idle (default: one assistant echo). */
  onTask: (session: FakeSessionState, body: Json) => unknown[] = () => [];
  /** Messages GET /messages returns: with `live=run` while a run is under way, the transcript before it. */
  history: unknown[] = [];
  /**
   * The run under way, as the run form of the live tail carries it while a Session is not idle:
   * its records as published, each streamed fragment's deltas folded into its `start`.
   */
  liveRun: unknown[] = [];
  /** How many older records of the run the server no longer holds (the run form's `omitted`). */
  liveRunOmitted = 0;
  /**
   * Answer as a server from before `live=run` and `steerIfBusy`: a running Session's live tail
   * carries `liveRun` as its open fragments and no records, an idle one none, and a busy
   * Session refuses every task POST.
   */
  legacyServer = false;
  /** Runs at the start of GET /messages, before its cursor is taken: what a run publishes between a client's subscription and its history read. */
  beforeHistoryRead: ((session: FakeSessionState) => void) | null = null;
  /** The approval requests a running Session is waiting on: replayed to each new subscriber, after the snapshot. */
  pendingApprovals: Json[] = [];
  /** POST /compact behavior: "reject" -> 409 nothing_to_compact; a function emits its messages like a task. */
  compact: "reject" | ((session: FakeSessionState) => unknown[]) = "reject";
  /**
   * POST /switch-model behavior. "inline" (default): the Session never ran, so it switches
   * inside the request and answers 200 with the updated SessionResponse; "inline-rebuilt" does
   * the same for a Session the server had to rebuild first, which comes back under a new id.
   * `{ refuse }`: 409 with that code. A function streams like /compact (202): its `messages`
   * are emitted between running and idle, and the Session's model changes only when
   * `completed`.
   */
  switchModel:
    | "inline"
    | "inline-rebuilt"
    | { refuse: string }
    | ((
        session: FakeSessionState,
        target: { provider: string; modelId: string },
      ) => { messages: unknown[]; completed: boolean }) = "inline";
  /** POST /steer behavior: accept (202) or reject (409 not_running). */
  steerMode: "accept" | "reject" = "accept";
  /** How many Session-create POSTs still fail, with a 503 the way a server that is down or restarting answers. */
  failSessionCreates = 0;
  /** Codes the next task POSTs are refused with, one per request, oldest first: a 409 each, the way a goal without its plugin is refused. */
  refuseTasks: string[] = [];
  /** The Project's default model GET models reports: what a Session created without one runs on. */
  defaultModel: { provider: string; modelId: string } | null = {
    provider: "prov-default",
    modelId: "model-default",
  };
  /**
   * The model rows GET models lists, as the server reports them (provider, modelId, the key that
   * reaches each in `effective`); null lists the default model alone, with its group's key.
   */
  projectModels: Json[] | null = null;
  /** The groups' stored connections GET models reports (`providers`). */
  projectProviders: Record<string, Json> = {};
  /** When true, a task POST emits `running` + the script's messages but never `idle` — the turn hangs (soft-yield timeout tests). */
  hangTasks = false;
  /**
   * Background reports a task POST's turn leaves owed (the agent started work with
   * `run_in_background` and ended its turn): its idle `task_state` says `quiescent: false`
   * until `deliverReport` or `settleReports`.
   */
  reportsOwedByTask = 0;
  /** False answers as a server from before the `quiescent` marker: no idle `task_state` carries it. */
  quiescenceMarker = true;
  /** Runs when an approval decision is POSTed, after it is recorded: a test ends a hung turn here. */
  onApproval:
    ((session: FakeSessionState, toolCallId: string, body: Json | undefined) => void) | null = null;
  /** The password `POST /api/auth/login` accepts for any account; a sign-in mints a token into `logins`. */
  password = "fake-password";
  usage: Json = {
    summary: {
      today: { total: 1000, requests: 2, cost: 0.5, hasUncosted: false },
      last7d: { total: 5000, requests: 9, cost: 2.25, hasUncosted: false },
      total: { total: 9000, requests: 15, cost: 4.5, hasUncosted: true },
    },
    groupBy: "date",
    groups: [],
    granularity: "day",
    series: [],
    byAgentSeries: [],
    byModelSeries: [],
    errors: { total: 0, unexpected: 0, topCode: null, recent: [], rows: 0 },
    agentIds: [],
    models: [],
  };
  schedules: Json = { schedules: [], invalidFiles: [] };
  /** Named schedule store behind add/update/rm: name -> the stored item (single-agent tests). */
  readonly scheduleItems = new Map<string, Json>();
  /** Company mode: organizations keyed by org id. */
  readonly orgs = new Map<string, FakeOrgState>();
  /**
   * Each agent's public API settings, keyed `<projectId>/<agentId>`; an agent missing here reads
   * as the server reads one never configured (off, keyed, allow-all, no keys).
   */
  readonly agentApi = new Map<string, FakeAgentApiState>();
  /**
   * What GET /api/admin/settings answers. Its `agentApiEnabled` is also every agent API settings
   * answer's `serverEnabled`, which any member reads.
   */
  adminSettings: Json = {
    proxyForApp: true,
    proxyForAgent: true,
    proxyUrl: null,
    attachmentMaxMb: 100,
    attachmentTotalMb: 120,
    companyMode: false,
    browserExtensionsEnabled: true,
    agentApiEnabled: true,
  };
  /** The admin settings routes answer 403, as for an account that is not an admin. */
  adminForbidden = false;
  /** Every secret POST …/api/keys minted, in order: short and obviously fake, never key-shaped. */
  readonly mintedSecrets: string[] = [];
  private nextKeyOrdinal = 1;
  /**
   * The Agent package routes: the bytes GET …/agents/:a/archive serves, every raw body POST
   * …/agents/import was sent, and how the import answers one (given its query).
   */
  agentArchive = {
    exported: new Uint8Array([0x50, 0x4b, 0x05, 0x06]),
    uploads: [] as Uint8Array[],
    answer: (query: URLSearchParams): { status?: number; body: unknown } => ({
      body: {
        agent: { agentId: query.get("agentId") ?? "imported", name: "Imported" },
        mode: "created",
        version: 1,
        sessions: { imported: 0, skipped: [] },
      },
    }),
  };

  /**
   * The built-in browser (`/api/builtin-browser/*`): answers each request from its method, its
   * path below that prefix, its query and its body. The default is what a server outside the
   * desktop app answers.
   */
  /**
   * What `GET /api/contributions` answers: the plugin server modules running now, none by default.
   * A server older than plugin modules answers no `modules` at all.
   */
  contributions: Json = { modules: [] };

  builtinBrowser: (req: { method: string; path: string; query: URLSearchParams; body?: Json }) => {
    status?: number;
    body?: unknown;
  } = () => ({
    status: 503,
    body: {
      error: {
        code: "browser_unavailable",
        message: "The built-in browser is only available in the desktop app.",
        reason: "not_desktop",
      },
    },
  });

  /**
   * The plugins of the server: the server modules the Project lists (GET …/plugins/installed's
   * rows), the library's packages of Skills or hooks installed on the server (GET /api/plugins),
   * what POST …/plugins/installed answers for a specifier — npm's refusal unless a test says
   * otherwise — and what POST …/plugins/installed/archive answers for an uploaded zip (its body:
   * `dataBase64`, `overwrite`) — an install of a library package unless a test says otherwise.
   * DELETE drops the name from both lists. On an Agent, POST …/agents/:agentId/plugins answers
   * `agentInstall` for the names it was sent — an install with no server module to report unless a
   * test says otherwise — and DELETE …/plugins/:name answers `agentUninstall` for the name, decoded:
   * every part taken off unless a test says otherwise. POST …/plugins/installed/link answers `link`
   * for the directory it names (its body: `dir`, `overwrite`, `force`). An install's answer may
   * be a promise, so a test can hold it open; DELETE …/plugins/installed/runs/:run answers
   * `cancelRun` for the run — no such run unless a test says otherwise.
   */
  plugins: {
    listed: Json[];
    library: Json[];
    agentHooks: Map<string, string[]>;
    install: (
      specifier: string,
    ) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;
    cancelRun: (run: string) => { status?: number; body: unknown };
    archive: (body: Json) => { status?: number; body: unknown };
    agentInstall: (names: string[]) => { status?: number; body: unknown };
    agentUninstall: (name: string) => { status?: number; body: unknown };
    link: (body: Json) => { status?: number; body: unknown };
  } = {
    listed: [],
    library: [],
    agentHooks: new Map(),
    install: (specifier) => ({
      status: 400,
      body: {
        error: { code: "plugin_install_failed", message: `npm: 404 Not Found - ${specifier}` },
      },
    }),
    cancelRun: () => ({
      status: 404,
      body: { error: { code: "install_not_found", message: "No such install is under way." } },
    }),
    archive: () => ({
      status: 201,
      body: { installed: { name: "@acme/notes", version: "1.0.0", library: true, modules: false } },
    }),
    agentInstall: () => ({ body: { skills: [], hooks: [], moduleActions: [] } }),
    agentUninstall: () => ({
      body: { removed: { skills: ["notes"], hooks: [], mcpServers: [], workbenches: [] } },
    }),
    link: (body) => ({
      status: 201,
      body: {
        installed: { name: "@acme/notes", version: null, library: true, modules: false },
        plugins: [
          {
            specifier: "@acme/notes",
            active: false,
            builtin: false,
            modules: [],
            replaces: [],
            linked: true,
            linkPath: String(body.dir),
            everywhere: false,
            machines: [],
            here: false,
          },
        ],
      },
    }),
  };

  private nextSessionOrdinal = 1;
  private nextFollowUpOrdinal = 1;
  private nextEventId = 1;
  /** Answering delay per request (0 = instant); lets a `--timeout` budget expire. */
  latencyMs = 0;
  private readonly subscribers = new Map<string, Subscriber[]>();
  private savedFetch: typeof globalThis.fetch | null = null;
  private savedEnv = new Map<string, string | undefined>();
  private scratch: string | null = null;

  /** A session id in core's shape whose 8-hex tail is unique per ordinal. */
  private mintSessionId(): string {
    const n = this.nextSessionOrdinal++;
    return `session-2026-08-25-10-00-00-${n.toString(16).padStart(8, "0")}`;
  }

  addSession(overrides: Partial<FakeSessionState> = {}): FakeSessionState {
    const sessionId = overrides.sessionId ?? this.mintSessionId();
    const now = "2026-08-25T10:00:00.000Z";
    const state: FakeSessionState = {
      sessionId,
      projectId: "default_project",
      agentId: "default_agent",
      provider: "prov-default",
      modelId: "model-default",
      workspace: "/ws",
      approvalMode: "allow-all",
      archived: false,
      status: "idle",
      createdAt: now,
      lastActiveAt: now,
      tasks: [],
      steers: [],
      followUps: [],
      patches: [],
      aborts: 0,
      ...overrides,
    };
    this.sessions.set(state.sessionId, state);
    return state;
  }

  /** Installs the fetch stub and env pinning; returns the uninstaller. */
  install(): () => void {
    this.savedFetch = globalThis.fetch;
    for (const key of [
      "PENGUIN_API_URL",
      "PENGUIN_API_TOKEN",
      "PENGUIN_HOME",
      "PENGUIN_SESSION_ID",
      "PENGUIN_PROJECT_ID",
      "PENGUIN_AGENT_ID",
      "PENGUIN_ORG_ID",
    ]) {
      this.savedEnv.set(key, process.env[key]);
    }
    this.scratch = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-cli-test-"));
    process.env.PENGUIN_HOME = this.scratch;
    process.env.PENGUIN_API_URL = "http://127.0.0.1:7399";
    delete process.env.PENGUIN_API_TOKEN;
    delete process.env.PENGUIN_SESSION_ID;
    delete process.env.PENGUIN_PROJECT_ID;
    delete process.env.PENGUIN_AGENT_ID;
    delete process.env.PENGUIN_ORG_ID;
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
      this.handle(input, init)) as typeof globalThis.fetch;
    return () => this.uninstall();
  }

  uninstall(): void {
    if (this.savedFetch) globalThis.fetch = this.savedFetch;
    for (const [key, value] of this.savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (this.scratch) fs.rmSync(this.scratch, { recursive: true, force: true });
    for (const subs of this.subscribers.values()) {
      for (const sub of subs) {
        if (!sub.closed) {
          sub.closed = true;
          try {
            sub.controller.close();
          } catch {
            /* already closed */
          }
        }
      }
    }
  }

  /**
   * Serves this fake over HTTP on 127.0.0.1 for a CLI running in another process; nothing in this
   * process is stubbed. Answers stream as they are produced, the SSE stream included, and a
   * client that hangs up cancels its stream.
   */
  async listen(): Promise<{ url: string; close(): Promise<void> }> {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        void (async () => {
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(", "));
          }
          const text = Buffer.concat(chunks).toString("utf8");
          const answer = await this.handle(`http://${req.headers.host ?? "127.0.0.1"}${req.url}`, {
            method: req.method ?? "GET",
            headers,
            ...(text.length > 0 ? { body: text } : {}),
          });
          const out: Record<string, string | string[]> = {};
          answer.headers.forEach((value, key) => {
            if (key !== "set-cookie") out[key] = value;
          });
          const cookies = answer.headers.getSetCookie();
          if (cookies.length > 0) out["set-cookie"] = cookies;
          res.writeHead(answer.status, out);
          if (answer.body === null) {
            res.end();
            return;
          }
          const reader = answer.body.getReader();
          res.on("close", () => void reader.cancel().catch(() => undefined));
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(value);
          }
          res.end();
        })().catch((err: unknown) => res.destroy(err instanceof Error ? err : undefined));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}`,
      close: () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    };
  }

  sessionInfo(s: FakeSessionState): Json {
    return {
      sessionId: s.sessionId,
      projectId: s.projectId,
      agentId: s.agentId,
      provider: s.provider,
      modelId: s.modelId,
      workspace: s.workspace,
      approvalMode: s.approvalMode,
      ...(s.thinkingLevel !== undefined ? { thinkingLevel: s.thinkingLevel } : {}),
      ...(s.title !== undefined ? { title: s.title } : {}),
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      status: s.status,
      pendingApprovalCount: 0,
      pendingFollowUpCount: 0,
      hasTrace: s.tasks.length > 0,
      archived: s.archived,
      ...(s.source !== undefined ? { source: s.source } : {}),
    };
  }

  /** The id of the most recently assigned event: the live tail's cursor. */
  get lastEventId(): string {
    return `${EVENT_EPOCH}-${this.nextEventId - 1}`;
  }

  /** Emits one SSE frame to every subscriber of the session. */
  emit(sessionId: string, data: unknown, event?: string): void {
    const id = `${EVENT_EPOCH}-${this.nextEventId++}`;
    const text =
      `id: ${id}\n` +
      (event !== undefined ? `event: ${event}\n` : "") +
      `data: ${JSON.stringify(data)}\n\n`;
    for (const sub of this.subscribers.get(sessionId) ?? []) {
      if (!sub.closed) sub.controller.enqueue(encoder.encode(text));
    }
  }

  emitServerEvent(sessionId: string, ev: Json): void {
    this.emit(sessionId, ev, "server_event");
  }

  /** Runs one scripted turn: running -> messages -> idle. */
  private runTurn(session: FakeSessionState, messages: unknown[]): void {
    session.status = "running";
    this.emitServerEvent(session.sessionId, this.stateEvent(session));
    for (const msg of messages) this.emit(session.sessionId, msg);
    session.status = "idle";
    this.emitServerEvent(session.sessionId, this.stateEvent(session));
  }

  /**
   * An owed background report arrives: the Session owes one fewer, and the Task the report
   * starts runs as a scripted turn of `messages` — `running`, the records, then `idle`.
   */
  deliverReport(sessionId: string, messages: unknown[]): void {
    const session = this.sessions.get(sessionId)!;
    session.owedReports = Math.max(0, (session.owedReports ?? 0) - 1);
    this.runTurn(session, messages);
  }

  /** The owed background work settles without a report: a fresh idle `task_state`, quiescent. */
  settleReports(sessionId: string): void {
    const session = this.sessions.get(sessionId)!;
    session.owedReports = 0;
    this.emitServerEvent(sessionId, this.stateEvent(session));
  }

  /** A `task_state` event as the server publishes it: the status, and the queue when one waits. */
  private stateEvent(session: FakeSessionState): Json {
    return {
      type: "task_state",
      state: session.status,
      ...(session.status === "idle" && this.quiescenceMarker
        ? { quiescent: (session.owedReports ?? 0) === 0 }
        : {}),
      ...(session.followUps.length > 0
        ? {
            pendingFollowUps: session.followUps.map((f) => ({
              id: f.id,
              text: (f.input as Array<{ text?: string }> | undefined)?.[0]?.text ?? "",
            })),
          }
        : {}),
    };
  }

  /**
   * Ends the run under way (a hung Task, or a compaction) with `messages`, then starts what is
   * queued, oldest first, each as a scripted turn of its own — the server's drain: `idle` with
   * the queue still holding the next one, then that one's `running` without it.
   */
  finishRun(sessionId: string, messages: unknown[] = []): void {
    const session = this.sessions.get(sessionId)!;
    for (const msg of messages) this.emit(sessionId, msg);
    session.status = "idle";
    this.emitServerEvent(sessionId, this.stateEvent(session));
    for (let next = session.followUps.shift(); next; next = session.followUps.shift()) {
      session.tasks.push(next);
      this.runTurn(session, this.onTask(session, next));
    }
  }

  private json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  private error(status: number, code: string, message: string): Response {
    return this.json({ error: { code, message } }, status);
  }

  private badRequest(message: string): Response {
    return this.error(400, "bad_request", message);
  }

  /** The server's refusal of the local API token on a write only a person may make. */
  private humanRequired(): Response {
    return this.error(
      403,
      "human_required",
      "Only the signed-in user can do this, in the app; an API token cannot.",
    );
  }

  // ---- an agent's public API ----

  private handleAgentApi(
    method: string,
    ref: string,
    isKeys: boolean,
    keyId: string | undefined,
    body: Json | undefined,
  ): Response {
    let api = this.agentApi.get(ref);
    if (!api) {
      api = { enabled: false, open: false, approvalMode: "allow-all", keys: [] };
      this.agentApi.set(ref, api);
    }
    if (!isKeys) {
      if (method === "PUT") {
        if (typeof body?.enabled === "boolean") api.enabled = body.enabled;
        if (typeof body?.open === "boolean") api.open = body.open;
        if (typeof body?.approvalMode === "string") api.approvalMode = body.approvalMode;
      }
      return this.json({ api, serverEnabled: this.adminSettings.agentApiEnabled !== false });
    }
    if (keyId === undefined && method === "POST") {
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (name.length < 1 || name.length > 64) return this.badRequest("name is 1-64 characters.");
      const n = this.nextKeyOrdinal++;
      const secret = `penguin_fake-${n}`;
      this.mintedSecrets.push(secret);
      const key = {
        keyId: `key${n}`,
        name,
        prefix: secret.slice(0, 12),
        createdBy: this.userId,
        createdAt: "2026-10-07T10:00:00.000Z",
        lastUsedAt: null,
      };
      api.keys.push(key);
      return this.json({ key, secret }, 201);
    }
    if (keyId !== undefined && method === "DELETE") {
      const kept = api.keys.filter((k) => k.keyId !== keyId);
      if (kept.length === api.keys.length) {
        return this.error(404, "key_not_found", `No key ${keyId}.`);
      }
      api.keys = kept;
      return new Response(null, { status: 204 });
    }
    return this.error(404, "not_found", `No fake route for ${method} …/api/keys`);
  }

  // ---- company mode: state ----

  /** Adds an organization whose CEO (`ceoAgentId`, default `ceo`) is its first employee; `overrides` win. */
  addOrg(overrides: Partial<FakeOrgState> & { orgId: string }): FakeOrgState {
    const org: FakeOrgState = {
      projectId: "default_project",
      name: overrides.orgId,
      mission: "",
      status: "active",
      createdBy: "user:admin",
      timezone: "UTC",
      language: "en",
      ceoAgentId: "ceo",
      spend: { period: ORG_PERIOD, cost: 0 },
      employees: [],
      calendar: new Map(),
      calendarInvalidFiles: [],
      calendarWarnings: [],
      tickets: new Map(),
      ticketInvalidFiles: [],
      channels: new Map(),
      handbook: new Map([["README.md", `# ${overrides.name ?? "Org"} — organization handbook\n`]]),
      desks: new Map(),
      unpriced: false,
      proposals: new Map(),
      ...overrides,
    };
    this.orgs.set(org.orgId, org);
    // The all-hands channel is created with the organization and holds everyone implicitly.
    if (!org.channels.has(DEFAULT_CHANNEL_ID)) {
      this.addChannel(org.orgId, DEFAULT_CHANNEL_ID, {
        name: "All hands",
        everyone: true,
        createdBy: "system",
      });
    }
    if (!org.employees.some((e) => e.agentId === org.ceoAgentId)) {
      this.addEmployee(org.orgId, { agentId: org.ceoAgentId, title: "CEO", reportsTo: null });
    }
    return org;
  }

  /** Adds a channel (the `channel.toml` shape); the creator is its only member unless `members` says otherwise. */
  addChannel(
    orgId: string,
    channelId: string,
    overrides: Partial<FakeChannelState> = {},
  ): FakeChannelState {
    const org = this.orgs.get(orgId)!;
    const channel: FakeChannelState = {
      channelId,
      name: channelId,
      purpose: "",
      everyone: false,
      archived: false,
      createdBy: "user:admin",
      createdAt: ORG_NOW,
      members: [],
      messages: [],
      unread: 0,
      mentionsMe: 0,
      ...overrides,
    };
    org.channels.set(channelId, channel);
    return channel;
  }

  /**
   * Adds an employee (OrgEmployeeItem shape; `reportsTo` defaults to the CEO). An employee
   * is an Agent, so one is listed under /agents as well when it is not already. The workspace
   * defaults the way the server does: the CEO's partition is `ceo`, everyone else's is named
   * after its Agent id, and the shared root is nobody's desk.
   */
  addEmployee(orgId: string, item: Json & { agentId: string }): Json {
    const org = this.orgs.get(orgId)!;
    if (!this.agents.some((a) => a.agentId === item.agentId)) {
      this.agents.push({
        agentId: item.agentId,
        name: String(item.name ?? item.agentId),
        description: "",
        sessionCount: 0,
        activeSessionCount: 0,
        sessionActivity: [],
      });
    }
    const employee: Json = {
      name: item.agentId,
      title: "Employee",
      reportsTo: item.agentId === org.ceoAgentId ? null : org.ceoAgentId,
      workspace: item.agentId === org.ceoAgentId ? "ceo" : item.agentId,
      resolvedWorkspace: `/shared/${item.agentId}`,
      state: "idle",
      spend: { own: 0, cumulative: 0 },
      ...item,
    };
    org.employees.push(employee);
    return employee;
  }

  /** Adds a ticket record (the detail shape minus `body`; a `rawBody` stands in for a body supplied whole). */
  addTicket(orgId: string, item: Json & { ticketId: string }): Json {
    const org = this.orgs.get(orgId)!;
    const ticket: Json = {
      title: item.ticketId,
      status: "proposed",
      owner: "user:admin",
      notify: ["user:admin"],
      priority: "P1",
      sessions: [],
      history: [],
      running: false,
      cost: 0,
      goal: "",
      acceptanceCriteria: "",
      progress: [],
      result: "",
      rolledUpCost: 0,
      ...item,
    };
    org.tickets.set(item.ticketId, ticket);
    return ticket;
  }

  /** Appends a channel message (OrgChannelMessage shape) at the fake's clock unless `time` is given. */
  addMessage(
    orgId: string,
    msg: Json & { sender: string; text: string },
    channelId: string = DEFAULT_CHANNEL_ID,
  ): Json {
    const channel = this.orgs.get(orgId)!.channels.get(channelId)!;
    const message: Json = {
      id: `msg-2026-09-02-10-00-00-${(channel.messages.length + 1).toString(16).padStart(8, "0")}`,
      time: ORG_NOW,
      hop: 0,
      mentions: mentionsOf(msg.text),
      ...msg,
    };
    channel.messages.push(message);
    return message;
  }

  private orgSummary(org: FakeOrgState): Json {
    const tickets = [...org.tickets.values()];
    const inState = (state: string): number =>
      org.employees.filter((e) => e.state === state).length;
    return {
      projectId: org.projectId,
      orgId: org.orgId,
      name: org.name,
      mission: org.mission,
      status: org.status,
      employeeCount: org.employees.length,
      runningCount: inState("running"),
      pausedCount: inState("paused"),
      openTickets: tickets.filter((x) => OPEN_COLUMNS.includes(String(x.status))).length,
      blockedTickets: tickets.filter((x) => isNonEmptyString(x.blocked)).length,
      createdBy: org.createdBy,
      spend: org.spend,
      ...(org.invalid !== undefined ? { invalid: org.invalid } : {}),
    };
  }

  private orgDetail(org: FakeOrgState): Json {
    const tickets = [...org.tickets.values()];
    return {
      ...this.orgSummary(org),
      settings: {
        name: org.name,
        mission: org.mission,
        status: org.status,
        timezone: org.timezone,
        approvalMode: "allow-all",
        mentionChainLimit: 3,
        budgetWarnRatio: 0.8,
        budgetPauseRatio: 1,
        createdBy: org.createdBy,
        language: org.language,
      },
      board: Object.fromEntries(
        TICKET_COLUMNS.map((column) => [column, tickets.filter((x) => x.status === column).length]),
      ),
      today: [],
      pending: {
        mentions: 0,
        reviewTickets: tickets.filter((x) => x.status === "review").map((x) => this.ticketItem(x)),
        blockedByMe: [],
      },
      recentMessages: (org.channels.get(DEFAULT_CHANNEL_ID)?.messages ?? []).slice(-5),
      alerts: [],
      ...(org.ceoDeskSessionId !== undefined ? { ceoDeskSessionId: org.ceoDeskSessionId } : {}),
    };
  }

  private ticketItem(rec: Json): Json {
    return Object.fromEntries(
      TICKET_ITEM_KEYS.filter((key) => rec[key] !== undefined).map((key) => [key, rec[key]]),
    );
  }

  private ticketDetail(org: FakeOrgState, rec: Json): Json {
    return {
      ...this.ticketItem(rec),
      goal: rec.goal,
      acceptanceCriteria: rec.acceptanceCriteria,
      progress: rec.progress,
      result: rec.result,
      history: rec.history,
      body: this.ticketBody(rec),
      children: [...org.tickets.values()]
        .filter((x) => x.parent === rec.ticketId)
        .map((x) => x.ticketId),
      rolledUpCost: rec.rolledUpCost,
      sessionItems: (rec.sessions as string[]).map((sessionId) => {
        const s = this.sessions.get(sessionId);
        return { sessionId, agentId: s?.agentId ?? "", status: s?.status ?? "idle" };
      }),
    };
  }

  /** The ticket file as the server writes it: YAML frontmatter, then the sections (or the supplied body). */
  private ticketBody(rec: Json): string {
    const front = [
      `title: ${rec.title}`,
      `status: ${rec.status}`,
      `owner: ${rec.owner}`,
      ...(rec.parent !== undefined ? [`parent: ${rec.parent}`] : []),
      `notify: [${(rec.notify as string[]).join(", ")}]`,
      `priority: ${rec.priority}`,
      ...(rec.due !== undefined ? [`due: ${rec.due}`] : []),
      ...(isNonEmptyString(rec.blocked) ? [`blocked: ${rec.blocked}`] : []),
      ...(isNonEmptyString(rec.blockedBy) ? [`blocked_by: ${rec.blockedBy}`] : []),
      `sessions: [${(rec.sessions as string[]).join(", ")}]`,
      `history:`,
      ...(rec.history as Json[]).map(
        (h) =>
          `  - {at: ${h.at}, by: ${h.by}, action: ${h.action}${h.note !== undefined ? `, note: ${h.note}` : ""}}`,
      ),
    ].join("\n");
    const sections =
      typeof rec.rawBody === "string"
        ? rec.rawBody.trimEnd()
        : [
            `## Goal\n${rec.goal}`,
            `## Acceptance criteria\n${rec.acceptanceCriteria}`,
            `## Progress\n${(rec.progress as string[]).map((line) => `- ${line}`).join("\n")}`,
            `## Result\n${rec.result}`,
          ].join("\n\n");
    return `---\n${front}\n---\n\n${sections}\n`;
  }

  /**
   * Who a write is attributed to: the calling employee when the body names one, else the
   * calling session's Agent (an unknown session is a 404, never a silent fallback), else the
   * token's user. `agentId` wins, as it does on the server.
   */
  private actorOf(body: Json | undefined): FakeCaller {
    return this.callerOf(body?.agentId, body?.sessionId);
  }

  /**
   * The same claim on a read, where there is no body to carry it: `?sessionId=` / `?agentId=`
   * are how a desk or ticket session asks "which channels am I in". The CLI appends them on
   * every channel read and on the member DELETE.
   */
  private callerOfQuery(url: URL): FakeCaller {
    return this.callerOf(
      url.searchParams.get("agentId") ?? undefined,
      url.searchParams.get("sessionId") ?? undefined,
    );
  }

  /** The Agent id first, the session second: the order the server resolves an operator in. */
  private callerOf(agentId: unknown, sessionId: unknown): FakeCaller {
    if (isNonEmptyString(agentId)) {
      return {
        ok: true,
        principal: `agent:${agentId}`,
        agentId,
        ...(isNonEmptyString(sessionId) ? { sessionId } : {}),
      };
    }
    return this.callerOfSession(sessionId);
  }

  /**
   * Who a call is attributed to: the named session's Agent, else the token's user. An unknown
   * session is a 404 here where the server would quietly fall back to the user — the fake is
   * strict on purpose, so a test that mistypes a session id says so.
   */
  private callerOfSession(sessionId: unknown): FakeCaller {
    const me = { ok: true, principal: `user:${this.userId}`, agentId: null } as const;
    if (sessionId === undefined) return me;
    if (!isNonEmptyString(sessionId))
      return { ok: false, res: this.badRequest("sessionId must be a string.") };
    const session = this.sessions.get(sessionId);
    if (!session) {
      return {
        ok: false,
        res: this.error(404, "session_not_found", `Session does not exist: ${sessionId}`),
      };
    }
    return {
      ok: true,
      principal: `agent:${session.agentId}`,
      agentId: session.agentId,
      sessionId,
    };
  }

  /** A calendar body's validated fields (POST and PUT share them), or the 400. */
  private calendarFields(
    body: Json | undefined,
  ): { ok: true; value: Json } | { ok: false; res: Response } {
    if (typeof body?.enabled !== "boolean")
      return { ok: false, res: this.badRequest("enabled must be a boolean.") };
    if (!isNonEmptyString(body.prompt))
      return { ok: false, res: this.badRequest("prompt is required.") };
    if (!isNonEmptyString(body.startAt))
      return { ok: false, res: this.badRequest("startAt is required.") };
    const value: Json = { prompt: body.prompt, enabled: body.enabled, startAt: body.startAt };
    for (const key of ["title", "period", "endAt"]) {
      if (isNonEmptyString(body[key])) value[key] = body[key];
    }
    return { ok: true, value };
  }

  private openDesk(org: FakeOrgState, employee: Json, created: boolean): Json {
    const s = this.addSession({ agentId: String(employee.agentId) });
    const desk = {
      sessionId: s.sessionId,
      workspace: String(employee.resolvedWorkspace ?? "/shared"),
      openedAt: ORG_NOW,
    };
    org.desks.set(String(employee.agentId), desk);
    return { agentId: employee.agentId, ...desk, created };
  }

  // ---- company mode: routes (the contract of the server's organizations.ts) ----

  private handleOrganizations(
    method: string,
    projectId: string,
    rest: string,
    url: URL,
    body: Json | undefined,
  ): Response | Promise<Response> {
    if (rest === "") {
      if (method === "POST") {
        const orgId = body?.orgId;
        if (!isNonEmptyString(orgId) || orgId.length < 2)
          return this.badRequest("orgId is required.");
        if (!isNonEmptyString(body?.mission)) return this.badRequest("mission is required.");
        if (this.orgs.has(orgId)) {
          return this.error(409, "org_exists", `Organization id is already taken: ${orgId}`);
        }
        const org = this.addOrg({
          orgId,
          projectId,
          mission: body.mission,
          ...(isNonEmptyString(body.name) ? { name: body.name } : {}),
          ...(body.language === "zh" || body.language === "en" ? { language: body.language } : {}),
        });
        // Creation opens the CEO's desk and starts the initialization run.
        const ceo = org.employees.find((e) => e.agentId === org.ceoAgentId)!;
        // The CEO's chart entry carries the whole company's budget: the request's value,
        // or the server's default when the caller sent none.
        if (body.ceoBudget !== undefined && typeof body.ceoBudget !== "number") {
          return this.badRequest("ceoBudget must be a number.");
        }
        if (typeof body.ceoBudget === "number" && body.ceoBudget < 0) {
          return this.badRequest("ceoBudget must not be negative.");
        }
        ceo.budget = typeof body.ceoBudget === "number" ? body.ceoBudget : DEFAULT_CEO_BUDGET;
        org.ceoDeskSessionId = String(this.openDesk(org, ceo, true).sessionId);
        return this.json(this.orgDetail(org), 201);
      }
      const organizations = [...this.orgs.values()]
        .filter((o) => o.projectId === projectId)
        .map((o) => this.orgSummary(o));
      return this.json({ organizations });
    }

    const segments = rest.split("/").map(decodeURIComponent);
    const orgId = segments[0]!;
    const org = this.orgs.get(orgId);
    if (!org || org.projectId !== projectId) {
      return this.error(404, "org_not_found", `Organization does not exist: ${orgId}`);
    }
    const [, a, b, c] = segments;

    if (a === undefined) {
      if (method === "GET") return this.json(this.orgDetail(org));
      if (method === "PATCH") {
        for (const key of ["name", "mission", "timezone"] as const) {
          if (isNonEmptyString(body?.[key])) org[key] = body[key];
        }
        if (body?.status === "active" || body?.status === "paused") org.status = body.status;
        return this.json(this.orgDetail(org).settings);
      }
      if (method === "DELETE") {
        this.orgs.delete(orgId);
        return new Response(null, { status: 204 });
      }
    }

    if (a === "chart" && b === undefined && method === "GET") {
      return this.json({ ceoAgentId: org.ceoAgentId, employees: org.employees });
    }

    if (a === "employees") {
      if (b === undefined) {
        if (method !== "POST")
          return this.error(404, "not_found", `No fake route for ${method} ${url.pathname}`);
        const agentId = body?.agentId;
        const newAgent = body?.newAgent as Json | undefined;
        if ((agentId === undefined) === (newAgent === undefined)) {
          return this.badRequest("Pass exactly one of agentId and newAgent.");
        }
        if (!isNonEmptyString(body?.title)) return this.badRequest("title is required.");
        if (!isNonEmptyString(body?.reportsTo)) return this.badRequest("reportsTo is required.");
        const id = agentId !== undefined ? agentId : newAgent?.agentId;
        if (!isNonEmptyString(id) || id.length < 2) return this.badRequest("agentId is required.");
        if (org.employees.some((e) => e.agentId === id)) {
          return this.error(409, "employee_exists", `${id} is already an employee.`);
        }
        if (agentId !== undefined && !this.agents.some((x) => x.agentId === id)) {
          return this.error(404, "agent_not_found", `Agent does not exist: ${id}`);
        }
        if (!org.employees.some((e) => e.agentId === body?.reportsTo)) {
          return this.badRequest(
            `Invalid employee tree: ${String(body?.reportsTo)} is not an employee.`,
          );
        }
        const employee = this.addEmployee(orgId, {
          agentId: id,
          ...(isNonEmptyString(newAgent?.name) ? { name: newAgent.name } : {}),
          title: body.title,
          reportsTo: body.reportsTo,
          ...(isNonEmptyString(body.workspace) ? { workspace: body.workspace } : {}),
          ...(typeof body.budget === "number" ? { budget: body.budget } : {}),
          ...(typeof body.duties === "string" ? { duties: body.duties } : {}),
          ...(body.model !== undefined && body.model !== null ? { model: body.model } : {}),
        });
        return this.json(employee, 201);
      }
      const employee = org.employees.find((e) => e.agentId === b);
      if (!employee) return this.error(404, "employee_not_found", `${b} is not an employee.`);
      if (c === undefined && method === "PATCH") {
        for (const key of ["title", "reportsTo", "workspace", "duties"]) {
          if (typeof body?.[key] === "string") employee[key] = body[key];
        }
        if (body?.budget === null) delete employee.budget;
        else if (typeof body?.budget === "number") employee.budget = body.budget;
        if (body?.model === null) delete employee.model;
        else if (body?.model !== undefined) employee.model = body.model;
        return this.json(employee);
      }
      if (c === "avatar" && method === "PUT") {
        const avatar = body?.avatar;
        if (avatar === null) delete employee.avatarRev;
        else if (typeof avatar === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(avatar))
          employee.avatarRev = `rev-${avatar.length}`;
        else return this.error(400, "bad_request", "avatar must be a png, jpeg or webp data URL");
        return this.json(employee);
      }
      if (c === undefined && method === "DELETE") {
        if (b === org.ceoAgentId)
          return this.error(409, "ceo_cannot_leave", "The CEO cannot leave.");
        org.employees.splice(org.employees.indexOf(employee), 1);
        return new Response(null, { status: 204 });
      }
      if (c === "desk" && method === "GET") {
        const existing = org.desks.get(String(b));
        if (existing) return this.json({ agentId: b, ...existing, created: false });
        return this.json(this.openDesk(org, employee, true));
      }
      if (c === "desk" && method === "POST")
        return this.json(this.openDesk(org, employee, true), 201);
    }

    if (a === "calendar") {
      if (b === undefined) {
        if (method === "POST") {
          const agentId = body?.agentId;
          const name = body?.name;
          if (!isNonEmptyString(agentId) || !isNonEmptyString(name)) {
            return this.badRequest("agentId and name are required.");
          }
          if (!org.employees.some((e) => e.agentId === agentId)) {
            return this.error(404, "employee_not_found", `${agentId} is not an employee.`);
          }
          const fields = this.calendarFields(body);
          if (!fields.ok) return fields.res;
          const key = `${agentId}/${name}`;
          if (org.calendar.has(key)) {
            return this.error(
              409,
              "calendar_event_exists",
              `Calendar event already exists: ${key}`,
            );
          }
          const item = this.calendarItem(org, agentId, name, fields.value);
          org.calendar.set(key, item);
          return this.json(this.calendarWrite(org, item), 201);
        }
        return this.json({
          events: [...org.calendar.values()],
          invalidFiles: org.calendarInvalidFiles,
        });
      }
      if (c !== undefined) {
        const key = `${b}/${c}`;
        const stored = org.calendar.get(key);
        if (!stored) {
          return this.error(
            404,
            "calendar_event_not_found",
            `Calendar event does not exist: ${key}`,
          );
        }
        if (method === "GET") return this.json(stored);
        if (method === "PUT") {
          const fields = this.calendarFields(body);
          if (!fields.ok) return fields.res;
          const item = this.calendarItem(org, b!, c, fields.value);
          org.calendar.set(key, item);
          return this.json(this.calendarWrite(org, item));
        }
        if (method === "DELETE") {
          org.calendar.delete(key);
          return new Response(null, { status: 204 });
        }
      }
    }

    if (a === "tickets") {
      if (b === undefined) {
        if (method === "POST") return this.createTicket(org, body ?? {});
        const columns = Object.fromEntries(
          TICKET_COLUMNS.map((column) => [
            column,
            [...org.tickets.values()]
              .filter((x) => x.status === column)
              .map((x) => this.ticketItem(x)),
          ]),
        );
        return this.json({ columns, invalidFiles: org.ticketInvalidFiles });
      }
      if (!isTicketId(b)) return this.badRequest("Invalid ticket id.");
      const rec = org.tickets.get(b);
      if (!rec) return this.error(404, "ticket_not_found", `Ticket does not exist: ${b}`);
      if (c === undefined && method === "GET") return this.json(this.ticketDetail(org, rec));
      if (c === undefined && method === "PUT") {
        const actor = this.actorOf(body);
        if (!actor.ok) return actor.res;
        for (const key of ["title", "notify", "priority", "goal", "acceptanceCriteria", "result"]) {
          if (body?.[key] !== undefined) rec[key] = body[key];
        }
        for (const key of ["owner", "parent", "due"]) {
          if (body?.[key] === null) delete rec[key];
          else if (typeof body?.[key] === "string") rec[key] = body[key];
        }
        return this.json(this.ticketDetail(org, rec));
      }
      if (c !== undefined && method === "POST") return this.ticketAction(org, rec, c, body);
    }

    if (a === "handbook" && b === "files") {
      const rel = segments.slice(3).join("/");
      if (rel === "") {
        if (method !== "GET") return this.error(404, "not_found", "No such route.");
        const files = [...org.handbook.entries()]
          .map(([path, content]) => ({
            path,
            size: Buffer.byteLength(content),
            updatedAt: "2026-09-02T10:00:00.000Z",
          }))
          .sort((x, y) =>
            x.path === "README.md" ? -1 : y.path === "README.md" ? 1 : x.path.localeCompare(y.path),
          );
        return this.json({ files });
      }
      if (
        !/^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/){0,7}[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(rel)
      ) {
        return this.badRequest(`${rel} is not a handbook path.`);
      }
      if (method === "GET") {
        const content = org.handbook.get(rel);
        if (content === undefined) {
          return this.error(404, "handbook_file_not_found", `${rel} is not in the handbook.`);
        }
        return this.json({ path: rel, content });
      }
      if (method === "PUT") {
        if (typeof body?.content !== "string") return this.badRequest("content is required.");
        org.handbook.set(rel, body.content);
        return this.json({ path: rel, content: body.content });
      }
      if (method === "DELETE") {
        if (rel === "README.md") {
          return this.error(
            400,
            "handbook_index_required",
            "The handbook index (README.md) cannot be deleted.",
          );
        }
        if (!org.handbook.has(rel)) {
          return this.error(404, "handbook_file_not_found", `${rel} is not in the handbook.`);
        }
        org.handbook.delete(rel);
        return new Response(null, { status: 204 });
      }
    }

    if (a === "channels") return this.handleChannels(method, org, segments.slice(2), url, body);

    if (a === "finance" && b === undefined && method === "GET") {
      const period = url.searchParams.get("period") ?? ORG_PERIOD;
      if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(period))
        return this.badRequest("period must be yyyy-mm.");
      const employees = org.employees.map((e) => {
        const spend = e.spend as { own: number; cumulative: number; ratio?: number };
        return {
          agentId: e.agentId,
          name: e.name,
          title: e.title,
          reportsTo: e.reportsTo,
          own: spend.own,
          cumulative: spend.cumulative,
          ...(e.budget !== undefined ? { budget: e.budget } : {}),
          ...(spend.ratio !== undefined ? { ratio: spend.ratio } : {}),
          warned: false,
          paused: e.state === "paused",
        };
      });
      const tickets = [...org.tickets.values()].map((x) => ({
        ticketId: x.ticketId,
        title: x.title,
        status: x.status,
        ...(x.parent !== undefined ? { parent: x.parent } : {}),
        cost: x.cost,
        rolledUp: x.rolledUpCost,
      }));
      return this.json({
        period,
        currency: "USD",
        employees,
        tickets,
        daily: [],
        alerts: [],
        total: employees.reduce((sum, e) => sum + e.own, 0),
        unpriced: org.unpriced,
      });
    }

    if (a === "proposals") return this.handleProposals(method, org, b, c, segments[4], body, url);
    if (a === "actions") return this.handleActions(method, org, b, c, body, url);

    return this.error(404, "not_found", `No fake route for ${method} ${url.pathname}`);
  }

  // ---- company mode: the Action registry (company-proposals' `…/actions`) ----

  /**
   * `POST …/actions/<key>/runs`, reduced to what the CLI tests look at: a proposal Action is
   * answered by the proposal route it stands for (the old write, so the ledger state the tests
   * read moves the same way), wrapped as `{ run, result }`. A key in `actionConflicts` is
   * ambiguous; an organization without the plugin answers a plain 404.
   */
  private async handleActions(
    method: string,
    org: FakeOrgState,
    key: string | undefined,
    tail: string | undefined,
    body: Json | undefined,
    url: URL,
  ): Promise<Response> {
    if (org.proposals === undefined) {
      return this.error(404, "not_found", `No route for ${method} ${url.pathname}`);
    }
    if (method !== "POST" || key === undefined || tail !== "runs") {
      return this.error(404, "not_found", `No fake route for ${method} ${url.pathname}`);
    }
    const conflict = org.actionConflicts?.[key];
    if (conflict !== undefined) {
      return this.json(
        {
          error: {
            code: "action_ambiguous",
            message: `${conflict.length} bound action contributions answer ${key}.`,
            contributions: conflict.map((id) => ({
              contribution: id,
              route: `POST …/actions/by-id/${id}/runs`,
              cli: `penguin org action exec ${id}`,
            })),
          },
        },
        409,
      );
    }
    const subject = String(body?.subject ?? "");
    const params = (body?.params ?? {}) as Record<string, Json>;
    const claims: Json = {
      ...(isNonEmptyString(body?.sessionId) ? { sessionId: body.sessionId } : {}),
      ...(isNonEmptyString(body?.agentId) ? { agentId: body.agentId } : {}),
    };
    const [kind, id = ""] = subject.split(":");
    const [n, rest] = id.split("/");
    const route = (
      m: string,
      b: string | undefined,
      c?: string,
      d?: string,
      sent: Json = params,
    ): Response | Promise<Response> =>
      // The old implement route read the implementer from `agentId`: the parameter wins over the claim.
      this.handleProposals(m, org, b, c, d, { ...claims, ...sent }, url);
    let answer: Response | Promise<Response>;
    switch (key) {
      case "proposal.create":
        answer = route("POST", undefined);
        break;
      case "proposal.publish":
        answer = route("PUT", n);
        break;
      case "proposal.brief":
        answer = route("PUT", n, "brief");
        break;
      case "proposal.ready":
      case "proposal.approve":
      case "proposal.merged":
      case "proposal.reject":
        answer = route("POST", n, key.slice("proposal.".length));
        break;
      case "proposal.implement": {
        const { agent, ...others } = params;
        answer = route("POST", n, "implement", undefined, {
          ...others,
          ...(agent !== undefined ? { agentId: agent } : {}),
        });
        break;
      }
      case "proposal.impl":
        answer = route("PUT", n, "impl");
        break;
      case "proposal.material":
        answer = route("POST", n, "materials");
        break;
      case "proposal.feedback":
        answer = route("POST", n, "feedback");
        break;
      case "proposal.conclude":
        answer = route("POST", n, "discussions", rest);
        break;
      case "proposal.requestChanges":
        answer = route("POST", n, "comments", "request");
        break;
      case "proposal.resolve":
        answer = route("POST", n, "comments", rest);
        break;
      case "target.register":
        answer = route("POST", "deployments");
        break;
      default:
        return this.error(
          404,
          "action_not_found",
          `No Action ${key} in this organization (${kind}).`,
        );
    }
    const res = await answer;
    if (!res.ok) return res;
    const result = (await res.json()) as Json;
    return this.json({
      run: {
        id: "fake-run",
        key,
        subject,
        params,
        via: body?.via ?? "api",
        outcome: "succeeded",
      },
      result,
    });
  }

  // ---- company mode: proposals (the company-proposals plugin's routes) ----

  /** Adds a proposal (ProposalDetail shape) to an organization whose plugin is installed. */
  addProposal(orgId: string, item: Json & { number: number }): Json {
    const org = this.orgs.get(orgId)!;
    if (org.proposals === undefined) org.proposals = new Map();
    const proposal: Json = {
      title: `Proposal ${item.number}`,
      status: "drafting",
      revision: 0,
      author: "dev1",
      implementer: null,
      delegatedBy: "admin",
      createdAt: ORG_NOW,
      updatedAt: ORG_NOW,
      unread: 0,
      pendingComments: 0,
      materials: [],
      approvedRevision: null,
      brief: "",
      root: "",
      scope: [],
      tests: [],
      sections: [],
      comments: [],
      events: [],
      sessions: [],
      discussions: [],
      seq: 0,
      ...item,
    };
    org.proposals.set(item.number, proposal);
    return proposal;
  }

  /**
   * The plugin's contract, reduced to what the CLI tests look at: every write answers the
   * proposal's detail, `publish` splits the Markdown into `## ` sections and bumps the
   * revision, and an organization without the plugin answers nothing but a plain 404.
   */
  private handleProposals(
    method: string,
    org: FakeOrgState,
    b: string | undefined,
    c: string | undefined,
    d: string | undefined,
    body: Json | undefined,
    url: URL,
  ): Response {
    const proposals = org.proposals;
    if (proposals === undefined) {
      return this.error(404, "not_found", `No route for ${method} ${url.pathname}`);
    }
    const list = (): Json[] => [...proposals.values()];
    if (b === undefined) {
      if (method === "POST") {
        if (!isNonEmptyString(body?.brief)) return this.badRequest("brief is required.");
        // The author defaults to the calling employee; a person has to name one.
        const author = isNonEmptyString(body?.author)
          ? body.author
          : isNonEmptyString(body?.agentId)
            ? body.agentId
            : null;
        if (author === null) return this.badRequest("author is required.");
        const number = proposals.size + 1;
        const created = this.addProposal(org.orgId, {
          number,
          author,
          brief: body.brief,
          ...(isNonEmptyString(body.title) ? { title: body.title } : {}),
          events: [{ seq: 1, at: ORG_NOW, kind: "created", by: "user:admin" }],
          seq: 1,
        });
        return this.json(created, 201);
      }
      return this.json({ proposals: list() });
    }
    if (b === "graph" && method === "GET") {
      return org.proposalGraph === undefined
        ? this.error(409, "graph_not_configured", "The PR graph has no delivery repository.")
        : this.json(org.proposalGraph);
    }
    if (b === "deployments") {
      const registry: Json[] = (org.proposalDeployments ??= []);
      if (method === "POST") {
        if (!isNonEmptyString(body?.id)) return this.badRequest("id is required.");
        const id = body.id;
        if (registry.some((d) => d.id === id)) {
          return this.error(
            409,
            "deployment_registered",
            `The deployment id ${id} is registered already.`,
          );
        }
        const url = isNonEmptyString(body.url) ? body.url : null;
        registry.push({
          id,
          url,
          installId: url === null ? null : `${id}-id`,
          registeredAt: ORG_NOW,
          by: isNonEmptyString(body.agentId) ? `agent:${body.agentId}` : "user:admin",
        });
      }
      return this.json({ deployments: registry });
    }
    if (b === "test-groups" && method === "GET") {
      return this.json({
        groups: [
          { id: "unit", description: "one module in isolation, no I/O" },
          { id: "e2e", description: "the product end to end" },
        ],
      });
    }
    const number = Number(b);
    const proposal = proposals.get(number);
    if (!proposal) {
      return this.error(404, "proposal_not_found", `Proposal does not exist: #${b}`);
    }
    const bump = (kind: string, extra: Json = {}): Json => {
      const seq = Number(proposal.seq) + 1;
      proposal.seq = seq;
      proposal.events = [
        ...(proposal.events as Json[]),
        {
          seq,
          at: ORG_NOW,
          kind,
          by: isNonEmptyString(body?.agentId) ? `agent:${body.agentId}` : "user:admin",
          ...extra,
        },
      ];
      return proposal;
    };
    if (c === undefined) {
      if (method === "GET") return this.json(proposal);
      if (method === "PUT") {
        if (!isNonEmptyString(body?.markdown)) return this.badRequest("markdown is required.");
        const revision = Number(proposal.revision) + 1;
        const title = /^title:\s*(.+)$/m.exec(body.markdown)?.[1]?.trim();
        const sections = [
          ...body.markdown.matchAll(/^## (.+)$\n+([\s\S]*?)(?=^## |$(?![\r\n]))/gm),
        ].map((m, i) => ({
          id: `s${i + 1}`,
          heading: m[1]!.trim(),
          paragraphs: m[2]!
            .split(/\n\s*\n/)
            .map((t) => t.trim())
            .filter((t) => t !== "")
            .map((text, j) => ({ id: `p${i + 1}-${j + 1}`, text })),
        }));
        Object.assign(proposal, { revision, sections, ...(title !== undefined ? { title } : {}) });
        return this.json(bump("revised", { revision }));
      }
    }
    if (method === "PUT" && c === "impl" && d === undefined) {
      const pair = body?.head !== undefined && body?.base !== undefined;
      if (!isNonEmptyString(body?.url) && !pair)
        return this.badRequest("Name the impl: head and base, url, or both.");
      let label: string | null = null;
      if (isNonEmptyString(body?.url)) {
        const m = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(body.url);
        if (m === null) return this.badRequest(`Not a GitHub pull request URL: ${body.url}`);
        label = `${m[1]}/${m[2]}#${m[3]}`;
        proposal.implPr = { url: body.url, label, by: "user:admin", at: ORG_NOW };
      }
      proposal.impl = {
        head: pair ? body.head : null,
        base: pair ? body.base : null,
        pr: isNonEmptyString(body?.url) ? body.url : null,
        by: "user:admin",
        at: ORG_NOW,
      };
      return this.json(bump("material_added", { text: `impl ${label ?? "branch"}` }));
    }
    if (method === "GET" && c === "impl" && d === "diff") {
      if (proposal.implDiff === undefined)
        return this.error(409, "no_impl", `Proposal #${String(proposal.number)} has no impl.`);
      return this.json(proposal.implDiff);
    }
    if (method === "PUT" && c === "brief" && d === undefined) {
      if (!isNonEmptyString(body?.brief)) return this.badRequest("brief is required.");
      proposal.brief = body.brief.trim();
      return this.json(bump("brief_edited", { text: proposal.brief }));
    }
    if (method === "GET" && c === "comments" && d === undefined) {
      // The comments the caller may see, with the text marked the way the plugin marks it
      // for an agent: `⟦<id>⟧…⟦/<id>⟧` around each passage, then the comments by id.
      const pending = url.searchParams.get("pending") === "1";
      const all = proposal.comments as Array<Record<string, Json>>;
      const comments = pending
        ? all.filter((x) => x.batchId !== null && x.resolved === undefined)
        : all;
      return this.json({
        number,
        comments,
        text: markedProposalText(proposal as Record<string, Json>, comments),
      });
    }
    if (method !== "POST") return this.error(404, "not_found", "No such route.");
    switch (c) {
      case "ready":
      case "approved":
      case "approve":
      case "merged":
      case "reject": {
        const status =
          c === "approve"
            ? "approved"
            : c === "reject"
              ? "rejected"
              : c === "ready"
                ? "ready"
                : "merged";
        if (c === "reject" && !isNonEmptyString(body?.reason)) {
          return this.badRequest("reason is required.");
        }
        proposal.status = status;
        return this.json(bump(status));
      }
      case "implement": {
        // No implementer named = the author builds its own proposal.
        const implementer = isNonEmptyString(body?.agentId)
          ? body.agentId
          : String(proposal.author);
        const s = this.addSession({ agentId: implementer });
        proposal.implementer = implementer;
        proposal.sessions = [...(proposal.sessions as string[]), String(s.sessionId)];
        return this.json(bump("implementation_started"));
      }
      case "materials": {
        if (!isNonEmptyString(body?.kind) || !isNonEmptyString(body?.url)) {
          return this.badRequest("kind and url are required.");
        }
        const label = isNonEmptyString(body.label) ? body.label : body.url;
        proposal.materials = [
          ...(proposal.materials as Json[]),
          { kind: body.kind, label, url: body.url, by: "agent:dev1", at: ORG_NOW },
        ];
        return this.json(bump("material_added", { text: label }));
      }
      case "feedback": {
        if (!isNonEmptyString(body?.text)) return this.badRequest("text is required.");
        return this.json(
          bump(body.runtime === true ? "runtime_feedback" : "feedback", { text: body.text }),
        );
      }
      case "discussions": {
        // `…/discussions/:sessionId/conclude`: the conclusion lands on the discussion, once.
        const discussion = (proposal.discussions as Json[]).find((x) => x.sessionId === d);
        if (d === undefined || !discussion) {
          return this.error(404, "discussion_not_found", `No discussion ${d ?? ""}.`);
        }
        if (!isNonEmptyString(body?.text)) return this.badRequest("text is required.");
        discussion.concluded = { by: "user:admin", at: ORG_NOW, text: body.text };
        return this.json(bump("discussion_concluded", { text: body.text }));
      }
      case "comments": {
        if (d === "request" || d === undefined) return this.json(bump("changes_requested"));
        const comment = (proposal.comments as Json[]).find((x) => x.id === d);
        if (!comment) return this.error(404, "comment_not_found", `Comment does not exist: ${d}`);
        comment.resolved = {
          by: "agent:dev1",
          at: ORG_NOW,
          text: isNonEmptyString(body?.text) ? body.text : "",
        };
        return this.json(bump("resolved"));
      }
      default:
        return this.error(404, "not_found", `No fake route for POST proposals/${c}`);
    }
  }

  // ---- company mode: channels ----

  /** The Project's people: its owner, the `user:` half of the all-hands channel. */
  private projectUserIds(org: FakeOrgState): string[] {
    const project = this.projects.find((p) => p.projectId === org.projectId);
    return project === undefined ? [] : [String(project.ownerUserId)];
  }

  /** A channel's membership as principals: the all-hands channel resolves to everyone, the rest to their list. */
  private channelMembers(org: FakeOrgState, channel: FakeChannelState): string[] {
    if (!channel.everyone) return channel.members;
    return [
      ...org.employees.map((e) => `agent:${String(e.agentId)}`),
      ...this.projectUserIds(org).map((id) => `user:${id}`),
    ];
  }

  /** An employee's display name, a person's own id. */
  private principalName(org: FakeOrgState, principal: string): string {
    if (!principal.startsWith("agent:")) return principal.slice("user:".length);
    const agentId = principal.slice("agent:".length);
    return String(org.employees.find((e) => e.agentId === agentId)?.name ?? agentId);
  }

  private channelItem(
    org: FakeOrgState,
    channel: FakeChannelState,
    caller: { principal: string; agentId: string | null },
  ): Json {
    const members = this.channelMembers(org, channel);
    const last = channel.messages.at(-1);
    return {
      channelId: channel.channelId,
      name: channel.name,
      purpose: channel.purpose,
      everyone: channel.everyone,
      archived: channel.archived,
      createdBy: channel.createdBy,
      createdAt: channel.createdAt,
      memberCount: members.length,
      notify: channel.notify ?? [],
      isMember: members.includes(caller.principal),
      // Read cursors belong to people; an employee reads its channel through its trigger.
      unread: caller.agentId === null ? channel.unread : 0,
      mentionsMe: caller.agentId === null ? channel.mentionsMe : 0,
      lastMessageAt: last !== undefined ? last.time : null,
    };
  }

  private channelDetail(
    org: FakeOrgState,
    channel: FakeChannelState,
    caller: { principal: string; agentId: string | null },
  ): Json {
    return {
      ...this.channelItem(org, channel, caller),
      members: this.channelMembers(org, channel).map((principal) => ({
        principal,
        name: this.principalName(org, principal),
        kind: principal.startsWith("agent:") ? "agent" : "user",
      })),
    };
  }

  /** People read every channel; an employee only the ones it belongs to. */
  private canRead(
    org: FakeOrgState,
    channel: FakeChannelState,
    caller: { principal: string; agentId: string | null },
  ): boolean {
    return caller.agentId === null || this.channelMembers(org, channel).includes(caller.principal);
  }

  private notAMember(channelId: string, principal: string, why?: string): Response {
    return this.error(
      403,
      "not_a_member",
      why ?? `${principal} is not a member of the channel ${channelId}.`,
    );
  }

  private channelArchived(channelId: string): Response {
    return this.error(
      409,
      "channel_archived",
      `Channel ${channelId} is archived: unarchive it before writing to it.`,
    );
  }

  /** `agent:<id>` must be an employee and `user:<id>` a Project member — nobody else joins a channel. */
  private resolveChannelPrincipal(org: FakeOrgState, raw: string): string | null {
    const m = PRINCIPAL_RE.exec(raw);
    if (m === null) return null;
    const [, kind, id] = m as unknown as [string, string, string];
    if (kind === "agent" && org.employees.some((e) => e.agentId === id)) return `agent:${id}`;
    if (kind === "user" && this.projectUserIds(org).includes(id)) return `user:${id}`;
    return null;
  }

  /**
   * `…/channels` and everything under it: the membership contract of the server's channel
   * routes, including which errors each rule answers with. `rest` is the path after
   * `channels`: `[channelId?, "members" | "messages" | "read"?, principal?]`.
   */
  private handleChannels(
    method: string,
    org: FakeOrgState,
    rest: Array<string | undefined>,
    url: URL,
    body: Json | undefined,
  ): Response {
    const [channelId, sub, principalArg] = rest;
    if (channelId === undefined) {
      if (method === "POST") return this.createChannel(org, body);
      if (method !== "GET") return this.error(404, "not_found", "No such route.");
      const caller = this.callerOfQuery(url);
      if (!caller.ok) return caller.res;
      const channels = [...org.channels.values()]
        .map((channel) => this.channelItem(org, channel, caller))
        .filter((item) => caller.agentId === null || item.isMember === true)
        .sort((x, y) =>
          x.channelId === DEFAULT_CHANNEL_ID
            ? -1
            : y.channelId === DEFAULT_CHANNEL_ID
              ? 1
              : String(x.name).localeCompare(String(y.name)) ||
                String(x.channelId).localeCompare(String(y.channelId)),
        );
      return this.json({ channels });
    }

    // A malformed id names no channel, and neither does an id no channel has.
    const channel = CHANNEL_ID_RE.test(channelId) ? org.channels.get(channelId) : undefined;
    if (channel === undefined) {
      return this.error(404, "channel_not_found", `Channel does not exist: ${channelId}`);
    }

    if (sub === undefined) {
      if (method === "GET") {
        const caller = this.callerOfQuery(url);
        if (!caller.ok) return caller.res;
        if (!this.canRead(org, channel, caller)) {
          return this.notAMember(channelId, caller.principal);
        }
        return this.json(this.channelDetail(org, channel, caller));
      }
      if (method === "PATCH") return this.patchChannel(org, channel, body);
    }

    if (sub === "members") {
      if (principalArg === undefined && method === "POST") {
        return this.addChannelMember(org, channel, body);
      }
      if (principalArg !== undefined && method === "DELETE") {
        return this.removeChannelMember(org, channel, principalArg, url);
      }
    }

    if (sub === "messages") {
      if (method === "GET") return this.channelMessages(org, channel, url);
      if (method === "POST") return this.sendChannelMessage(org, channel, body);
    }

    if (sub === "read" && method === "POST") {
      if (!isNonEmptyString(body?.upTo)) return this.badRequest("upTo is required.");
      return new Response(null, { status: 204 });
    }

    return this.error(404, "not_found", `No fake route for ${method} ${url.pathname}`);
  }

  /** A new channel holds exactly its creator; everyone else arrives by invitation. */
  private createChannel(org: FakeOrgState, body: Json | undefined): Response {
    const channelId = body?.channelId;
    if (!isNonEmptyString(channelId) || channelId.length < 2 || channelId.length > 64) {
      return this.badRequest("channelId is required.");
    }
    if (!CHANNEL_ID_RE.test(channelId)) return this.badRequest("Invalid channel id.");
    const actor = this.actorOf(body);
    if (!actor.ok) return actor.res;
    if (org.channels.has(channelId)) {
      return this.error(409, "channel_exists", `Channel id is already taken: ${channelId}`);
    }
    const channel = this.addChannel(org.orgId, channelId, {
      name: isNonEmptyString(body?.name) ? body.name.trim() : channelId,
      purpose: typeof body?.purpose === "string" ? body.purpose.trim() : "",
      createdBy: actor.principal,
      members: [actor.principal],
    });
    this.addMessage(
      org.orgId,
      { sender: "system", text: `${actor.principal} created the channel.` },
      channelId,
    );
    return this.json(this.channelItem(org, channel, actor), 201);
  }

  /** Rename and change of purpose are any member's; archiving is a person's, and never of the all-hands channel. */
  private patchChannel(
    org: FakeOrgState,
    channel: FakeChannelState,
    body: Json | undefined,
  ): Response {
    const actor = this.actorOf(body);
    if (!actor.ok) return actor.res;
    const archived = body?.archived;
    if (archived !== undefined) {
      if (typeof archived !== "boolean") return this.badRequest("archived must be a boolean.");
      if (channel.channelId === DEFAULT_CHANNEL_ID) {
        return this.error(400, "all_hands_immutable", "The all-hands channel cannot be archived.");
      }
      if (actor.agentId !== null) {
        return this.notAMember(
          channel.channelId,
          actor.principal,
          "Only people archive a channel.",
        );
      }
    }
    // Everything but lifting the archive itself is refused while the channel is archived.
    if (channel.archived && archived !== false) return this.channelArchived(channel.channelId);
    if (body?.name !== undefined || body?.purpose !== undefined || body?.notify !== undefined) {
      if (!this.channelMembers(org, channel).includes(actor.principal)) {
        return this.notAMember(channel.channelId, actor.principal);
      }
    }
    if (body?.notify !== undefined) {
      if (!Array.isArray(body.notify) || !body.notify.every((n) => typeof n === "string")) {
        return this.badRequest("notify must be an array of strings.");
      }
      const members = this.channelMembers(org, channel);
      const notify: string[] = [];
      for (const entry of body.notify) {
        if (!members.includes(entry)) {
          return this.error(
            400,
            "notify_not_member",
            `Not a member of ${channel.channelId}: ${entry}. Only members of the channel can be its default recipients.`,
          );
        }
        if (!notify.includes(entry)) notify.push(entry);
      }
      if (notify.length > 0) channel.notify = notify;
      else delete channel.notify;
    }
    if (body?.name !== undefined) {
      if (!isNonEmptyString(body.name) || body.name.trim() === "") {
        return this.badRequest("name must not be empty.");
      }
      channel.name = body.name.trim();
    }
    if (typeof body?.purpose === "string") channel.purpose = body.purpose.trim();
    if (archived !== undefined && archived !== channel.archived) {
      this.addMessage(
        org.orgId,
        {
          sender: "system",
          text: `${actor.principal} ${archived ? "archived" : "unarchived"} the channel.`,
        },
        channel.channelId,
      );
      channel.archived = archived;
    }
    return this.json(this.channelItem(org, channel, actor));
  }

  /** Any member invites; a person may also join by itself, an employee may not. */
  private addChannelMember(
    org: FakeOrgState,
    channel: FakeChannelState,
    body: Json | undefined,
  ): Response {
    const raw = body?.principal;
    if (!isNonEmptyString(raw) || PRINCIPAL_RE.exec(raw) === null) {
      return this.error(400, "invalid_principal", "principal must be agent:<id> or user:<id>.");
    }
    const actor = this.actorOf(body);
    if (!actor.ok) return actor.res;
    if (channel.channelId === DEFAULT_CHANNEL_ID) {
      return this.error(
        400,
        "all_hands_immutable",
        "Everyone is in the all-hands channel already.",
      );
    }
    if (channel.archived) return this.channelArchived(channel.channelId);
    const principal = this.resolveChannelPrincipal(org, raw);
    if (principal === null) {
      return this.error(
        400,
        "invalid_principal",
        `Not an employee of ${org.orgId} or a member of this Project: ${raw}`,
      );
    }
    if (principal === actor.principal) {
      if (actor.agentId !== null) {
        return this.notAMember(
          channel.channelId,
          actor.principal,
          "An employee joins a channel only when a member invites it.",
        );
      }
    } else if (!channel.members.includes(actor.principal)) {
      return this.notAMember(channel.channelId, actor.principal);
    }
    // Adding an existing member changes nothing and still answers with the detail.
    if (!channel.members.includes(principal)) {
      channel.members.push(principal);
      this.addMessage(
        org.orgId,
        {
          sender: "system",
          text:
            principal === actor.principal
              ? `${principal} joined the channel.`
              : `${actor.principal} invited ${principal} to the channel.`,
        },
        channel.channelId,
      );
    }
    return this.json(this.channelDetail(org, channel, actor), 201);
  }

  /** A member removes itself; a person may remove anyone. Removing a non-member changes nothing. */
  private removeChannelMember(
    org: FakeOrgState,
    channel: FakeChannelState,
    rawPrincipal: string,
    url: URL,
  ): Response {
    if (PRINCIPAL_RE.exec(rawPrincipal) === null) {
      return this.error(400, "invalid_principal", "principal must be agent:<id> or user:<id>.");
    }
    const caller = this.callerOfQuery(url);
    if (!caller.ok) return caller.res;
    if (channel.channelId === DEFAULT_CHANNEL_ID) {
      return this.error(400, "all_hands_immutable", "Nobody leaves the all-hands channel.");
    }
    if (channel.archived) return this.channelArchived(channel.channelId);
    if (caller.agentId !== null && rawPrincipal !== caller.principal) {
      return this.notAMember(
        channel.channelId,
        caller.principal,
        "An employee removes only itself from a channel.",
      );
    }
    const at = channel.members.indexOf(rawPrincipal);
    if (at >= 0) {
      channel.members.splice(at, 1);
      this.addMessage(
        org.orgId,
        {
          sender: "system",
          text:
            rawPrincipal === caller.principal
              ? `${rawPrincipal} left the channel.`
              : `${caller.principal} removed ${rawPrincipal} from the channel.`,
        },
        channel.channelId,
      );
    }
    return new Response(null, { status: 204 });
  }

  private channelMessages(org: FakeOrgState, channel: FakeChannelState, url: URL): Response {
    const caller = this.callerOfQuery(url);
    if (!caller.ok) return caller.res;
    if (!this.canRead(org, channel, caller)) {
      return this.notAMember(channel.channelId, caller.principal);
    }
    const date = url.searchParams.get("date") ?? ORG_TODAY;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return this.badRequest("date must be yyyy-mm-dd.");
    const days = [...new Set(channel.messages.map((m) => String(m.time).slice(0, 10)))]
      .sort()
      .reverse();
    return this.json({
      channelId: channel.channelId,
      date,
      days,
      messages: channel.messages.filter((m) => String(m.time).startsWith(date)),
      unread: caller.agentId === null ? channel.unread : 0,
      mentionsMe: caller.agentId === null ? channel.mentionsMe : 0,
    });
  }

  /** Members post; a message naming a non-member is refused before anything is written. */
  private sendChannelMessage(
    org: FakeOrgState,
    channel: FakeChannelState,
    body: Json | undefined,
  ): Response {
    if (!isNonEmptyString(body?.text)) return this.badRequest("text is required.");
    const actor = this.actorOf(body);
    if (!actor.ok) return actor.res;
    if (channel.archived) return this.channelArchived(channel.channelId);
    const members = this.channelMembers(org, channel);
    if (!members.includes(actor.principal)) {
      return this.notAMember(channel.channelId, actor.principal);
    }
    // `@all` is the channel's own membership, so only named principals can be outsiders.
    const outsiders = mentionsOf(body.text).filter((m) => m !== "all" && !members.includes(m));
    if (outsiders.length > 0) {
      return this.error(
        400,
        "mention_not_member",
        `Not a member of ${channel.channelId}: ${outsiders.join(", ")}. Invite them first, or write in a channel they are in.`,
      );
    }
    const msg = this.addMessage(
      org.orgId,
      {
        sender: actor.principal,
        text: body.text,
        ...(body.refs !== undefined ? { refs: body.refs } : {}),
      },
      channel.channelId,
    );
    return this.json(msg, 201);
  }

  private calendarItem(org: FakeOrgState, agentId: string, name: string, fields: Json): Json {
    return {
      agentId,
      name,
      ...fields,
      status: fields.enabled === true ? "active" : "disabled",
      paused: org.status === "paused",
      ...(fields.enabled === true ? { nextFireAt: fields.startAt } : {}),
    };
  }

  /** What a calendar write answers: the stored event plus the rota advice the test staged. */
  private calendarWrite(org: FakeOrgState, item: Json): Json {
    return {
      ...item,
      ...(org.calendarWarnings.length > 0 ? { warnings: org.calendarWarnings } : {}),
    };
  }

  private createTicket(org: FakeOrgState, body: Json): Response {
    if (!isNonEmptyString(body.title)) return this.badRequest("title is required.");
    const actor = this.actorOf(body);
    if (!actor.ok) return actor.res;
    if (body.priority !== undefined && !["P0", "P1", "P2"].includes(String(body.priority))) {
      return this.badRequest("priority must be P0, P1 or P2.");
    }
    if (body.parent !== undefined && !isTicketId(String(body.parent))) {
      return this.badRequest("parent must be a ticket id.");
    }
    if (typeof body.slug === "string" && !TICKET_SLUG_PATTERN.test(body.slug)) {
      return this.badRequest("slug must be lowercase English words joined by hyphens.");
    }
    const slug = typeof body.slug === "string" ? body.slug : slugify(body.title);
    if (slug === "") {
      return this.error(
        400,
        "slug_required",
        "pass --slug: lowercase English words joined by hyphens",
      );
    }
    const ticketId = `ticket-${ORG_TODAY}-${slug}`;
    if (org.tickets.has(ticketId))
      return this.error(409, "ticket_exists", `Ticket already exists: ${ticketId}`);
    // One owner: `--owner` when it is given, the caller otherwise.
    const owner = isNonEmptyString(body.owner) ? body.owner : actor.principal;
    const rec = this.addTicket(org.orgId, {
      ticketId,
      title: body.title,
      owner,
      notify: Array.isArray(body.notify) ? body.notify : [],
      history: [
        { at: ORG_NOW, by: actor.principal, action: "created" },
        ...(owner !== actor.principal
          ? [{ at: ORG_NOW, by: actor.principal, action: "assigned", note: owner }]
          : []),
      ],
      ...(typeof body.parent === "string" ? { parent: body.parent } : {}),
      ...(typeof body.priority === "string" ? { priority: body.priority } : {}),
      ...(typeof body.due === "string" ? { due: body.due } : {}),
      goal: typeof body.goal === "string" ? body.goal : "",
      acceptanceCriteria:
        typeof body.acceptanceCriteria === "string" ? body.acceptanceCriteria : "",
      ...(typeof body.body === "string" ? { rawBody: body.body } : {}),
    });
    return this.json(this.ticketDetail(org, rec), 201);
  }

  /** POST …/tickets/:id/(move|block|unblock|progress|start|attach). */
  private ticketAction(
    org: FakeOrgState,
    rec: Json,
    action: string,
    body: Json | undefined,
  ): Response {
    const sessions = rec.sessions as string[];
    switch (action) {
      case "move": {
        const status = String(body?.status ?? "");
        if (!(TICKET_COLUMNS as readonly string[]).includes(status)) {
          return this.badRequest("status must be a column.");
        }
        if (status === "rejected" && !isNonEmptyString(body?.reason)) {
          return this.badRequest("reason is required when moving into rejected.");
        }
        const actor = this.actorOf(body);
        if (!actor.ok) return actor.res;
        rec.status = status;
        if (typeof body?.reason === "string") rec.result = body.reason;
        return this.json(this.ticketDetail(org, rec));
      }
      case "block": {
        if (!isNonEmptyString(body?.reason)) return this.badRequest("reason is required.");
        const actor = this.actorOf(body);
        if (!actor.ok) return actor.res;
        rec.blocked = body.reason;
        if (isNonEmptyString(body.by)) rec.blockedBy = body.by;
        else delete rec.blockedBy;
        return this.json(this.ticketDetail(org, rec));
      }
      case "unblock": {
        const actor = this.actorOf(body);
        if (!actor.ok) return actor.res;
        delete rec.blocked;
        delete rec.blockedBy;
        return this.json(this.ticketDetail(org, rec));
      }
      case "progress": {
        if (!isNonEmptyString(body?.text)) return this.badRequest("text is required.");
        const actor = this.actorOf(body);
        if (!actor.ok) return actor.res;
        (rec.progress as string[]).push(body.text);
        (rec.history as Json[]).push({
          at: ORG_NOW,
          by: actor.principal,
          action: "progress",
          note: body.text.slice(0, 80),
        });
        if (actor.sessionId !== undefined && !sessions.includes(actor.sessionId)) {
          sessions.push(actor.sessionId);
        }
        return this.json(this.ticketDetail(org, rec));
      }
      case "start": {
        const owner =
          typeof rec.owner === "string" && rec.owner.startsWith("agent:")
            ? rec.owner.slice(6)
            : undefined;
        const agentId = isNonEmptyString(body?.agentId) ? body.agentId : owner;
        if (agentId === undefined)
          return this.badRequest("The ticket has no employee owner; pass agentId.");
        const employee = org.employees.find((e) => e.agentId === agentId);
        if (!employee)
          return this.error(404, "employee_not_found", `${agentId} is not an employee.`);
        const s = this.addSession({
          agentId,
          workspace: isNonEmptyString(body?.workspace)
            ? body.workspace
            : String(employee.resolvedWorkspace ?? "/shared"),
        });
        sessions.push(s.sessionId);
        rec.running = true;
        return this.json({ sessionId: s.sessionId }, 202);
      }
      case "attach": {
        if (!isNonEmptyString(body?.sessionId)) return this.badRequest("sessionId is required.");
        const actor = this.actorOf(body);
        if (!actor.ok) return actor.res;
        if (!sessions.includes(body.sessionId)) sessions.push(body.sessionId);
        return this.json(this.ticketDetail(org, rec));
      }
      default:
        return this.error(404, "not_found", `No fake route for POST tickets/${action}`);
    }
  }

  private async handle(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    // An optional answering delay: with one set, a request waits it out — slow enough
    // for a `--timeout` budget to expire.
    if (this.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const apiPath = url.pathname;
    let body: Json | undefined;
    if (typeof init?.body === "string" && init.body.length > 0) {
      body = JSON.parse(init.body) as Json;
    }
    const headers = new Headers(init?.headers);
    const authorization = headers.get("authorization") ?? undefined;
    const cookie = headers.get("cookie") ?? undefined;
    this.requests.push({
      method,
      path: apiPath,
      search: url.search,
      ...(body !== undefined ? { body } : {}),
      ...(authorization !== undefined || cookie !== undefined
        ? {
            credential: {
              ...(authorization !== undefined ? { authorization } : {}),
              ...(cookie !== undefined ? { cookie } : {}),
            },
          }
        : {}),
    });
    // A sign-in: the account's password for a session cookie, as a client that is not a browser
    // gets it; anything else is refused the way the server refuses a wrong password.
    if (apiPath === "/api/auth/login" && method === "POST") {
      if (body?.password !== this.password) {
        return this.error(401, "invalid_credentials", "Wrong account or password.");
      }
      const token = `login-${this.logins.size + 1}`;
      this.logins.add(token);
      return new Response(JSON.stringify({ userId: body?.userId }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": `penguin_session=${token}; Path=/; HttpOnly`,
        },
      });
    }
    if (this.refuseAnonymous && authorization === undefined && cookie === undefined) {
      return this.error(401, "unauthorized", "Not signed in or the sign-in has expired.");
    }
    // The server reads a Bearer first; a cookie alone must be a sign-in it knows.
    if (authorization === undefined && cookie !== undefined) {
      const login = /(?:^|;\s*)penguin_session=([^;]+)/.exec(cookie)?.[1];
      if (login === undefined || !this.logins.has(login)) {
        return this.error(401, "unauthorized", "Not signed in or the sign-in has expired.");
      }
    }
    const viaToken = authorization !== undefined;

    if (apiPath === "/api/contributions" && method === "GET") return this.json(this.contributions);

    if (apiPath.startsWith("/api/builtin-browser/")) {
      const answer = this.builtinBrowser({
        method,
        path: apiPath.slice("/api/builtin-browser".length),
        query: url.searchParams,
        ...(body !== undefined ? { body } : {}),
      });
      const status = answer.status ?? 200;
      return status === 204 ? new Response(null, { status }) : this.json(answer.body ?? {}, status);
    }

    const agentPlugins = /^\/api\/projects\/([^/]+)\/agents\/([^/]+)\/plugins$/.exec(apiPath);
    if (agentPlugins && method === "POST") {
      const names = Array.isArray(body?.names) ? (body.names as unknown[]).map(String) : [];
      const answer = this.plugins.agentInstall(names);
      return this.json(answer.body, answer.status ?? 200);
    }
    const agentPlugin = /^\/api\/projects\/[^/]+\/agents\/[^/]+\/plugins\/([^/]+)$/.exec(apiPath);
    if (agentPlugin && method === "DELETE") {
      const answer = this.plugins.agentUninstall(decodeURIComponent(agentPlugin[1]!));
      return this.json(answer.body, answer.status ?? 200);
    }
    if (agentPlugins && method === "GET") {
      const hooks =
        this.plugins.agentHooks.get(agentPlugins.slice(1).map(decodeURIComponent).join("/")) ?? [];
      return this.json({ skills: [], hooks: hooks.map((name) => ({ name })) });
    }
    if (apiPath === "/api/plugins" && method === "GET") {
      return this.json({
        groups: [{ id: "other", title: "Other", plugins: this.plugins.library }],
      });
    }
    const runMatch = /^\/api\/projects\/[^/]+\/plugins\/installed\/runs\/([^/]+)$/.exec(apiPath);
    if (runMatch && method === "DELETE") {
      const answer = this.plugins.cancelRun(decodeURIComponent(runMatch[1]!));
      return this.json(answer.body, answer.status ?? 202);
    }
    const pluginsMatch = /^\/api\/projects\/([^/]+)\/plugins\/installed(\/archive|\/link)?$/.exec(
      apiPath,
    );
    if (pluginsMatch) {
      const view = () => ({
        plugins: this.plugins.listed,
        shipped: [],
        file: ".project_config.toml",
        machineId: "Self000000000000",
        restartPending: false,
      });
      if (pluginsMatch[2] === "/link") {
        const answer = this.plugins.link(body ?? {});
        const status = answer.status ?? 201;
        return this.json(
          status < 300 ? { ...view(), ...(answer.body as Json) } : answer.body,
          status,
        );
      }
      if (pluginsMatch[2] !== undefined) {
        const answer = this.plugins.archive(body ?? {});
        const status = answer.status ?? 201;
        return this.json(
          status < 300 ? { ...view(), ...(answer.body as Json) } : answer.body,
          status,
        );
      }
      if (method === "POST") {
        const answer = await this.plugins.install(String(body?.specifier ?? ""));
        const status = answer.status ?? 200;
        return this.json(
          status === 200 ? { ...view(), ...(answer.body as Json) } : answer.body,
          status,
        );
      }
      if (method === "DELETE") {
        const name = url.searchParams.get("specifier");
        this.plugins.listed = this.plugins.listed.filter((p) => p.specifier !== name);
        this.plugins.library = this.plugins.library.filter((p) => p.package !== name);
      }
      return this.json(view());
    }

    // The Project's model config: the default and the rows, with the key that reaches each.
    let m = /^\/api\/projects\/([^/]+)\/models$/.exec(apiPath);
    if (m && method === "GET") {
      const keyed = { apiKeySource: "provider", baseUrlSource: "none", clientTypeSource: "none" };
      return this.json({
        ...(this.defaultModel !== null ? { defaultModel: this.defaultModel } : {}),
        providers: this.projectProviders,
        models:
          this.projectModels ??
          (this.defaultModel !== null
            ? [{ ...this.defaultModel, effective: keyed, isDefault: true }]
            : []),
      });
    }

    m = /^\/api\/projects\/[^/]+\/agents\/(?:([^/]+)\/archive|import)$/.exec(apiPath);
    if (m && method === "GET") {
      return new Response(this.agentArchive.exported, {
        headers: { "content-disposition": `attachment; filename="${m[1]}-20261109.zip"` },
      });
    }
    if (m) {
      this.agentArchive.uploads.push(init?.body as Uint8Array);
      const answer = this.agentArchive.answer(url.searchParams);
      return this.json(answer.body, answer.status ?? 201);
    }

    // Project-level session enumeration (what `penguin session ls` reads): every row,
    // the activity or created order, an optional agent narrowing and a `before` cursor
    // — the same contract routes/sessions.ts serves.
    m = /^\/api\/projects\/([^/]+)\/sessions$/.exec(apiPath);
    if (m && method === "GET") {
      const q = url.searchParams;
      const order = q.get("order") ?? "created";
      const before = q.get("before");
      const agentId = q.get("agentId");
      const keyOf = (s: FakeSessionState): [string, string] =>
        order === "activity" ? [s.lastActiveAt, s.sessionId] : [s.createdAt, s.sessionId];
      let sessions: FakeSessionState[] = [...this.sessions.values()];
      if (agentId !== null) sessions = sessions.filter((s) => s.agentId === agentId);
      if (before !== null) {
        const comma = before.indexOf(",");
        const [bt, bid] = [before.slice(0, comma), before.slice(comma + 1)];
        const below = (s: FakeSessionState): boolean => {
          const [t1, id1] = keyOf(s);
          return t1 < bt || (t1 === bt && id1 < bid);
        };
        sessions = sessions.filter(below);
      }
      const sorted = sessions
        .sort((a, b) => {
          const [ta, ia] = keyOf(a);
          const [tb, ib] = keyOf(b);
          return tb.localeCompare(ta) || ib.localeCompare(ia);
        })
        .map((s) => this.sessionInfo(s));
      return this.json({ sessions: sorted });
    }

    // Session create
    m = /^\/api\/projects\/([^/]+)\/agents\/([^/]+)\/sessions$/.exec(apiPath);
    if (m) {
      if (method === "POST") {
        if (this.failSessionCreates > 0) {
          this.failSessionCreates -= 1;
          return this.error(503, "server_unavailable", "The server is restarting.");
        }
        // The server's rule: a Session that names no model runs on the Project's default.
        if (typeof body?.modelId !== "string" && this.defaultModel === null) {
          return this.error(400, "no_default_model", "This Project has no default model.");
        }
        // The server's rule: a model no key reaches is refused at creation, in its words for the
        // Web App (a listed row whose `effective.apiKeySource` is `none`).
        const modelId =
          typeof body?.modelId === "string" ? body.modelId : this.defaultModel?.modelId;
        const provider =
          typeof body?.provider === "string" ? body.provider : this.defaultModel?.provider;
        const row = this.projectModels?.find(
          (r) => r.provider === provider && r.modelId === modelId,
        );
        if ((row?.effective as Json | undefined)?.apiKeySource === "none") {
          return this.error(
            400,
            "model_credential_missing",
            `Model ${modelId} has no API key yet. Configure it on the Models page first.`,
          );
        }
        const s = this.addSession({
          projectId: decodeURIComponent(m[1]!),
          agentId: decodeURIComponent(m[2]!),
          ...(typeof body?.workspace === "string" ? { workspace: body.workspace } : {}),
          ...(typeof body?.modelId === "string" ? { modelId: body.modelId } : {}),
          ...(typeof body?.provider === "string" ? { provider: body.provider } : {}),
          ...(typeof body?.approvalMode === "string" ? { approvalMode: body.approvalMode } : {}),
          // The server's listing rule: a Session `penguin run` opens is archived until someone
          // keeps it, so `session ls` shows it only with -a.
          ...(body?.source === "cli" ? { archived: true } : {}),
          ...(typeof body?.source === "string" ? { source: body.source } : {}),
        });
        return this.json({ session: this.sessionInfo(s) }, 201);
      }
      const agentId = decodeURIComponent(m[2]!);
      // The server's two orders: `created` (the default) newest creation first, `activity`
      // the latest `lastActiveAt` first; both break ties by session id descending, and the
      // activity order compares by code point.
      const activity = url.searchParams.get("order") === "activity";
      const byCodePoint = (x: string, y: string): number => (x === y ? 0 : x > y ? -1 : 1);
      const sessions = [...this.sessions.values()]
        .filter((s) => s.agentId === agentId)
        .sort((a, b) =>
          activity
            ? byCodePoint(a.lastActiveAt, b.lastActiveAt) || byCodePoint(a.sessionId, b.sessionId)
            : b.createdAt.localeCompare(a.createdAt) || b.sessionId.localeCompare(a.sessionId),
        )
        .map((s) => this.sessionInfo(s));
      return this.json({ sessions });
    }

    m = /^\/api\/projects\/([^/]+)\/agents$/.exec(apiPath);
    if (m) {
      if (method === "POST") {
        const agent = {
          agentId: String(body?.agentId ?? ""),
          name: String(body?.name ?? body?.agentId ?? ""),
          description: String(body?.description ?? ""),
          sessionCount: 0,
          activeSessionCount: 0,
          sessionActivity: [],
        };
        this.agents.push(agent);
        return this.json({ agent }, 201);
      }
      return this.json({ agents: this.agents });
    }

    if (apiPath === "/api/projects" && method === "GET") {
      return this.json({ projects: this.projects });
    }

    // The signed-in user: how a command that has to name the caller as `user:<id>` learns it.
    if (apiPath === "/api/me" && method === "GET") {
      return this.json({
        user: {
          userId: this.userId,
          isAdmin: true,
          passwordIsInitial: false,
          createdAt: "2026-08-01T00:00:00.000Z",
        },
        previewIsolated: true,
        sessionVia: "token",
        uploadPolicy: {},
        companyMode: true,
      });
    }

    if (apiPath === "/api/telemetry") {
      if (method === "DELETE") {
        this.telemetry.samples = [];
        return this.json({ ok: true });
      }
      const view = url.searchParams.get("view") ?? "probes";
      const { enabled, probes, sessions, samples } = this.telemetry;
      return this.json({
        enabled,
        view,
        buffered: samples.length,
        ...(enabled
          ? view === "samples"
            ? { samples }
            : view === "sessions"
              ? { sessions }
              : { probes }
          : {}),
      });
    }
    // An agent's public API settings and keys
    m = /^\/api\/projects\/([^/]+)\/agents\/([^/]+)\/api(\/keys(?:\/([^/]+))?)?$/.exec(apiPath);
    if (m) {
      if (viaToken && method !== "GET") return this.humanRequired();
      return this.handleAgentApi(
        method,
        `${decodeURIComponent(m[1]!)}/${decodeURIComponent(m[2]!)}`,
        m[3] !== undefined,
        m[4] === undefined ? undefined : decodeURIComponent(m[4]),
        body,
      );
    }

    if (apiPath === "/api/admin/settings") {
      if (this.adminForbidden) return this.error(403, "forbidden", "Admins only.");
      if (viaToken && method === "PUT" && body?.agentApiEnabled !== undefined) {
        return this.humanRequired();
      }
      if (method === "PUT" && typeof body?.telemetry === "boolean") {
        this.telemetry.enabled = body.telemetry;
      }
      if (method === "PUT") this.adminSettings = { ...this.adminSettings, ...body };
      return this.json({ settings: this.adminSettings });
    }

    m = /^\/api\/projects\/([^/]+)\/usage\/errors$/.exec(apiPath);
    if (m && method === "GET") return this.json(this.errors);

    m = /^\/api\/projects\/([^/]+)\/usage$/.exec(apiPath);
    if (m) {
      const groupBy = url.searchParams.get("groupBy") ?? "date";
      return this.json({ ...this.usage, groupBy });
    }

    m = /^\/api\/projects\/([^/]+)\/agents\/([^/]+)\/schedules$/.exec(apiPath);
    if (m) {
      if (method === "POST") {
        const name = String(body?.name ?? "");
        if (this.scheduleItems.has(name)) {
          return this.error(409, "schedule_exists", `Schedule already exists: ${name}`);
        }
        if (typeof body?.enabled !== "boolean") {
          return this.error(400, "bad_request", "enabled must be a boolean.");
        }
        const item = { ...body, status: body.enabled ? "active" : "disabled", queued: false };
        delete (item as { name?: unknown }).name;
        const stored = { name, ...item };
        this.scheduleItems.set(name, stored);
        return this.json(stored, 201);
      }
      return this.json(this.schedules);
    }

    m = /^\/api\/projects\/([^/]+)\/agents\/([^/]+)\/schedules\/([^/]+)$/.exec(apiPath);
    if (m) {
      const name = decodeURIComponent(m[3]!);
      const stored = this.scheduleItems.get(name);
      if (!stored) return this.error(404, "schedule_not_found", `Schedule does not exist: ${name}`);
      if (method === "GET") return this.json(stored);
      if (method === "PUT") {
        if (typeof body?.enabled !== "boolean") {
          return this.error(400, "bad_request", "enabled must be a boolean.");
        }
        const next = {
          name,
          ...body,
          status: body.enabled ? "active" : "disabled",
          queued: false,
        };
        this.scheduleItems.set(name, next);
        return this.json(next);
      }
      if (method === "DELETE") {
        this.scheduleItems.delete(name);
        return new Response(null, { status: 204 });
      }
    }

    // Company mode, nested under a Project
    m = /^\/api\/projects\/([^/]+)\/organizations(?:\/(.*))?$/.exec(apiPath);
    if (m)
      return this.handleOrganizations(method, decodeURIComponent(m[1]!), m[2] ?? "", url, body);

    // Session-level endpoints
    m = /^\/api\/sessions\/([^/]+)(\/.*)?$/.exec(apiPath);
    if (m) {
      const sessionId = decodeURIComponent(m[1]!);
      const rest = m[2] ?? "";
      const session = this.sessions.get(sessionId);
      if (!session) return this.error(404, "session_not_found", "Session does not exist.");
      if (rest === "" && method === "GET") return this.json({ session: this.sessionInfo(session) });
      if (rest === "" && method === "DELETE") {
        this.sessions.delete(sessionId);
        return new Response(null, { status: 204 });
      }
      if (rest === "" && method === "PATCH") {
        session.patches.push(body ?? {});
        if (typeof body?.thinkingLevel === "string") session.thinkingLevel = body.thinkingLevel;
        if (typeof body?.approvalMode === "string") session.approvalMode = body.approvalMode;
        if (typeof body?.title === "string") session.title = body.title;
        return this.json({ session: this.sessionInfo(session) });
      }
      // The Agent panel's listing (routes/sessions.ts): newest first, `limit` per page, and a
      // `before` cursor that is the last item's position.
      if (rest === "/subagents" && method === "GET") {
        const limit = Number(url.searchParams.get("limit") ?? "25");
        const before = url.searchParams.get("before");
        const all = (this.subagents.get(sessionId) ?? [])
          .map((child, i) => ({ child, i }))
          .reverse();
        const candidates = before === null ? all : all.filter(({ i }) => i < Number(before));
        const page = candidates.slice(0, limit);
        return this.json({
          items: page.map(({ child }) => child),
          nextCursor: candidates.length > page.length ? String(page.at(-1)!.i) : null,
        });
      }
      if (rest === "/messages" && method === "GET") {
        this.beforeHistoryRead?.(session);
        const idle = session.status === "idle";
        const runForm = url.searchParams.get("live") === "run" && !this.legacyServer;
        const live = runForm
          ? {
              live: {
                cursor: this.lastEventId,
                status: session.status,
                fragments: [],
                records: idle ? [] : this.liveRun,
                ...(this.liveRunOmitted > 0 ? { omitted: this.liveRunOmitted } : {}),
              },
            }
          : idle
            ? {}
            : { live: { cursor: this.lastEventId, fragments: this.liveRun } };
        return this.json({ messages: this.history, ...live });
      }
      if (rest === "/stream" && method === "GET") {
        const subs = this.subscribers.get(sessionId) ?? [];
        this.subscribers.set(sessionId, subs);
        const state = session;
        const server = this;
        const signal = init?.signal;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const sub: Subscriber = { controller, closed: false };
            subs.push(sub);
            // An aborted request errors its body, as fetch does: the reader waiting on it wakes.
            signal?.addEventListener(
              "abort",
              () => {
                sub.closed = true;
                controller.error(new DOMException("The request was aborted.", "AbortError"));
              },
              { once: true },
            );
            const snapshot: Json[] = [
              server.stateEvent(state),
              ...(state.status === "idle" ? [] : server.pendingApprovals),
            ];
            for (const ev of snapshot) {
              const id = `${EVENT_EPOCH}-${server.nextEventId++}`;
              controller.enqueue(
                encoder.encode(`id: ${id}\nevent: server_event\ndata: ${JSON.stringify(ev)}\n\n`),
              );
            }
          },
          cancel() {
            for (const sub of subs) sub.closed = true;
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (rest === "/tasks" && method === "POST") {
        const refusal = this.refuseTasks.shift();
        if (refusal !== undefined) return this.error(409, refusal, `Refused: ${refusal}.`);
        if (session.status !== "idle") {
          if (body?.steerIfBusy !== true || this.legacyServer) {
            return this.error(
              409,
              "task_in_progress",
              "This Session already has a Task in progress.",
            );
          }
          if (session.status === "running" && this.steerMode === "accept") {
            const text = (body.input as Array<{ text?: string }> | undefined)?.[0]?.text;
            session.steers.push({ text });
            return this.json({ sessionId: session.sessionId, queued: false, steered: true }, 202);
          }
          session.followUps.push({ ...body, id: `follow-up-${this.nextFollowUpOrdinal++}` });
          this.emitServerEvent(session.sessionId, this.stateEvent(session));
          return this.json({ sessionId: session.sessionId, queued: true }, 202);
        }
        session.tasks.push(body ?? {});
        session.owedReports = (session.owedReports ?? 0) + this.reportsOwedByTask;
        if (this.hangTasks) {
          session.status = "running";
          this.emitServerEvent(session.sessionId, this.stateEvent(session));
          for (const msg of this.onTask(session, body ?? {})) this.emit(session.sessionId, msg);
        } else {
          this.runTurn(session, this.onTask(session, body ?? {}));
        }
        return this.json({ sessionId: session.sessionId }, 202);
      }
      const withdrawn = /^\/follow-ups\/([^/]+)$/.exec(rest);
      if (withdrawn && method === "DELETE") {
        const id = decodeURIComponent(withdrawn[1]!);
        const at = session.followUps.findIndex((f) => f.id === id);
        if (at < 0)
          return this.error(409, "follow_up_started", "The follow-up is no longer queued.");
        const [item] = session.followUps.splice(at, 1);
        this.emitServerEvent(session.sessionId, this.stateEvent(session));
        const text = (item!.input as Array<{ text?: string }> | undefined)?.[0]?.text ?? "";
        return this.json({ text, images: [], files: [] });
      }
      if (rest === "/steer" && method === "POST") {
        if (this.steerMode === "reject") {
          return this.error(409, "not_running", "No task in progress.");
        }
        session.steers.push(body ?? {});
        return new Response(null, { status: 202 });
      }
      if (rest === "/compact" && method === "POST") {
        if (this.compact === "reject") {
          return this.error(409, "nothing_to_compact", "Nothing to compact.");
        }
        this.runTurn(session, this.compact(session));
        return this.json({ sessionId: session.sessionId }, 202);
      }
      if (rest === "/switch-model" && method === "POST") {
        const target = { provider: String(body?.provider), modelId: String(body?.modelId) };
        if (typeof this.switchModel === "object") {
          return this.error(409, this.switchModel.refuse, `Refused: ${this.switchModel.refuse}.`);
        }
        if (this.switchModel === "inline" || this.switchModel === "inline-rebuilt") {
          if (this.switchModel === "inline-rebuilt") {
            this.sessions.delete(session.sessionId);
            session.sessionId = this.mintSessionId();
            this.sessions.set(session.sessionId, session);
          }
          session.provider = target.provider;
          session.modelId = target.modelId;
          return this.json({ session: this.sessionInfo(session) });
        }
        const { messages, completed } = this.switchModel(session, target);
        if (completed) {
          session.provider = target.provider;
          session.modelId = target.modelId;
        }
        this.runTurn(session, messages);
        return this.json({ sessionId: session.sessionId }, 202);
      }
      if (rest === "/abort" && method === "POST") {
        session.aborts += 1;
        return new Response(null, { status: 202 });
      }
      if (/^\/approvals\//.test(rest) && method === "POST") {
        this.onApproval?.(session, decodeURIComponent(rest.slice("/approvals/".length)), body);
        return new Response(null, { status: 204 });
      }
    }

    return this.error(404, "not_found", `No fake route for ${method} ${apiPath}`);
  }
}
