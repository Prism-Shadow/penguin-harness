/**
 * The Agent settings suites' world: a server behind the package's fetch fake ({@link stubFetch})
 * and the app frame the page and its dialogs render in.
 *
 * The server holds one Project the signed-in admin owns (and, when asked, a second one with no
 * Agent of that id — {@link OTHER_PROJECT_ID}), with one Agent: its config (a PUT
 * merges the update into it and echoes the result, the way the real route does), its vault,
 * its scheduled tasks, its API settings, its skills and hooks (none installed) and the
 * Project's models. Its workbenches are the ones a suite gives it: they reload, restore, export
 * as a zip download, switch on and off (each, and all at once) and are removed, a zip upload
 * installs the one the suite names, and the App Center switch sets their `appCenter.show`. The
 * Project's App Center lists the ones shown, the way the server derives a shortcut (titles from
 * the declaration, else the first tab, else the name; broken when the files do not load); a suite
 * can add or replace one mid-test ({@link AgentServer.putWorkbench}). After them it lists the
 * other Agents' apps a suite names (`apps`), each with the plugin that installed it, and the one
 * an install of a library plugin that ships a workbench adds under that Agent. A test can refuse
 * the next write with {@link AgentServer.refuseNext}, or read back what was written with
 * {@link AgentServer.writes}.
 *
 * What the Agent carries besides is the suite's too (`parts`): Skills, hook packages, MCP server
 * entries and the install receipts naming each workbench's plugin. The files on its disk a suite
 * names (`files`) read through the Files panel's directory routes: a directory's root listing and
 * a file's content with its version; any other directory is not found. Uninstalling a plugin takes
 * away what the server would — the Skills its library entry contributes, the hook package of its
 * name, the MCP entries and workbenches recording it — and reports any part the suite names in
 * `uninstallFailures` as not removed; the data a suite gives its workbenches (`workbenchData`) is
 * measured for the confirm and stays unless the uninstall asks `deleteData=1` (without it, the
 * server is older than that rule and has no data route); uninstalling one Skill or hook package
 * takes that one. A server `older` than the workbench switches lists no
 * `enabled` and has neither those routes nor the plugin uninstall.
 *
 * It answers the plugin library too: this server's (`library`) and each machine's own, and an
 * install on an Agent takes the named plugins' Skills from the library of the server that holds
 * the Agent, refusing a plugin that library does not have ({@link AgentServer.skillsOn}); like a
 * real install from 2026-12-08 on, every part it writes records the plugin's npm version. The
 * published index's entries a suite gives (`registry`) list in the market, and a server install
 * of one (`serverInstalls`) answers the install's event stream and puts its package in this
 * server's library. An Agent created on this server joins its list under the name it was given, carrying the Skills of the
 * plugins it was created with; a plugin this server's library lacks refuses the create. How the
 * library's server modules stand on this server (`modules`) rides along on every answer of an
 * Agent's plugins, and an ask for one (`POST …/plugins/modules`) applies the server's rule: a
 * member's ask for a module that is not built in leaves a waiting request, anything else runs.
 * The signed-in user is the administrator unless the suite says `admin: false`.
 *
 * It can hold machines too ({@link FakeMachine}): connected ones answer through their proxy
 * (`/server/<id>/api/…`) with an Agent list of their own — created and deleted there, never
 * here — and every other Agent request with the same one server's worth of state, the way the
 * gallery's demo does; one being brought back answers nothing, as a real one has nothing to answer.
 * A machine lists its own Sessions to the sidebar ({@link FakeMachine.sessions}), and a test can
 * take it out of reach or bring it back mid-test ({@link AgentServer.setReconnecting}; the page
 * hears of it through `publishMachinesChanged`, as the server's event would tell it). It can be
 * made slow — every answer held until released ({@link AgentServer.hold} with its id) — or have
 * one read fail as an unreachable server does ({@link AgentServer.failNext}); one request, of
 * any server, can be held on its own ({@link AgentServer.holdNext}), and what was answered so far
 * reads back through {@link AgentServer.requests}. This server's own Agents can be deleted too,
 * and an Agent zip export downloads; an import (the fake reads no zip) creates the Agent its
 * query names, refuses a taken id with 409 `agent_exists` unless it says `overwrite`, and refuses
 * that to a member ({@link agentServer}'s `role`).
 *
 * When a suite gives them, this server answers the signed-in user's preferences (`prefs`: the read
 * answers them, a write merges into them at the top level as the real route does) and the
 * Project's unexpected errors (`unexpectedErrors`: the Cost Center's error list and usage summary
 * report them); without them both read as not found, as before.
 *
 * Each server keeps the messaging bindings of its own conversations (`messaging`): the read
 * answers them masked, and the state switch turns one on or off. Each keeps its Agents' own
 * pictures too: a PUT of `…/agents/:id/avatar` stores or clears one on the server it reached,
 * and that server's Agent list then carries its `avatarRev`. This server answers which
 * servers hold a bot (`accountHolders`), the way it would after asking its machines.
 *
 * This server can hold organizations too ({@link FakeOrganization}): their employees are Agents
 * of the Project, listed with their employments the way the Agent list marks them. An
 * organization's settings and chart read; a creation adds one with its CEO's Agent; a hire adds
 * an employee (a new Agent with it, when it names one) and a leave removes one; and a delete
 * takes the organization away and, with `deleteAgents=1&agentIds=…`, every listed employee's
 * Agent that is not built in and that no other organization employs, answering the report the
 * real route answers (the flag without the list is a 400). An organization can have an
 * unreadable chart (only its CEO is known, and the Agent list names it), and its delete's answer
 * can be lost after the delete went through.
 *
 * The frame is the app's own shape at the route level: a memory data router whose root holds
 * the leave guard (`NavigationGuard`), a sidebar link and the Project and Session-list providers,
 * with the auth provider, the shell's page table (none unless the test gives one) and the one
 * discard prompt (`UnsavedPrompt`) around it. The signed-in user is the server's administrator
 * unless `admin` is false. Beside the
 * mounted page, a conversation page at `/chat/:sessionId` is where a hand-off to a new chat
 * lands. The Session list opens the user's event stream, which jsdom has no `EventSource` for:
 * a silent one stands in (nothing in these suites is pushed over it). jsdom has no `matchMedia`
 * either, which the Memory tab reads for its layout breakpoint: every query answers "no match".
 */
import { vi } from "vitest";
import { createElement as h, type ReactElement } from "react";

import { Link, Outlet, RouterProvider, createMemoryRouter } from "react-router";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import type {
  AgentConfigResponse,
  AgentMcpServerItem,
  AgentSummary,
  AppCenterLayout,
  AppCenterResponse,
  AppCenterShortcut,
  HookItem,
  PluginUninstallResponse,
  PluginUpdateRef,
  SkillMetadataItem,
  Employment,
  OrgHireRequest,
  OrganizationCreateRequest,
  OrganizationDeleteResponse,
  OrganizationSettings,
  ChatDefaultsDto,
  MachineInfo,
  MessagingAccountHoldersResponse,
  MessagingChannel,
  MessagingChannelState,
  PluginItem,
  PluginIndexEntry,
  PluginConfigEntry,
  PluginModuleRequest,
  InstalledPluginsResponse,
  PluginModuleStatus,
  AgentApiKeyInfo,
  AgentApiSettings,
  ModelsResponse,
  DirListResponse,
  AgentConfigUpdateRequest,
  McpServerTestResponse,
  ScheduleItem,
  SessionInfo,
  SessionsBatchRequest,
  UiPrefs,
  UsageBucket,
  UsageErrorItem,
  UsageResponse,
  WorkbenchInfo,
  WorkbenchSidebarResponse,
  WorkbenchVersion,
  VaultEntryInfo,
  VaultUpdateRequest,
  WorkspaceFilesResponse,
} from "@prismshadow/penguin-server/api";
import { AuthProvider } from "../../src/state/auth";
import { BackgroundProvider } from "../../src/state/background";
import { LocaleProvider } from "../../src/state/locale";
import { ProjectProvider } from "../../src/state/project";
import { MachinesProvider } from "../../src/state/machines";
import { SessionsProvider } from "../../src/state/sessions";
import { ThemeProvider } from "../../src/state/theme";
import { NavigationGuard } from "../../src/lib/unsaved/navigation-guard";
import "./kit-beside";
import { UnsavedPrompt } from "../../src/lib/unsaved/unsaved-prompt";
import { PagesContext } from "../../src/lib/web-app-pages";
import type { WebAppPage } from "../../src/web-app/page-table";
import { ADMIN_ME } from "./admin-settings";
import { en } from "../../src/lib/strings-en";
import { button, click, hasButton, menuItem, mount, waitFor } from "./dom";
import { SignedIn } from "./signed-in";
import { apiError, json, stubFetch, type FakeFetch, type FetchRequest } from "./fetch";

export const PROJECT_ID = "proj";
export const AGENT_ID = "helper";
/** The second Project `agentServer({ otherProject: true })` lists: it has no Agent at all. */
export const OTHER_PROJECT_ID = "other";

const AGENT_PATH = `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}`;

/** The sidebar's one-request read of every Agent's page: a POST that writes nothing. */
const SESSIONS_BATCH_PATH = `/api/projects/${PROJECT_ID}/sessions/batch`;
/** Whether a request only reads: a GET, or the sessions batch read. */
const isRead = (request: FetchRequest): boolean =>
  request.method === "GET" || request.path === SESSIONS_BATCH_PATH;

/** A tool whose schema declares the optional `description` argument (so it has the switch). */
const describedTool = (name: string) => ({
  name,
  description: `${name} tool`,
  parameters: { type: "object", properties: { description: { type: "string" } } },
});

/** The Agent's stored config: every tab's section, with a couple of overrides to edit. */
export function agentConfig(): AgentConfigResponse {
  return {
    agentsMd: "# Helper\n",
    systemConfigYaml: "",
    stateDir: "/data/agents/helper",
    activeSessionCount: 0,
    config: {
      name: "Helper",
      description: "Helps",
      version: 3,
      kernelVersion: "2026-09-01",
      kernelLatest: "2026-09-01",
      kernelOutdated: false,
      systemPrompt: "You are a helper.\n{{SKILLS}}",
      maxTurns: 50,
      model: { maxTokens: 8000, timeoutMs: 120000 },
      compaction: {
        maxContextLength: 100000,
        mode: "summarize",
        prompt: "Summarize.",
        maxRounds: 8,
        reminder: "Round {{ROUNDS_USED}} done.",
        handoffNote: "No summary.\n{{LAST_TURN}}",
      },
      memory: { enabled: true, prompt: "Remember.", workspacePrompt: "Here." },
      vault: {
        enabled: true,
        prompt: "Vault keys: {{VAULT_KEYS}}",
        templateHasPlaceholder: true,
        legacySectionPresent: false,
      },
      skills: {
        enabled: true,
        prompt: "Skills: {{SKILL_METADATA}}",
        templateHasPlaceholder: true,
        legacySectionPresent: false,
      },
      schedules: {
        enabled: true,
        prompt: "Tasks: {{SCHEDULE_LIST}}",
        templateHasPlaceholder: true,
      },
      hooks: { enabled: true },
      toolsBuiltin: [
        { ...describedTool("exec_command"), permission: "rw", timeoutMs: 60000 },
        { ...describedTool("read_file"), permission: "r", call_description: false },
      ],
      mcpServers: [],
    },
  } as AgentConfigResponse;
}

/** The sections a PUT merges into rather than replaces. */
const MERGED = new Set(["model", "compaction", "memory", "vault", "skills", "schedules", "hooks"]);

function applyUpdate(res: AgentConfigResponse, update: AgentConfigUpdateRequest) {
  const config: Record<string, unknown> = { ...res.config };
  for (const [key, value] of Object.entries(update.config ?? {})) {
    config[key] = MERGED.has(key)
      ? { ...(config[key] as object | undefined), ...(value as object) }
      : value;
  }
  return {
    ...res,
    agentsMd: update.agentsMd ?? res.agentsMd,
    config: config as unknown as AgentConfigResponse["config"],
  };
}

/** A machine of the Project, installed and reached through this server's proxy. */
export interface FakeMachine {
  machineId: string;
  /** Its ssh alias: what the pages write after a name. */
  alias: string;
  /** Being brought back: listed, but not connected, so nothing may be asked of it. */
  reconnecting?: boolean;
  /** The ids of its own Agents, in the order its list answers them (and they were created). */
  agents: string[];
  /** What its list says of every one of them, beside the ids. */
  marks?: Partial<Pick<AgentSummary, "apiEnabled" | "kernelOutdated">>;
  /** Its own plugin library (by default empty): what an Agent created there can start with. */
  library?: PluginItem[];
  /** The Sessions it lists to the sidebar (by default none), per Agent as its batch read asks. */
  sessions?: SessionInfo[];
}

/** An organization of the Project, as far as these suites reach it. */
export interface FakeOrganization {
  orgId: string;
  name: string;
  /**
   * Its employees, the CEO first; each is (or becomes) one of this server's Agents. A `busy`
   * one's folder cannot be moved: deleting it with the organization fails.
   */
  employees: Array<{ agentId: string; title: string; busy?: boolean }>;
  /** Its `org_chart.yaml` cannot be read: only its CEO (the first employee) is known to work there. */
  chartUnreadable?: boolean;
  /** Its delete goes through, but the answer is lost on the way (a gateway timeout). */
  answerLost?: boolean;
}

/** The Agents the server provisions with every Project and never deletes. */

export interface AgentServer {
  fetch: FakeFetch;
  /** The ids of a machine's own Agents now. */
  machineAgents(machineId: string): string[];
  /** The scheduled tasks of the Agent on a machine now (a machine's tasks are its own files). */
  machineSchedules(machineId: string): ScheduleItem[];
  /** The Skills installed on an Agent of this server (null) or of a machine. */
  skillsOn(machineId: string | null, agentId: string): string[];
  /** The Agent's config as the server holds it now. */
  config(): AgentConfigResponse;
  /** The vault keys the server holds now, in order. */
  vaultKeys(): string[];
  /** The scheduled tasks the server holds now. */
  schedules(): ScheduleItem[];
  /**
   * Every write (PUT, POST, DELETE) so far, oldest first — to the path when one is named: a path
   * under the Agent's (`/config`), or a whole API path (`/api/…`). The sidebar's sessions batch
   * is a POST that only reads, and is not one.
   */
  writes(path?: string): FetchRequest[];
  /** The next write answers this error instead of storing anything. */
  refuseNext(status: number, code: string, message?: string): void;
  /** Writes wait until {@link AgentServer.release} is called (to see a write in flight). */
  hold(): void;
  /** Holds every answer of the machine until `release()`: a slow machine. */
  hold(machineId: string): { release(): void };
  release(): void;
  /** The next read matching `path` on that server (null: this one) answers 502 server_unreachable. */
  failNext(machineId: string | null, path: RegExp): void;
  /**
   * The next read matching `path` on that server (null: this one) answers a web page instead —
   * what a dev server or proxy that did not forward the request serves.
   */
  pageNext(machineId: string | null, path: RegExp): void;
  /** Every request answered so far. */
  requests(): ReadonlyArray<{ method: string; path: string; machine: string | null }>;
  /** Holds the next request matching `path` on that server (null: this one) until `release()`. */
  holdNext(machineId: string | null, path: RegExp): { release(): void };
  /** The ids of this server's Agents now (a delete here removes one). */
  localAgents(): string[];
  /** How the MCP connection test answers an entry (by default: connected, no tools). */
  answerMcpTest(answer: (entry: MCPServerConfig) => McpServerTestResponse): void;
  /** Takes a machine out of reach (being brought back), or brings it back. */
  setReconnecting(machineId: string, reconnecting: boolean): void;
  /** Takes a machine out of the Project's machines list, or puts it back (the page reads on `machines_changed`). */
  setListed(machineId: string, listed: boolean): void;
  /** Breaks an organization's chart (or mends it): from then on only its CEO is known to work there. */
  setChartUnreadable(orgId: string, unreadable: boolean): void;
  /** A conversation's messaging bindings as the server that runs it (null: this one) holds them now. */
  messagingOn(machineId: string | null, sessionId: string): MessagingChannelState[];
  /** The picture an Agent of that server (null: this one) has now, as the data URL written; null for none. */
  avatarOf(machineId: string | null, agentId: string): string | null;
  /** Adds a workbench to the Agent, or replaces the one with its id (an edit on disk, say). */
  putWorkbench(workbench: WorkbenchInfo): void;
  /** Whether a workbench's files are being loaded now: the App Center lists it as building. */
  setBuilding(workbenchId: string, building: boolean): void;
  /** The viewer's App Center arrangement as the server holds it now (null: the default order). */
  appCenterLayout(): AppCenterLayout | null;
  /** How the library's server modules stand on this server now; another write changes it. */
  setModules(next: PluginModuleStatus[]): void;
}

export function agentServer(
  initial: AgentConfigResponse = agentConfig(),
  options: {
    models?: ModelsResponse;
    directory?: DirListResponse;
    chatDefaults?: ChatDefaultsDto;
    workbenches?: WorkbenchInfo[];
    /** The workbenches of more of this server's Agents, by Agent id: their lists answer them. */
    otherWorkbenches?: Record<string, WorkbenchInfo[]>;
    workbenchVersions?: WorkbenchVersion[];
    /**
     * What a zip upload to the workbench archive route installs (the fake reads no zip): a taken
     * id answers 409 `workbench_exists` unless the upload says `overwrite`. Absent, an upload is
     * refused with 400.
     */
    importedWorkbench?: WorkbenchInfo;
    /** What a workbench's zip download answers instead of the archive. */
    archiveRefusal?: { status: number; code: string };
    /** The viewer's stored App Center arrangement (by default none). */
    appCenterLayout?: AppCenterLayout;
    /** Other Agents' App Center shortcuts, listed after the Agent's own (by default none). */
    apps?: AppCenterShortcut[];
    /** What the App Center's list could not read; absent as from a server that does not say. */
    unavailable?: AppCenterResponse["unavailable"];
    /** Other Agents' workbenches taken out of the App Center (GET …/app-center/hidden; by default none). */
    hiddenApps?: AppCenterShortcut[];
    machines?: FakeMachine[];
    /** This server's plugin library (by default empty). */
    library?: PluginItem[];
    /**
     * This server's library as the categories it answers with (GET /api/plugins), for a page that
     * groups by category; by default the whole `library` in one group.
     */
    libraryGroups?: { id: string; title: string; plugins: PluginItem[] }[];
    /** The published index's entries (GET /api/plugins/registry; by default none). */
    registry?: PluginIndexEntry[];
    /** This server's plugin settings groups, an administrator's read (by default there is no such route). */
    pluginSettings?: PluginConfigEntry[];
    /** The requests to run server modules, an administrator's read (by default there is no such route). */
    moduleRequests?: PluginModuleRequest[];
    /**
     * What a server install of a package, by name, puts in this server's library (the install's
     * event stream, POST …/plugins/installed): the library lists it from then on. A package not
     * named here is refused as not found.
     */
    serverInstalls?: Record<string, PluginItem>;
    /**
     * The plugin market's curation (GET /api/plugins/market), with its popularity figures; by
     * default none, which answers 404 as a server older than the market does.
     */
    market?: unknown;
    /** Scheduled tasks the Agent already has, on a machine when one is named (this server's otherwise). */
    schedules?: Array<{ machineId?: string; item: ScheduleItem }>;
    /** Whether the servers know days of the week in a schedule (by default: yes). */
    schedulesKnowDays?: boolean;
    /** List {@link OTHER_PROJECT_ID} beside the Agent's Project. */
    otherProject?: boolean;
    /** Saved messaging bindings, per conversation, on a machine when one is named. */
    messaging?: Array<{ machineId?: string; sessionId: string; bindings: MessagingChannelState[] }>;
    /** What this server answers about a bot's holders (by default: nobody, every machine asked). */
    accountHolders?: MessagingAccountHoldersResponse;
    /** More of this server's Agents, after the configured one, each with what its summary says differently. */
    moreAgents?: Array<Partial<AgentSummary> & { agentId: string }>;
    /** What the Agent carries beyond its library installs (by default nothing). */
    parts?: {
      skills?: SkillMetadataItem[];
      hooks?: HookItem[];
      mcpServers?: AgentMcpServerItem[];
      /** Each workbench's install receipt: the plugin that installed it (and its npm version, from an install that recorded it). */
      receipts?: Array<{ name: string; plugin: string; version: string; pluginVersion?: string }>;
    };
    /** Parts a plugin uninstall leaves in place and reports as failed. */
    uninstallFailures?: NonNullable<PluginUninstallResponse["failed"]>;
    /**
     * The data each workbench keeps (by id), which a plugin uninstall leaves in place unless asked
     * with `deleteData=1`, and which `…/plugins/:name/data` measures. Absent: a server older than
     * that rule, which has no such route.
     */
    workbenchData?: Record<string, { files: number; bytes: number }>;
    /** The library plugins the Agent's list says it is behind on. */
    pluginUpdates?: PluginUpdateRef[];
    /** The library plugins the Agent's list says its copy is newer than, with the library's version. */
    pluginsAhead?: PluginUpdateRef[];
    /** A server from before the workbench switches and the plugin uninstall. */
    older?: boolean;
    /** The signed-in user's role in the Project (by default its owner). */
    role?: "owner" | "member";
    /** Whether the signed-in user is the server's administrator (by default yes). */
    admin?: boolean;
    /** How the library's server modules stand on this server (by default the field is absent). */
    modules?: PluginModuleStatus[];
    /** The Skills this server's Agent already has installed (by default none). */
    skills?: string[];
    /** The keys the Agent's API holds; a DELETE of one removes it. */
    apiKeys?: AgentApiKeyInfo[];
    /** This server's organizations (by default none); their employees join its Agents. */
    organizations?: FakeOrganization[];
    /**
     * Directories the Files panel's directory routes can read (by default none): absolute
     * directory → root-level file name → its text. Any other directory is not found.
     */
    files?: Record<string, Record<string, string>>;
    /** The signed-in user's stored preferences; absent, `/api/me/prefs` is not found. */
    prefs?: UiPrefs;
    /** The Project's unexpected errors, newest first; absent, the Cost Center's reads are not found. */
    unexpectedErrors?: UsageErrorItem[];
  } = {},
): AgentServer {
  const installKey = (machineId: string | null, agentId: string) => `${machineId ?? ""}/${agentId}`;
  /** Installed Skill names by `<machine or "">/<agent>`. */
  const installs = new Map<string, string[]>(
    options.skills ? [[installKey(null, AGENT_ID), options.skills]] : [],
  );
  const machines = (options.machines ?? []).map((m) => ({ ...m, agents: [...m.agents] }));
  /** This server's library; a server install adds to it. */
  const library = [...(options.library ?? [])];
  let apiSettings: AgentApiSettings = {
    enabled: true,
    open: false,
    approvalMode: "read-only",
    keys: [...(options.apiKeys ?? [])],
    model: null,
    thinkingLevel: null,
    maxConcurrentRuns: 4,
    workspace: null,
  };
  let stored = initial;
  let workbenches = [...(options.workbenches ?? [])];
  const building = new Set<string>();
  let appCenterLayout: AppCenterLayout | null = options.appCenterLayout ?? null;
  const apps = [...(options.apps ?? [])];
  const hiddenApps = [...(options.hiddenApps ?? [])];
  let partSkills = [...(options.parts?.skills ?? [])];
  let partHooks = [...(options.parts?.hooks ?? [])];
  let partMcp = [...(options.parts?.mcpServers ?? [])];
  let receipts = [...(options.parts?.receipts ?? [])];
  let pluginUpdates = [...(options.pluginUpdates ?? [])];
  let pluginsAhead = [...(options.pluginsAhead ?? [])];
  let modules = options.modules?.map((m) => ({ ...m }));
  /** The workbenches switched off, and the Agent-wide switch. */
  const switchedOff = new Set<string>();
  let allOn = true;
  /** A workbench as the list describes it: with its switch, unless the server predates them. */
  const listed = (w: WorkbenchInfo): WorkbenchInfo =>
    options.older
      ? w
      : { ...w, enabled: !switchedOff.has(w.id), showInSidebar: w.showInSidebar !== false };
  /** The workbenches an Agent's sidebar lists: running, with a page, and not hidden from it. */
  const sidebarOf = (list: readonly WorkbenchInfo[]) =>
    list.filter((w) => !switchedOff.has(w.id) && w.tabs.length > 0 && w.showInSidebar !== false);
  /** A workbench's shortcut, as the App Center's list and the sidebar's list give it. */
  const shortcutOf = (agentId: string, agentName: string, w: WorkbenchInfo): AppCenterShortcut => {
    const first = w.tabs[0];
    const titleZh = w.appCenter?.titleZh ?? first?.titleZh;
    const tab = w.appCenter?.tab ?? first?.key;
    // The install receipt names the plugin, as the server reads `.plugin.json`.
    const plugin = receipts.find((r) => r.name === w.id)?.plugin;
    return {
      agentId,
      agentName,
      workbenchId: w.id,
      ...(plugin !== undefined ? { plugin } : {}),
      title: w.appCenter?.title ?? first?.title ?? w.name,
      ...(titleZh !== undefined ? { titleZh } : {}),
      ...(w.icon !== undefined ? { icon: w.icon } : {}),
      ...(w.lucide !== undefined ? { lucide: w.lucide } : {}),
      path: `/app/${PROJECT_ID}/${agentId}/${w.id}${w.appCenter?.tab ? `/${w.appCenter.tab}` : ""}`,
      ...(tab !== undefined ? { tab } : {}),
      ...(w.pageId !== undefined ? { pageId: w.pageId } : {}),
      ...(building.has(w.id)
        ? { build: "building" as const }
        : w.error !== null
          ? { build: "failed" as const, error: w.error }
          : { build: "ready" as const }),
      ...(options.older ? {} : { showInSidebar: w.showInSidebar !== false }),
    };
  };
  let vault: VaultEntryInfo[] = [{ key: "GITHUB_TOKEN", valueMasked: "gh****" }];
  let schedules: ScheduleItem[] = (options.schedules ?? [])
    .filter((s) => s.machineId === undefined)
    .map((s) => s.item);
  /** Each machine's tasks, by machine id: a request through a machine reads and writes these. */
  const machineSchedules = new Map<string, ScheduleItem[]>();
  for (const { machineId, item } of options.schedules ?? []) {
    if (machineId !== undefined) {
      machineSchedules.set(machineId, [...(machineSchedules.get(machineId) ?? []), item]);
    }
  }
  /** The tasks on the server a request reached, and their replacement. */
  const schedulesOn = (machine: string | null) =>
    machine === null ? schedules : (machineSchedules.get(machine) ?? []);
  const setSchedulesOn = (machine: string | null, next: ScheduleItem[]) => {
    if (machine === null) schedules = next;
    else machineSchedules.set(machine, next);
  };
  /** Bindings by `<machine or "">/<session>`: each server keeps its own conversations'. */
  const messagingKey = (machineId: string | null, sessionId: string) =>
    `${machineId ?? ""}/${sessionId}`;
  const messaging = new Map<string, MessagingChannelState[]>(
    (options.messaging ?? []).map((entry) => [
      messagingKey(entry.machineId ?? null, entry.sessionId),
      entry.bindings,
    ]),
  );
  /** Agents' own pictures by `<machine or "">/<agent>`: the data URL written and its revision. */
  const avatarKey = (machineId: string | null, agentId: string) => `${machineId ?? ""}/${agentId}`;
  const avatars = new Map<string, { dataUrl: string; rev: string }>();
  /** The `avatarRev` an Agent's list entry carries on that server, when it has a picture. */
  const avatarFields = (machineId: string | null, agentId: string) => {
    const avatar = avatars.get(avatarKey(machineId, agentId));
    return avatar === undefined ? {} : { avatarRev: avatar.rev };
  };
  let prefs: UiPrefs | null = options.prefs === undefined ? null : { ...options.prefs };
  let refusal: { status: number; code: string; message: string } | null = null;
  let held: Array<() => void> | null = null;
  /** Per held machine, the answers waiting for its release. */
  const machineHolds = new Map<string, Array<() => void>>();
  /** Reads to fail once each, oldest first: the server they are on and the path they match. */
  let failures: Array<{ machine: string | null; path: RegExp }> = [];
  /** Reads a page answers once each (a proxy that did not forward it), in the same shape. */
  let pages: Array<{ machine: string | null; path: RegExp }> = [];
  /** Requests to hold once each, oldest first, with the answers they wait for. */
  let oneHolds: Array<{ machine: string | null; path: RegExp; waiting: Array<() => void> }> = [];
  let organizations = (options.organizations ?? []).map((o) => ({
    ...o,
    employees: [...o.employees],
  }));
  /**
   * This server's Agents: the one the suites configure, unless a test deleted it, the further
   * ones a suite names, and every employee.
   */
  let localAgentIds = [
    ...new Set([
      AGENT_ID,
      ...(options.moreAgents ?? []).map((a) => a.agentId),
      ...organizations.flatMap((o) => o.employees.map((e) => e.agentId)),
    ]),
  ];
  /** The names this server's Agents were created with here (a create), as its list answers them. */
  const createdNames = new Map<string, string>();
  /** The organizations employing an Agent, as the Agent list carries them. */
  const employmentsOf = (agentId: string): Employment[] =>
    organizations.flatMap((o) =>
      (o.chartUnreadable === true ? o.employees.slice(0, 1) : o.employees)
        .filter((e) => e.agentId === agentId)
        .map((e) => ({
          orgId: o.orgId,
          orgName: o.name,
          title: e.title,
          status: "active" as const,
        })),
    );
  const answered: Array<{ method: string; path: string; machine: string | null }> = [];
  let mcpTest: (entry: MCPServerConfig) => McpServerTestResponse = () => ({
    ok: true,
    tools: [],
    latencyMs: 1,
  });

  /** The refusal a write meets, if one was asked for (it answers one write only). */
  const refused = (): Response | null => {
    if (refusal === null) return null;
    const { status, code, message } = refusal;
    refusal = null;
    return apiError(status, code, message);
  };

  const summaryOf = (agentId: string): AgentSummary => ({
    agentId,
    createdAt: "2026-01-01T00:00:00Z",
    activeSessionCount: 0,
    sessionCount: 0,
    sessionActivity: [],
    toolCount: stored.config.toolsBuiltin.length,
    version: 1,
    kernelOutdated: false,
    vaultKeyCount: vault.length,
    scheduleCount: schedules.length,
    skillCount: 0,
    hookCount: 0,
    workbenchCount: workbenches.length,
    memoryCount: 0,
    apiEnabled: false,
    pluginUpdates: agentId === AGENT_ID ? pluginUpdates : [],
    ...(agentId === AGENT_ID && pluginsAhead.length > 0 ? { pluginsAhead } : {}),
  });

  /** Machines the list leaves out for now (setListed). */
  const unlisted = new Set<string>();
  /** The machines list as this server reports it: itself first, then each machine. */
  const machinesList = (): MachineInfo[] => [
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
    ...machines
      .filter((m) => !unlisted.has(m.machineId))
      .map((m): MachineInfo => ({
        id: `ssh:${m.alias}`,
        alias: m.alias,
        installed: { version: "0.2.16", at: "2026-10-01T00:00:00Z" },
        member: true,
        machineId: m.machineId,
        local: false,
        connection: m.reconnecting === true ? null : { pid: 4242 },
        socket: null,
        ...(m.reconnecting === true
          ? {
              reconnect: {
                since: "2026-10-15T00:00:00Z",
                attempts: 2,
                maxAttempts: 8,
                nextAt: null,
                lastError: null,
                diagnosis: null,
              },
            }
          : {}),
        keepConnected: true,
        api: null,
        status: { state: "running", checkedAt: "2026-10-15T00:00:00Z", port: 7371 },
        root: "/home/penguin/.penguin/data",
      })),
  ];

  /** What a machine answers itself: its own Agent list; anything else is the shared state below. */
  const machineAnswer = (request: FetchRequest): Response | null => {
    const machine = machines.find((m) => m.machineId === request.machine);
    if (machine === undefined || machine.reconnecting === true) {
      return apiError(503, "not_connected", `No live forward to ${request.machine}`);
    }
    const agentsPath = `/api/projects/${PROJECT_ID}/agents`;
    if (request.path === agentsPath && request.method === "GET") {
      // Created on the machine after everything here, one day apart in list order. A machine's
      // `system_agent` is its own system Agent, as every server provisions one.
      return json({
        agents: machine.agents.map((id, i) => ({
          ...summaryOf(id),
          ...avatarFields(machine.machineId, id),
          name: id,
          createdAt: `2026-10-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
          ...(id === "system_agent" ? { system: true } : {}),
          ...machine.marks,
        })),
      });
    }
    if (request.path === agentsPath && request.method === "POST") {
      const body = request.body as { agentId: string; name?: string };
      machine.agents.push(body.agentId);
      return json({ agent: { ...summaryOf(body.agentId), name: body.name ?? body.agentId } });
    }
    if (request.path === "/api/plugins") {
      return json({ groups: [{ id: "all", title: "All", plugins: machine.library ?? [] }] });
    }
    if (request.path === SESSIONS_BATCH_PATH && request.method === "POST") {
      const { requests } = request.body as SessionsBatchRequest;
      return json({
        results: requests.map((r) => ({
          agentId: r.agentId,
          ok: true,
          sessions: (machine.sessions ?? []).filter((s) => s.agentId === r.agentId),
        })),
      });
    }
    if (request.path.startsWith(`${agentsPath}/`) && request.method === "DELETE") {
      const agentId = decodeURIComponent(request.path.slice(agentsPath.length + 1));
      if (!agentId.includes("/")) {
        machine.agents = machine.agents.filter((id) => id !== agentId);
        return new Response(null, { status: 204 });
      }
    }
    return null;
  };

  /** The library of the server a request reached. */
  const libraryOf = (machineId: string | null): PluginItem[] =>
    machineId === null ? library : (machines.find((m) => m.machineId === machineId)?.library ?? []);

  /**
   * The server's rule over the named plugins' modules that do not run: a member's ask for one that
   * is not built in leaves a waiting request, anything else runs. What it did, per plugin.
   */
  const askModules = (names: readonly string[]) => {
    const actions: Array<{ plugin: string; action: "enabled" | "requested" }> = [];
    modules = modules?.map((m): PluginModuleStatus => {
      if (!names.includes(m.plugin) || m.state === "running" || m.request !== undefined) return m;
      if (options.admin === false && !m.builtin) {
        actions.push({ plugin: m.plugin, action: "requested" });
        return {
          ...m,
          request: { status: "pending", mine: true, requestedAt: "2026-11-19T08:00:00Z" },
        };
      }
      actions.push({ plugin: m.plugin, action: "enabled" });
      return { ...m, state: "running", listed: true };
    });
    return actions;
  };

  const answer = (request: FetchRequest): Response => {
    const { method, path } = request;
    if (request.machine !== null) {
      const own = machineAnswer(request);
      if (own !== null) return own;
    }
    if (path === "/api/me") {
      return json(
        options.admin === false
          ? { ...ADMIN_ME, user: { ...ADMIN_ME.user, isAdmin: false } }
          : ADMIN_ME,
      );
    }
    if (path === "/api/me/prefs" && prefs !== null) {
      if (method === "PUT") prefs = { ...prefs, ...(request.body as UiPrefs) };
      return json({ prefs });
    }
    const errors = options.unexpectedErrors;
    if (errors !== undefined && path === `/api/projects/${PROJECT_ID}/usage/errors`) {
      return json({ items: errors.slice(0, 1), total: errors.length, rows: errors.length });
    }
    if (errors !== undefined && path === `/api/projects/${PROJECT_ID}/usage`) {
      const bucket: UsageBucket = {
        total: 0,
        requests: 0,
        cost: null,
        hasUncosted: false,
        toolRequests: 0,
        toolCost: null,
      };
      return json({
        summary: { today: bucket, last7d: bucket, total: bucket },
        groupBy: "date",
        groups: [],
        granularity: "day",
        series: [],
        byAgentSeries: [],
        byModelSeries: [],
        tools: [],
        agentIds: [],
        models: [],
        errors: {
          total: errors.length,
          unexpected: errors.length,
          rows: errors.length,
          recent: errors,
          topCode: null,
        },
      } satisfies UsageResponse);
    }
    if (path === `/api/projects/${PROJECT_ID}/plugins/modules` && method === "POST") {
      const { plugin } = request.body as { plugin: string };
      if (modules?.some((m) => m.plugin === plugin) !== true) {
        return apiError(400, "no_server_module", plugin);
      }
      return json({ modules, moduleActions: askModules([plugin]) });
    }
    if (path === "/api/plugins") {
      if (request.machine === null && options.libraryGroups !== undefined) {
        return json({ groups: options.libraryGroups });
      }
      return json({ groups: [{ id: "all", title: "All", plugins: libraryOf(request.machine) }] });
    }
    if (path === "/api/admin/plugin-config" && options.pluginSettings !== undefined) {
      return json({ plugins: options.pluginSettings });
    }
    if (path === "/api/admin/plugin-modules" && options.moduleRequests !== undefined) {
      const requests = options.moduleRequests;
      return json({ requests, pending: requests.filter((r) => r.decision === null).length });
    }
    if (path === "/api/plugins/registry") {
      return json({ plugins: options.registry ?? [], failures: [], pending: [] });
    }
    if (
      path === `/api/projects/${PROJECT_ID}/plugins/installed` &&
      method === "POST" &&
      options.serverInstalls !== undefined
    ) {
      const { specifier } = request.body as { specifier: string };
      // The page names the release it installs: `<name>@<version>`.
      const item = options.serverInstalls[specifier.replace(/(?<=.)@[^@/]*$/, "")];
      if (item === undefined) return apiError(404, "plugin_not_found", specifier);
      if (!library.some((p) => p.name === item.name)) library.push(item);
      const result: InstalledPluginsResponse = {
        plugins: [],
        shipped: [],
        file: "project.toml",
        machineId: "local-machine",
        restartPending: false,
        installed: {
          name: specifier,
          version: item.version ?? null,
          library: true,
          modules: false,
        },
      };
      const event = (name: string, data: unknown) =>
        `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
      return new Response(
        event("npm", {}) +
          event("log", { line: `Installed ${specifier} into this server's plugin library.` }) +
          event("result", result),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }
    if (path === "/api/plugins/market" && options.market !== undefined) return json(options.market);
    if (path === `/api/projects/${PROJECT_ID}/plugins/installed` && method === "GET") {
      return json({
        machineId: request.machine ?? "local-machine",
        file: "project.toml",
        restartPending: false,
        shipped: [],
        plugins: [],
      });
    }
    const pluginsPath = /^\/api\/projects\/[^/]+\/agents\/([^/]+)\/plugins$/.exec(path);
    if (pluginsPath !== null) {
      const key = installKey(request.machine, decodeURIComponent(pluginsPath[1]!));
      let moduleActions: ReturnType<typeof askModules> | undefined;
      if (method === "POST") {
        const { names } = request.body as { names: string[] };
        const library = libraryOf(request.machine);
        const missing = names.find((name) => !library.some((p) => p.name === name));
        if (missing !== undefined) return apiError(404, "plugin_not_found", missing);
        const skills = library
          .filter((p) => names.includes(p.name))
          .flatMap((p) => p.skills.map((skill) => skill.name));
        installs.set(key, [...new Set([...(installs.get(key) ?? []), ...skills])]);
        // As a real install does: every part it writes records the plugin's npm version.
        for (const plugin of library.filter((p) => names.includes(p.name))) {
          const recorded = plugin.version ? { pluginVersion: plugin.version } : {};
          const ships = (skill: string) => plugin.skills.some((k) => k.name === skill);
          partSkills = partSkills.map((s) => (ships(s.name) ? { ...s, ...recorded } : s));
          partHooks = partHooks.map((h) => (h.name === plugin.name ? { ...h, ...recorded } : h));
          partMcp = partMcp.map((m) => (m.plugin === plugin.name ? { ...m, ...recorded } : m));
          receipts = receipts.map((r) => (r.plugin === plugin.name ? { ...r, ...recorded } : r));
          if (request.path.startsWith(`${AGENT_PATH}/`)) {
            const servers = stored.config.mcpServers;
            const added = (plugin.mcpServers ?? [])
              .filter((m) => !servers.some((s) => s.name === m.name))
              .map((m) => ({
                name: m.name,
                config: { transport: "http", url: m.target },
                plugin: plugin.name,
              }));
            stored = {
              ...stored,
              config: { ...stored.config, mcpServers: [...servers, ...added] },
            };
          }
        }
        if (request.machine === null) {
          const agentId = decodeURIComponent(pluginsPath[1]!);
          for (const plugin of library.filter((p) => names.includes(p.name)))
            for (const { name } of plugin.workbenches ?? [])
              if (!apps.some((a) => a.agentId === agentId && a.workbenchId === name))
                apps.push({
                  agentId,
                  agentName: agentId,
                  workbenchId: name,
                  title: plugin.title ?? plugin.name,
                  plugin: plugin.name,
                  path: `/app/${PROJECT_ID}/${agentId}/${name}`,
                  build: "ready",
                });
        }
        pluginUpdates = pluginUpdates.filter((u) => !names.includes(u.name));
        pluginsAhead = pluginsAhead.filter((u) => !names.includes(u.name));
        if (modules !== undefined && request.machine === null) {
          moduleActions = askModules(names);
        }
      }
      const version = (name: string) =>
        libraryOf(request.machine)
          .flatMap((p) => p.skills)
          .find((skill) => skill.name === name)?.version ?? "";
      /** The npm version an install of the plugin shipping Skill `name` recorded on it. */
      const recordedOn = (name: string) => {
        const owner = libraryOf(request.machine).find((p) => p.skills.some((k) => k.name === name));
        return owner?.version ? { pluginVersion: owner.version } : {};
      };
      const installed = (installs.get(key) ?? []).filter(
        (name) => !partSkills.some((skill) => skill.name === name),
      );
      return json({
        skills: [
          ...partSkills,
          ...installed.map((name) => ({
            name,
            description: "",
            version: version(name),
            ...recordedOn(name),
          })),
        ],
        hooks: partHooks,
        mcpServers: partMcp,
        workbenches: receipts,
        ...(modules !== undefined && request.machine === null ? { modules } : {}),
        ...(method === "POST" && moduleActions !== undefined ? { moduleActions } : {}),
      });
    }
    if (path === "/api/projects") {
      const project = (projectId: string, name: string) => ({
        projectId,
        name,
        role: options.role ?? "owner",
        ownerUserId: "admin",
        createdAt: "2026-01-01T00:00:00Z",
      });
      return json({
        projects: [
          project(PROJECT_ID, "Project"),
          ...(options.otherProject ? [project(OTHER_PROJECT_ID, "Other")] : []),
        ],
      });
    }
    if (options.otherProject && path === `/api/projects/${OTHER_PROJECT_ID}/agents`) {
      return json({ agents: [] });
    }
    if (path === `/api/projects/${PROJECT_ID}/agents` && method === "GET") {
      const unreadableCharts = organizations
        .filter((o) => o.chartUnreadable === true)
        .map((o) => ({ orgId: o.orgId, orgName: o.name }));
      return json({
        agents: localAgentIds.map((id) => {
          const employments = employmentsOf(id);
          return {
            ...summaryOf(id),
            ...avatarFields(null, id),
            name: id === AGENT_ID ? stored.config.name : (createdNames.get(id) ?? id),
            ...(id === AGENT_ID && stored.config.author !== undefined
              ? { author: stored.config.author }
              : {}),
            ...(employments.length > 0 ? { employments } : {}),
            ...options.moreAgents?.find((a) => a.agentId === id),
          };
        }),
        ...(unreadableCharts.length > 0 ? { unreadableCharts } : {}),
      });
    }
    if (path === `/api/projects/${PROJECT_ID}/chat-defaults`)
      return json(options.chatDefaults ?? {});
    if (path === `/api/projects/${PROJECT_ID}/models`)
      return json(options.models ?? { models: [], providers: {} });
    if (path === `/api/projects/${PROJECT_ID}/machines`) {
      return json({ machines: machinesList(), imageVersion: "0.2.16", job: null, jobs: [] });
    }
    if (path === `/api/projects/${PROJECT_ID}/messaging/account-holders` && method === "GET") {
      return json(options.accountHolders ?? { holders: [], unreachable: [] });
    }
    const avatarPath = /^\/api\/projects\/[^/]+\/agents\/([^/]+)\/avatar$/.exec(path);
    if (avatarPath !== null && method === "PUT") {
      const refusedWrite = refused();
      if (refusedWrite !== null) return refusedWrite;
      const key = avatarKey(request.machine, decodeURIComponent(avatarPath[1]!));
      const { avatar } = request.body as { avatar: string | null };
      if (avatar === null) {
        avatars.delete(key);
        return json({});
      }
      const rev = `rev${avatars.size + 1}`;
      avatars.set(key, { dataUrl: avatar, rev });
      return json({ avatarRev: rev });
    }
    const messagingPath = /^\/api\/sessions\/([^/]+)\/messaging(?:\/([^/]+)\/state)?$/.exec(path);
    if (messagingPath !== null) {
      const key = messagingKey(request.machine, decodeURIComponent(messagingPath[1]!));
      const bindings = messaging.get(key) ?? [];
      if (messagingPath[2] === undefined) return json({ bindings });
      const channel = messagingPath[2] as MessagingChannel;
      const entry = bindings.find((b) => b.binding.channel === channel);
      if (entry === undefined || method !== "POST") return apiError(404, "not_found");
      const { enabled } = request.body as { enabled: boolean };
      const next: MessagingChannelState = {
        binding: { ...entry.binding, enabled },
        status: { state: enabled ? "connected" : "disconnected" },
      };
      messaging.set(
        key,
        bindings.map((b) => (b === entry ? next : b)),
      );
      return json(next);
    }
    if (/^\/api\/projects\/[^/]+\/agents\/[^/]+\/sessions$/.test(path) && method === "GET") {
      return json({ sessions: [] });
    }
    if (path === SESSIONS_BATCH_PATH && method === "POST") {
      const { requests } = request.body as SessionsBatchRequest;
      return json({
        results: requests.map((r) => ({ agentId: r.agentId, ok: true, sessions: [] })),
      });
    }
    if (method !== "GET") {
      const refusedWrite = refused();
      if (refusedWrite !== null) return refusedWrite;
    }
    if (
      path === `/api/projects/${PROJECT_ID}/organizations` &&
      method === "POST" &&
      request.machine === null
    ) {
      // A creation makes the CEO's Agent, an employee from the start.
      const { orgId, name } = request.body as OrganizationCreateRequest;
      const ceo = `${orgId}_ceo`;
      organizations = [
        ...organizations,
        { orgId, name: name ?? orgId, employees: [{ agentId: ceo, title: "CEO" }] },
      ];
      if (!localAgentIds.includes(ceo)) localAgentIds = [...localAgentIds, ceo];
      return json({ projectId: PROJECT_ID, orgId, name: name ?? orgId }, 201);
    }
    const orgPath =
      /^\/api\/projects\/[^/]+\/organizations\/([^/]+)(?:\/(chart|employees)(?:\/([^/]+))?)?$/.exec(
        path,
      );
    const org =
      orgPath === null || request.machine !== null
        ? undefined
        : organizations.find((o) => o.orgId === decodeURIComponent(orgPath[1]!));
    if (orgPath !== null && request.machine === null) {
      if (org === undefined) return apiError(404, "org_not_found");
      const [, , part, employeeId] = orgPath;
      if (part === undefined && method === "GET") {
        const settings: OrganizationSettings = {
          name: org.name,
          mission: "Run the company",
          status: "active",
          timezone: "UTC",
          approvalMode: "allow-all",
          mentionChainLimit: 3,
          budgetWarnRatio: 0.8,
          budgetPauseRatio: 1,
          createdBy: "admin",
        };
        return json({ settings });
      }
      if (part === undefined && method === "DELETE") {
        const deleteAgents = request.query.get("deleteAgents") === "1";
        const listed = request.query.get("agentIds");
        if (deleteAgents && listed === null) return apiError(400, "bad_request");
        organizations = organizations.filter((o) => o !== org);
        const report: OrganizationDeleteResponse = {
          orgId: org.orgId,
          deletedAgents: [],
          keptAgents: [],
          failedAgents: [],
        };
        if (deleteAgents) {
          const confirmed = new Set(listed === "" ? [] : (listed ?? "").split(","));
          const unreadable = organizations
            .filter((o) => o.chartUnreadable === true)
            .map((o) => ({ orgId: o.orgId, orgName: o.name }));
          for (const { agentId, busy } of org.employees) {
            if (
              agentId === "default_agent" ||
              options.moreAgents?.some((a) => a.agentId === agentId && a.system === true)
            ) {
              report.keptAgents.push({ agentId, reason: "builtin" });
            } else if (employmentsOf(agentId).length > 0) {
              report.keptAgents.push({ agentId, reason: "employed_elsewhere" });
            } else if (unreadable.length > 0) {
              report.keptAgents.push({ agentId, reason: "employment_unknown" });
              report.unreadableCharts = unreadable;
            } else if (!confirmed.has(agentId)) {
              report.keptAgents.push({ agentId, reason: "not_confirmed" });
            } else if (busy === true) {
              report.failedAgents.push({
                agentId,
                code: "agent_folder_busy",
                message:
                  "The agent's folder could not be moved aside (EBUSY). Nothing was deleted.",
              });
            } else {
              localAgentIds = localAgentIds.filter((id) => id !== agentId);
              const deletion = { deletionId: `${agentId}-0`, agentId, total: 0, removed: 0 };
              report.deletedAgents.push({ agentId, deletion: { ...deletion, phase: "done" } });
            }
          }
        }
        return org.answerLost === true ? apiError(504, "gateway_timeout") : json(report);
      }
      const employeeItem = (e: { agentId: string; title: string }, i: number) => ({
        agentId: e.agentId,
        name: e.agentId,
        title: e.title,
        reportsTo: i === 0 ? null : org.employees[0]!.agentId,
        workspace: i === 0 ? "ceo" : e.agentId,
        state: "idle",
        spend: { own: 0, cumulative: 0 },
      });
      if (part === "chart" && method === "GET") {
        return json({
          ceoAgentId: org.employees[0]!.agentId,
          employees: org.employees.map(employeeItem),
        });
      }
      if (part === "employees" && employeeId === undefined && method === "POST") {
        const body = request.body as OrgHireRequest;
        const agentId = body.newAgent?.agentId ?? body.agentId ?? "";
        if (!localAgentIds.includes(agentId)) localAgentIds = [...localAgentIds, agentId];
        org.employees.push({ agentId, title: body.title });
        return json(employeeItem({ agentId, title: body.title }, org.employees.length - 1), 201);
      }
      if (part === "employees" && employeeId !== undefined && method === "DELETE") {
        // A leave: the Agent stays, no longer this organization's employee.
        const agentId = decodeURIComponent(employeeId);
        org.employees = org.employees.filter((e) => e.agentId !== agentId);
        return new Response(null, { status: 204 });
      }
    }
    const localAgent = /^\/api\/projects\/[^/]+\/agents\/([^/]+)$/.exec(path);
    if (localAgent !== null && method === "DELETE" && request.machine === null) {
      const agentId = decodeURIComponent(localAgent[1]!);
      localAgentIds = localAgentIds.filter((id) => id !== agentId);
      return new Response(null, { status: 204 });
    }
    if (path === `/api/projects/${PROJECT_ID}/agents/import` && method === "POST") {
      const id = request.query.get("agentId") ?? "";
      const overwrite = request.query.get("overwrite") === "1";
      if (overwrite && options.role === "member") return apiError(403, "forbidden");
      if (!overwrite && localAgentIds.includes(id)) {
        const error = { code: "agent_exists", message: id, details: { agentId: id } };
        return json({ error }, 409);
      }
      if (!localAgentIds.includes(id)) localAgentIds = [...localAgentIds, id];
      const mode = overwrite ? "overwritten" : "created";
      return json(
        { agent: summaryOf(id), mode, version: 1, sessions: { imported: 2, skipped: ["s1"] } },
        201,
      );
    }
    if (path === `${AGENT_PATH}/archive` && method === "GET") {
      return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
        headers: { "content-disposition": `attachment; filename*=UTF-8''${AGENT_ID}-20261109.zip` },
      });
    }
    if (path === `/api/projects/${PROJECT_ID}/app-center` && method === "GET") {
      const shortcuts: AppCenterShortcut[] = workbenches
        // A workbench switched off, or every one while the Agent-wide switch is off, has no tile.
        .filter((w) => w.appCenter?.show === true && allOn && !switchedOff.has(w.id))
        .map((w) => shortcutOf(AGENT_ID, stored.config.name ?? AGENT_ID, w));
      return json({
        shortcuts: [...shortcuts, ...apps],
        layout: appCenterLayout,
        ...(options.unavailable !== undefined ? { unavailable: options.unavailable } : {}),
      } satisfies AppCenterResponse);
    }
    if (path === `/api/projects/${PROJECT_ID}/app-center/hidden` && method === "GET") {
      // The workbenches whose App Center switch is off, switched off or not.
      const shortcuts: AppCenterShortcut[] = workbenches
        .filter((w) => w.appCenter?.show === false)
        .map((w) => shortcutOf(AGENT_ID, stored.config.name ?? AGENT_ID, w));
      return json({
        shortcuts: [...shortcuts, ...hiddenApps],
        layout: null,
      } satisfies AppCenterResponse);
    }
    if (path === `/api/projects/${PROJECT_ID}/app-center/layout` && method === "PUT") {
      appCenterLayout = (request.body as { layout: AppCenterLayout | null }).layout;
      return json({ layout: appCenterLayout });
    }
    if (path.startsWith(`/api/projects/${PROJECT_ID}/workspace-files`) && method === "GET") {
      const dir = options.files?.[request.query.get("workspace") ?? ""];
      if (dir === undefined) return apiError(400, "workspace_not_found");
      const at = request.query.get("path") ?? "";
      if (path.endsWith("/content")) {
        const text = dir[at];
        if (text === undefined) return apiError(404, "not_found");
        return new Response(text, {
          headers: { "content-type": "text/plain; charset=utf-8", etag: '"v1"' },
        });
      }
      // Root-level files only: nothing below the root is held.
      const entries = at !== "" ? [] : Object.entries(dir);
      return json({
        path: at,
        entries: entries.map(([name, text]) => ({
          name,
          kind: "file" as const,
          sizeBytes: new TextEncoder().encode(text).length,
          mtime: "2026-11-16T00:00:00Z",
        })),
      } satisfies WorkspaceFilesResponse);
    }
    const dataPath = /^\/api\/projects\/[^/]+\/agents\/[^/]+\/plugins\/([^/]+)\/data$/.exec(path);
    if (dataPath !== null && method === "GET" && options.workbenchData !== undefined) {
      const name = decodeURIComponent(dataPath[1]!);
      const data = options.workbenchData;
      return json({
        folders: receipts
          .filter((r) => r.plugin === name && data[r.name] !== undefined)
          .map((r) => ({
            workbench: r.name,
            path: `/data/agents/${AGENT_ID}/app/data/${r.name}`,
            ...data[r.name]!,
            complete: true,
          })),
      });
    }
    const pluginPath = /^\/api\/projects\/[^/]+\/agents\/([^/]+)\/plugins\/([^/]+)$/.exec(path);
    if (pluginPath !== null && method === "DELETE" && !options.older) {
      const key = installKey(request.machine, decodeURIComponent(pluginPath[1]!));
      const name = decodeURIComponent(pluginPath[2]!);
      const failures = (options.uninstallFailures ?? []).filter((f) =>
        [...partSkills.map((s) => s.name), ...partHooks.map((h) => h.name)].includes(f.name),
      );
      const kept = (n: string) => failures.some((f) => f.name === n);
      const own = new Set(
        libraryOf(request.machine)
          .find((p) => p.name === name)
          ?.skills.map((skill) => skill.name) ?? [],
      );
      const removed: PluginUninstallResponse["removed"] = {
        workbenches: receipts.filter((r) => r.plugin === name).map((r) => r.name),
        mcpServers: partMcp.filter((m) => m.plugin === name).map((m) => m.name),
        hooks: partHooks.filter((h) => h.name === name && !kept(h.name)).map((h) => h.name),
        skills: [
          ...new Set([...partSkills.map((s) => s.name), ...(installs.get(key) ?? [])]),
        ].filter((n) => own.has(n) && !kept(n)),
      };
      const count = Object.values(removed).reduce((n, list) => n + list.length, 0);
      if (count + failures.length === 0) return apiError(404, "plugin_not_installed");
      workbenches = workbenches.filter((w) => !removed.workbenches.includes(w.id));
      receipts = receipts.filter((r) => r.plugin !== name);
      partMcp = partMcp.filter((m) => m.plugin !== name);
      const servers = stored.config.mcpServers.filter((m) => m.plugin !== name);
      stored = { ...stored, config: { ...stored.config, mcpServers: servers } };
      partHooks = partHooks.filter((h) => !removed.hooks.includes(h.name));
      partSkills = partSkills.filter((s) => !removed.skills.includes(s.name));
      installs.set(
        key,
        (installs.get(key) ?? []).filter((n) => !removed.skills.includes(n)),
      );
      const keptData =
        options.workbenchData === undefined || request.query.get("deleteData") === "1"
          ? []
          : removed.workbenches
              .filter((id) => options.workbenchData![id] !== undefined)
              .map((id) => ({ workbench: id, path: `/data/agents/${AGENT_ID}/app/data/${id}` }));
      return json({
        removed,
        ...(failures.length > 0 ? { failed: failures } : {}),
        ...(keptData.length > 0 ? { keptData } : {}),
      });
    }
    if (path === `${AGENT_PATH}/workbenches/enabled` && method === "PUT" && !options.older) {
      allOn = (request.body as { enabled: boolean }).enabled;
      return json({ workbenches: workbenches.map(listed), enabled: allOn });
    }
    if (path === `${AGENT_PATH}/workbenches`) {
      if (request.query.get("view") === "sidebar" && !options.older)
        return json({
          apps: sidebarOf(workbenches.filter(() => allOn)).map((w) =>
            shortcutOf(AGENT_ID, stored.config.name ?? AGENT_ID, w),
          ),
        } satisfies WorkbenchSidebarResponse);
      return json(
        options.older ? { workbenches } : { workbenches: workbenches.map(listed), enabled: allOn },
      );
    }
    const otherList = /^\/api\/projects\/[^/]+\/agents\/([^/]+)\/workbenches$/.exec(path);
    const others = otherList === null ? undefined : options.otherWorkbenches?.[otherList[1]!];
    if (others !== undefined && method === "GET") {
      const agentId = otherList![1]!;
      if (request.query.get("view") === "sidebar")
        return json({
          apps: sidebarOf(others).map((w) => shortcutOf(agentId, agentId, w)),
        } satisfies WorkbenchSidebarResponse);
      return json({ workbenches: others.map(listed), enabled: true });
    }
    if (path === `${AGENT_PATH}/workbenches/archive` && method === "POST") {
      const incoming = options.importedWorkbench;
      if (incoming === undefined) return apiError(400, "bad_request", "Not a workbench archive");
      const { overwrite } = request.body as { overwrite?: boolean };
      if (overwrite !== true && workbenches.some((item) => item.id === incoming.id)) {
        return json(
          {
            error: {
              code: "workbench_exists",
              message: `Workbench already exists: ${incoming.id}`,
              details: { workbenchId: incoming.id },
            },
          },
          409,
        );
      }
      workbenches = [...workbenches.filter((item) => item.id !== incoming.id), incoming];
      return json({ workbench: incoming }, 201);
    }
    if (path.startsWith(`${AGENT_PATH}/workbenches/`)) {
      const [id, action] = path.slice(`${AGENT_PATH}/workbenches/`.length).split("/");
      const workbench = workbenches.find((item) => item.id === id);
      if (!workbench) return apiError(404, "workbench_not_found");
      if (method === "DELETE") {
        workbenches = workbenches.filter((item) => item.id !== id);
        receipts = receipts.filter((r) => r.name !== id);
        return new Response(null, { status: 204 });
      }
      if (action === "archive") {
        const refusal = options.archiveRefusal;
        if (refusal !== undefined) return apiError(refusal.status, refusal.code);
        return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          headers: {
            "content-type": "application/zip",
            "content-disposition": `attachment; filename*=UTF-8''${id}-v${workbench.version}.zip`,
          },
        });
      }
      if (action === "history") return json({ versions: options.workbenchVersions ?? [] });
      if ((action === "sidebar" || action === "app-center") && method === "PATCH") {
        const { show } = request.body as { show: boolean };
        const index = workbenches.indexOf(workbench);
        const next =
          action === "sidebar"
            ? { ...workbench, showInSidebar: show }
            : { ...workbench, appCenter: { ...workbench.appCenter, show } };
        workbenches = workbenches.map((item, i) => (i === index ? next : item));
        return json({ workbench: listed(next) });
      }
      if (action === "enabled" && method === "PUT" && !options.older) {
        if ((request.body as { enabled: boolean }).enabled) switchedOff.delete(workbench.id);
        else switchedOff.add(workbench.id);
        return json({ workbench: listed(workbench) });
      }
      if (action === "rollback")
        workbench.revision = (request.body as { revision: string }).revision;
      return json({ workbench: listed(workbench) });
    }
    if (path === `/api/projects/${PROJECT_ID}/agents` && method === "POST") {
      const body = request.body as { agentId: string; name?: string; plugins?: string[] };
      // The plugins are seeded in the same call: an unknown one refuses before the Agent exists.
      const names = body.plugins ?? [];
      const missing = names.find((name) => !libraryOf(null).some((p) => p.name === name));
      if (missing !== undefined) return apiError(404, "unknown_plugin", missing);
      const skills = libraryOf(null)
        .filter((p) => names.includes(p.name))
        .flatMap((p) => p.skills.map((skill) => skill.name));
      if (skills.length > 0) installs.set(installKey(null, body.agentId), skills);
      if (!localAgentIds.includes(body.agentId)) localAgentIds = [...localAgentIds, body.agentId];
      if (body.name !== undefined) createdNames.set(body.agentId, body.name);
      return json({ agent: { ...summaryOf(body.agentId), name: body.name ?? body.agentId } });
    }
    if (path === `${AGENT_PATH}/config`) {
      if (method === "PUT") stored = applyUpdate(stored, request.body as AgentConfigUpdateRequest);
      return json(stored);
    }
    if (path === `${AGENT_PATH}/config/mcp-test` && method === "POST") {
      return json(mcpTest(request.body as MCPServerConfig));
    }
    if (path === `${AGENT_PATH}/vault`) {
      if (method === "PUT") {
        const body = request.body as VaultUpdateRequest;
        vault = body.entries.map((e) => ({
          key: e.key,
          valueMasked:
            e.value === undefined
              ? (vault.find((v) => v.key === e.key)?.valueMasked ?? "")
              : `${e.value.slice(0, 2)}****`,
        }));
      }
      return json({ entries: vault });
    }
    if (path === `/api/projects/${PROJECT_ID}/schedules` && method === "GET") {
      // The Project-wide listing: every task stamped with the Agent whose directory holds it.
      return json({
        schedules: schedulesOn(request.machine).map((s) => ({ ...s, agentId: AGENT_ID })),
        invalidFiles: [],
      });
    }
    if (path === `${AGENT_PATH}/schedules`) {
      if (method === "POST") {
        const body = request.body as ScheduleItem;
        if (schedulesOn(request.machine).some((s) => s.name === body.name))
          return apiError(409, "schedule_exists");
        const item: ScheduleItem = { ...body, status: "active", queued: false };
        setSchedulesOn(request.machine, [...schedulesOn(request.machine), item]);
        return json(item);
      }
      return json({
        schedules: schedulesOn(request.machine),
        invalidFiles: [],
        ...(options.schedulesKnowDays === false ? {} : { knowsDays: true }),
      });
    }
    if (path.startsWith(`${AGENT_PATH}/schedules/`) && method === "PUT") {
      const name = decodeURIComponent(path.slice(`${AGENT_PATH}/schedules/`.length));
      const item: ScheduleItem = {
        ...(request.body as ScheduleItem),
        name,
        status: "active",
        queued: false,
      };
      setSchedulesOn(
        request.machine,
        schedulesOn(request.machine).map((s) => (s.name === name ? item : s)),
      );
      return json(item);
    }
    if (path.startsWith(`${AGENT_PATH}/schedules/`) && method === "DELETE") {
      const name = decodeURIComponent(path.slice(`${AGENT_PATH}/schedules/`.length));
      setSchedulesOn(
        request.machine,
        schedulesOn(request.machine).filter((s) => s.name !== name),
      );
      return new Response(null, { status: 204 });
    }
    if (path === `${AGENT_PATH}/skills`) return json({ skills: partSkills });
    if (path === `${AGENT_PATH}/hooks`) return json({ hooks: partHooks });
    // Uninstalling one Skill or one hook package takes its directory, whoever installed it.
    if (path.startsWith(`${AGENT_PATH}/skills/`) && method === "DELETE") {
      const name = decodeURIComponent(path.slice(`${AGENT_PATH}/skills/`.length));
      partSkills = partSkills.filter((s) => s.name !== name);
      return new Response(null, { status: 204 });
    }
    if (path.startsWith(`${AGENT_PATH}/hooks/`) && method === "DELETE") {
      const name = decodeURIComponent(path.slice(`${AGENT_PATH}/hooks/`.length));
      partHooks = partHooks.filter((h) => h.name !== name);
      return new Response(null, { status: 204 });
    }
    if (path === `${AGENT_PATH}/memory`) {
      return json({
        enabled: stored.config.memory.enabled,
        templateHasMemory: true,
        memoryDir: `${stored.stateDir}/memory`,
        scopes: [],
      });
    }
    if (path === `/api/projects/${PROJECT_ID}/dirs` && options.directory)
      return json(options.directory);
    if (path.startsWith(`${AGENT_PATH}/api/keys/`) && method === "DELETE") {
      const keyId = decodeURIComponent(path.slice(`${AGENT_PATH}/api/keys/`.length));
      apiSettings = { ...apiSettings, keys: apiSettings.keys.filter((k) => k.keyId !== keyId) };
      return new Response(null, { status: 204 });
    }
    // An Agent State package lands whole; its version is the package's own.
    if (path === `${AGENT_PATH}/import` && method === "POST") return json({ version: 2 });
    if (path === `${AGENT_PATH}/api`) {
      if (method === "PUT")
        apiSettings = { ...apiSettings, ...(request.body as Partial<AgentApiSettings>) };
      return json({
        api: apiSettings,
        serverEnabled: true,
      });
    }
    return apiError(404, "not_found");
  };

  /** The failure a read meets, if one was asked for its server and path (it answers one read only). */
  const failed = (request: FetchRequest): Response | null => {
    if (!isRead(request)) return null;
    const match = failures.find((f) => f.machine === request.machine && f.path.test(request.path));
    if (match === undefined) return null;
    failures = failures.filter((f) => f !== match);
    return apiError(
      502,
      "server_unreachable",
      `${request.machine ?? "this server"} did not answer`,
    );
  };

  /** The web page a read meets, if one was asked for its server and path (it answers one read only). */
  const paged = (request: FetchRequest): Response | null => {
    if (!isRead(request)) return null;
    const match = pages.find((p) => p.machine === request.machine && p.path.test(request.path));
    if (match === undefined) return null;
    pages = pages.filter((p) => p !== match);
    return new Response("<!doctype html><html><head></head><body></body></html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  };

  const fetch = stubFetch(async (request) => {
    if (held !== null && !isRead(request)) {
      await new Promise<void>((resolve) => held!.push(resolve));
    }
    const machineHold = request.machine === null ? undefined : machineHolds.get(request.machine);
    if (machineHold !== undefined) await new Promise<void>((resolve) => machineHold.push(resolve));
    const oneHold = oneHolds.find(
      (h) => h.machine === request.machine && h.path.test(request.path),
    );
    if (oneHold !== undefined) {
      oneHolds = oneHolds.filter((h) => h !== oneHold);
      await new Promise<void>((resolve) => oneHold.waiting.push(resolve));
    }
    const response = failed(request) ?? paged(request) ?? answer(request);
    answered.push({ method: request.method, path: request.path, machine: request.machine });
    return response;
  });
  function hold(): void;
  function hold(machineId: string): { release(): void };
  function hold(machineId?: string): { release(): void } | void {
    if (machineId === undefined) {
      held = [];
      return;
    }
    const waiting = machineHolds.get(machineId) ?? [];
    machineHolds.set(machineId, waiting);
    return {
      release: () => {
        if (machineHolds.get(machineId) === waiting) machineHolds.delete(machineId);
        for (const resume of waiting.splice(0)) resume();
      },
    };
  }
  return {
    fetch,
    machineAgents: (machineId) => machines.find((m) => m.machineId === machineId)?.agents ?? [],
    skillsOn: (machineId, agentId) => installs.get(installKey(machineId, agentId)) ?? [],
    config: () => stored,
    vaultKeys: () => vault.map((v) => v.key),
    schedules: () => schedules,
    machineSchedules: (machineId) => machineSchedules.get(machineId) ?? [],
    writes: (path) =>
      fetch.requests.filter(
        (r) =>
          !isRead(r) &&
          (path === undefined ||
            r.path === (path.startsWith("/api/") ? path : `${AGENT_PATH}${path}`)),
      ),
    refuseNext: (status, code, message = code) => {
      refusal = { status, code, message };
    },
    hold,
    failNext: (machine, path) => {
      failures.push({ machine, path });
    },
    pageNext: (machine, path) => {
      pages.push({ machine, path });
    },
    requests: () => [...answered],
    holdNext: (machine, path) => {
      const entry = { machine, path, waiting: [] as Array<() => void> };
      oneHolds.push(entry);
      return {
        release: () => {
          oneHolds = oneHolds.filter((h) => h !== entry);
          for (const resume of entry.waiting.splice(0)) resume();
        },
      };
    },
    localAgents: () => [...localAgentIds],
    release: () => {
      const waiting = held ?? [];
      held = null;
      for (const resume of waiting) resume();
    },
    answerMcpTest: (answer) => {
      mcpTest = answer;
    },
    setListed: (machineId, listed) => {
      if (listed) unlisted.delete(machineId);
      else unlisted.add(machineId);
    },
    setReconnecting: (machineId, reconnecting) => {
      const machine = machines.find((m) => m.machineId === machineId);
      if (machine !== undefined) machine.reconnecting = reconnecting;
    },
    setChartUnreadable: (orgId, unreadable) => {
      const org = organizations.find((o) => o.orgId === orgId);
      if (org !== undefined) org.chartUnreadable = unreadable;
    },
    messagingOn: (machineId, sessionId) => messaging.get(messagingKey(machineId, sessionId)) ?? [],
    avatarOf: (machineId, agentId) => avatars.get(avatarKey(machineId, agentId))?.dataUrl ?? null,
    putWorkbench: (workbench) => {
      workbenches = [...workbenches.filter((item) => item.id !== workbench.id), workbench];
    },
    setBuilding: (workbenchId, on) => {
      if (on) building.add(workbenchId);
      else building.delete(workbenchId);
    },
    appCenterLayout: () => appCenterLayout,
    setModules: (next) => {
      modules = next.map((m) => ({ ...m }));
    },
  };
}

/**
 * Mounts `element` at `path` in the app frame and returns the router. The frame's sidebar link
 * goes to `/chat`; `/agents` is the list the Back link returns to.
 */
/** An event stream that never delivers anything: jsdom has no `EventSource`. */
class SilentEventSource {
  static readonly CLOSED = 2;
  readyState = 0;
  onmessage: unknown = null;
  onopen: unknown = null;
  onerror: unknown = null;
  addEventListener(): void {}
  close(): void {
    this.readyState = SilentEventSource.CLOSED;
  }
}

/** A media query that never matches, and never changes. */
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

export async function mountAgentApp(
  element: ReactElement,
  {
    route = "/agents/:agentId",
    at,
    extra = [],
    pages = [],
    layers = [],
  }: {
    route?: string;
    at: string;
    /** More pages beside the one under test, at their own routes (where it navigates to). */
    extra?: Array<{ path: string; element: ReactElement }>;
    /**
     * The app's page table, as the shell holds it (by default none): what the App Center, the nav
     * and the system Agent's settings read the system apps from (test/helpers/system-app-pages.ts).
     */
    pages?: readonly WebAppPage[];
    /** What the shell mounts beside every page, as its layers are: kept across navigation. */
    layers?: ReactElement[];
  },
) {
  const router = createMemoryRouter(
    [
      {
        element: h(
          "div",
          null,
          h(NavigationGuard),
          h(Link, { to: "/chat" }, "Sidebar chat"),
          h(
            SignedIn,
            null,
            h(
              ProjectProvider,
              null,
              h(MachinesProvider, null, h(SessionsProvider, null, h(Outlet), ...layers)),
            ),
          ),
        ),
        children: [
          { path: "/chat", element: h("p", null, "Chat page") },
          { path: "/agents", element: h("p", null, "Agents list") },
          { path: route, element },
          // Where an Agent card or a create lands when the page under test is not that page.
          ...(route === "/agents/:agentId"
            ? []
            : [{ path: "/agents/:agentId", element: h("p", null, "Agent settings") }]),
          // After the page's own route, so a page mounted at a conversation's path still wins.
          { path: "/chat/:sessionId", element: h("p", null, "Conversation") },
          ...extra,
        ],
      },
    ],
    { initialEntries: ["/chat", at] },
  );
  vi.stubGlobal("EventSource", SilentEventSource);
  vi.stubGlobal("matchMedia", unmatchedQuery);
  const table = { pages, pending: false, quickStarts: [], refresh: async () => null };
  await mount(
    h(
      LocaleProvider,
      null,
      h(
        ThemeProvider,
        null,
        h(
          AuthProvider,
          null,
          h(
            PagesContext.Provider,
            { value: table },
            h(BackgroundProvider, null, h(RouterProvider, { router })),
          ),
          h(UnsavedPrompt),
        ),
      ),
    ),
  );
  return router;
}

/** Where the router is: path and query. */
export const whereIs = (router: { state: { location: { pathname: string; search: string } } }) =>
  `${router.state.location.pathname}${router.state.location.search}`;

/** The address the browser shows: an app in full screen has its own there, whatever the router's is. */
export const shownAddress = ({
  state: { location },
}: {
  state: {
    location: { pathname: string; search: string; mask?: { pathname: string; search: string } };
  };
}) => {
  const { pathname, search } = location.mask ?? location;
  return `${pathname}${search}`;
};

/** The topmost open dialog. */
export function topDialog(): HTMLElement {
  // A confirmation drawn by the kit is an alert dialog.
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]');
  const top = all[all.length - 1];
  if (top === undefined) throw new Error("no dialog on screen");
  return top;
}

/** A label's title: the label element's own first text, or its title span's (the wrapped layout). */
function titleOf(label: HTMLLabelElement): string | undefined {
  const holder = label.htmlFor !== "" ? label : (label.querySelector("span") ?? label);
  return holder.firstChild?.textContent?.trim();
}

/**
 * The text field in `scope` whose label's title is exactly `title` (or whose `aria-label` is) —
 * for short titles ("name", "url") that a substring match would find inside other labels' hints.
 */
export function fieldIn(scope: ParentNode, title: string): HTMLInputElement | HTMLTextAreaElement {
  const fields = [
    ...scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
  ];
  const found = fields.find(
    (f) =>
      f.getAttribute("aria-label") === title ||
      [...(f.labels ?? [])].some((label) => titleOf(label) === title),
  );
  if (found === undefined) throw new Error(`no field titled ${JSON.stringify(title)}`);
  return found;
}

/** The button in `scope` whose text or accessible name is `name`. */
export function buttonIn(scope: ParentNode, name: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
  if (found === undefined) throw new Error(`no button named ${JSON.stringify(name)}`);
  return found;
}

/** Opens the form of a new key on an Agent's Keys page: Add, then the way that is typed by hand. */
export async function openAddKey(): Promise<void> {
  await waitFor(() => hasButton(en.vault.add));
  await click(button(en.vault.add));
  await click(menuItem(en.vault.create.own));
}
