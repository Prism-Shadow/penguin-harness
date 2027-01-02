/**
 * Workbenches: code an Agent keeps in its own directory and the server boots as a module
 * tree of its own — the same manifests and the same tree check the platform's plugins go
 * through (`package.json#penguin.modules` + the default export of `index.ts`). Two
 * interfaces cross the boundary:
 *
 * - `WorkbenchHost` is what the server PUBLISHES into every workbench tree (the workbench's
 *   manifest requires it `from: "Host"`): Sessions of the Project's Agents, opened and run
 *   the way the SDK does it and followed live, a small state document, where its own data,
 *   cache and state folders are, a log line.
 * - `WorkbenchMain` is what a workbench PROVIDES: a JSON request handler the server mounts
 *   under `/api/projects/:p/agents/:a/workbenches/:id/api/*`, which the workbench's own UI
 *   (served from its `ui/` folder) calls.
 *
 * `Workbenches` is the platform-side mechanism the routes drive: list, reload, switch on and
 * off, dispatch, serve a UI file (and the page runtime compiled pages import), and the version
 * history every successful load commits to the Agent State repository — which is what makes an
 * Agent's own edits to its workbench reversible. A method that may record a version takes `by`,
 * the member whose request it serves: that version is authored by them
 * (the library-workbench git-identity module); without it, by the server's Git identity.
 *
 * All three declarations live in the first-party library tree and carry stable `penguin#...` keys.
 */
import type { IconImage } from "@prismshadow/penguin-core";
import type { Opaque } from "@prismshadow/penguin-core/kernel";
import { Interface } from "@prismshadow/penguin-core/kernel";
import type {
  AppCenterShortcut,
  AppCenterUnavailable,
  IconRef,
  WorkbenchApprovalMode,
  WorkbenchDataLevel,
  WorkbenchDataPaths,
  WorkbenchInfo,
  WorkbenchRecord,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchResult,
  WorkbenchTab,
  WorkbenchTabIcon,
  WorkbenchTabRenderer,
  WorkbenchUiRuntime,
  WorkbenchUiRuntimeFile,
  WorkbenchVersion,
  WorkbenchInput,
  WorkbenchAppCenter,
} from "./workbench.js";
import type { VersionAuthor } from "./git-identity.js";
import type { WorkbenchPage } from "./page.js";

/**
 * The approval modes a workbench may open a Session with, the levels its folders are shared at
 * and their paths: the vocabulary moved to the workbenches domain package
 * (@prismshadow/penguin-library-workbench, workbenches restack S19) and re-exported here for the
 * server's own import paths.
 */
export type { WorkbenchApprovalMode, WorkbenchDataLevel, WorkbenchDataPaths } from "./workbench.js";

/** What a workbench provides (its manifest: `provides: { main: "penguin#WorkbenchMain" }`). */
@Interface()
export abstract class WorkbenchMain {
  abstract handle(request: WorkbenchRequest): Promise<WorkbenchResponse>;
}

/** Input passed to an optional Astro-style static prerender entry at publish time. */
export interface WorkbenchPrerenderRequest {
  /** Requested location inside the workbench (e.g. `"/deck.md?rev=..."`). */
  at: string;
  /** Default HTML entry relative to the workbench root (e.g. `"ui/index.html"`). */
  entry: string;
  /** Default site title derived from the tab or folder. */
  title: string;
}

/** Output emitted by an optional Astro-style static prerender entry before `SiteHost.deploy`. */
export interface WorkbenchPrerenderResult {
  /** Optional title override for the published site. */
  title?: string;
  /** Optional HTML entry override (must be a safe relative HTML path). */
  entry?: string;
  /** Optional initial UI state baked into the entry HTML's `<head>` (`#penguin-site-state`). */
  state?: unknown;
  /** Optional prerendered static files (relative path -> UTF-8 content) emitted into the site bundle. */
  files?: Record<string, string>;
}

/**
 * Optional Astro-style static prerender entry (`provides: { prerender: "penguin#WorkbenchPrerender" }`).
 * Runs at publish time to bake UI state or emit prerendered static files into the immutable site bundle.
 */
@Interface()
export abstract class WorkbenchPrerender {
  abstract prerender(request: WorkbenchPrerenderRequest): Promise<WorkbenchPrerenderResult>;
}

/**
 * Host surface published to a running workbench for this Project's Sessions, folders, and state.
 *
 * The server allocates the Page identity (`pageId`) when the workbench boots; the workbench
 * never allocates or chooses one.
 */
@Interface()
export abstract class WorkbenchHost {
  /**
   * Server-allocated ID for this live Page, recorded as the `source` of Sessions it opens.
   *
   * Distinct from the workbench installation `id` (`WorkbenchInfo.id`) and also exposed on
   * module `ctx.pageId` during `create()`. Formatted as `page-YYYY-MM-DD-<14-char Base58>`
   * (local calendar date plus a server-scoped suffix durably reserved in `web.db` so IDs are
   * never recycled). Reserved when the workbench boots and published to `WorkbenchInfo.pageId`
   * only after a boot succeeds; disabled or never-booted descriptors and failed initial boots
   * hold no published binding. Retained in-process across queries and reloads while live;
   * disable (its own switch or the Agent-wide switch), uninstall, observed folder removal,
   * Agent release, or server restart drops the binding so the next successful boot reserves a
   * fresh ID.
   */
  abstract readonly pageId: string;
  /**
   * The Agents of this Project — who `createSession` can be asked to open a Session of. The
   * system Agent, which runs none, is not one of them.
   */
  abstract listAgents(): { agentId: string }[];
  /**
   * Opens a Session of an Agent of this Project — the workbench's own Agent when `agentId`
   * is absent. The SDK's `agent.createSession`. The Session's approval mode is `approvalMode`,
   * `allow-all` when absent; any other value is refused by name.
   */
  abstract createSession(opts?: {
    agentId?: string;
    /** Choose a project model for this Session. Omit it to use the Project default. */
    model?: { provider: string; modelId: string };
    /**
     * `allow-all` (the default) runs every tool call, as a scheduled run does. `deny-all`
     * denies every tool call in the Session: the mode for a Session that only talks, so
     * nothing the person types and nothing the workbench inlines can run a command.
     */
    approvalMode?: WorkbenchApprovalMode;
  }): Promise<{ sessionId: string }>;
  /**
   * Runs one turn in a Session of this Project, new or existing — the SDK's `session.run`.
   * `input` is a list of items like the SDK's, each one `{ text }` today; it reaches the
   * Agent as a message from the server, not from a person. A Session that is busy takes it as a queued follow-up
   * (`queued: true`) instead of refusing it. Resolves once the turn has started; watch it
   * with `sessionResult`.
   */
  abstract run(
    sessionId: string,
    input: WorkbenchInput[],
  ): Promise<{ sessionId: string; queued: boolean }>;
  /** `idle` / `running` / … of a Session of this Project. */
  abstract sessionStatus(sessionId: string): string;
  /** The Session's generated or user-edited title; null until one is available. */
  abstract sessionTitle(sessionId: string): string | null;
  /** A snapshot, not a wait: running until the latest task ends, then its final answer or failure. No tool or thinking messages. */
  abstract sessionResult(sessionId: string): Promise<WorkbenchResult>;
  /**
   * Follows a Session of this Project live: `listener` receives each record the Session
   * publishes from now on — exactly the records `GET /api/sessions/:id/amsp` streams, partial
   * deltas and a subagent's (`origin`) included. Nothing is replayed, so subscribe before
   * `run`. Returns the unsubscribe function; calling it again does nothing. A listener runs
   * after the publish, never inside it, records in order; one that throws is logged and the
   * subscription carries on. A main `task_end` (no `origin`) arrives before the Session reads
   * idle, and `sessionResult` answers `running` until it does. Every subscription ends with the
   * workbench's tree (a reload, a removal), and one whose Session has sat idle with nothing
   * published for the channel hub's idle window ends by itself.
   */
  abstract subscribe(sessionId: string, listener: (record: WorkbenchRecord) => void): () => void;
  /**
   * Where this workbench's data, cache and state folders are at `level` (`agent` when left
   * out). All three exist once this returns, and a link where one of them belongs is refused.
   * At the agent level the Agent's commands may write them even in a `workspace-write` sandbox,
   * so a path in them can be handed to the Agent. The `server` and `machine` levels are for an
   * app installed from a plugin, and throw for a workbench made in place.
   */
  abstract dataPaths(level?: WorkbenchDataLevel): WorkbenchDataPaths;
  /**
   * What to `listen` on for a local socket called `name` at `level` (`agent` when left out):
   * `<stateDir>/<name>`, or on Windows a named pipe (`\\.\pipe\penguin-…-<name>`), which is no
   * path on disk. Throws, naming the limit, when the path would pass the 103 bytes a Unix socket
   * path holds.
   */
  abstract socketPath(name: string, level?: WorkbenchDataLevel): string;
  /** The workbench's own document (`state.json`, kept by the server across reloads and rollbacks). */
  abstract getState(): unknown;
  abstract setState(state: unknown): Promise<void>;
  abstract log(message: string): void;
}

/**
 * Every route that serves a workbench refuses one that does not run — its own switch or the
 * Agent-wide one is off — with 409 `workbench_disabled`: its pages, the page runtime, its API,
 * a reload. Listing, history, rollback (source only), export and removal still work.
 */
@Interface()
export abstract class Workbenches {
  /**
   * Lists every workbench of the Agent, loading enabled workbenches that are stale.
   *
   * Enabled workbenches boot as live Pages and publish a server-allocated `pageId` after their
   * load succeeds. Disabled workbenches are unloaded if live and returned as folder descriptors
   * without booting, reserving, or carrying a `pageId`. Observed missing folders drop their live
   * instances and cached `pageId` bindings.
   */
  abstract list(projectId: string, agentId: string): Promise<WorkbenchInfo[]>;
  /**
   * Returns one workbench as {@link list} does, or `null` when the Agent has no such workbench.
   *
   * Only this workbench is read or loaded, so opening one page does not wait for the Agent's
   * others. Like {@link list}, booting an enabled workbench publishes a server-allocated `pageId`
   * after its load succeeds, while a disabled workbench is unloaded if live and returned as a
   * descriptor without reserving or carrying a `pageId`; an absent folder drops any live instance
   * and cached `pageId` binding.
   */
  abstract one(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchInfo | null>;
  /** The Agent-wide switch: false while `.disabled` sits beside the workbench folders. */
  abstract agentEnabled(projectId: string, agentId: string): Promise<boolean>;
  /**
   * Reads one workbench's folder descriptor without loading it or reserving a `pageId`.
   *
   * Performs no migration, watching, or compilation, and throws 404 `WorkbenchNotFound` for an
   * unknown or unloadable folder. Used by the auth-less install-manifest gate so anonymous
   * requests inspect `package.json` without running the boot lifecycle. Includes `pageId` only
   * while this process holds a live Page binding; disabled and never-booted descriptors omit
   * `pageId`.
   */
  abstract describe(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchInfo>;
  abstract reload(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo>;
  /**
   * After its source was written (an archive import): loads it as `reload` does when it runs,
   * and otherwise answers it as it stands, not loaded.
   */
  abstract reloadIfEnabled(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo>;
  /**
   * Sets one workbench's own switch. Off unloads it at once (its subscriptions and live Page
   * binding end with its tree); on loads it, unless the Agent-wide switch is off. The Project's
   * users hear `workbench_updated`.
   */
  abstract setEnabled(
    projectId: string,
    agentId: string,
    workbenchId: string,
    enabled: boolean,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo>;
  /**
   * Sets the Agent-wide switch, leaving each workbench's own as it is: off unloads every
   * workbench of the Agent at once (ending their live Page bindings), on loads the ones whose
   * own switch is on. Answers the listing after the change; each workbench is announced as
   * `workbench_updated`.
   */
  abstract setAgentEnabled(
    projectId: string,
    agentId: string,
    enabled: boolean,
  ): Promise<{ workbenches: WorkbenchInfo[]; enabled: boolean }>;
  abstract dispatch(
    projectId: string,
    agentId: string,
    workbenchId: string,
    request: WorkbenchRequest,
  ): Promise<WorkbenchResponse>;
  /**
   * Opens (or returns the serving) `WorkbenchPage` for this workbench, carrying its resolved
   * kind, servable `uiDir`, manifests, and `main` handler. Null when the workbench does not exist.
   */
  abstract open(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<Opaque<"WorkbenchPage", WorkbenchPage> | null>;
  /**
   * A file of the page runtime this server serves compiled pages with (React and the shared
   * components), under a workbench that exists; null otherwise.
   */
  abstract uiRuntimeFile(
    projectId: string,
    agentId: string,
    workbenchId: string,
    rel: string,
  ): Promise<WorkbenchUiRuntimeFile | null>;
  /**
   * Whether the Agent has this workbench, read from its folder after any import has ended: false
   * when it has none, a 409 `WorkbenchDisabled` when it does not run. Loads nothing, so a route
   * that serves the same files under every workbench never compiles the Agent's others.
   */
  abstract exists(projectId: string, agentId: string, workbenchId: string): Promise<boolean>;
  /**
   * The workbench's plugin icon (`.svg` markup or `.png` bytes base64-encoded), from its
   * `package.json#penguin.icon`; null when it ships none or the read refuses it. The PWA
   * manifest inlines it; the session tabs default to it. A pure read of the current
   * layout — no migration, like `describe`; the auth-less manifest gate calls this.
   */
  abstract iconSvg(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchTabIcon | null>;
  abstract history(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchVersion[]>;
  /** Restores a version's source; it is loaded (and recorded as the newest version) only when it runs. */
  abstract rollback(
    projectId: string,
    agentId: string,
    workbenchId: string,
    revision: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo>;
  /**
   * Deletes the folder, state and switch included, and records the removal; its earlier
   * versions are no longer listed. The instance goes with it. Its data folder goes too unless
   * `keepData`, which a plugin's uninstall asks for, so installing the plugin again finds it.
   */
  abstract remove(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
    options?: { keepData?: boolean },
  ): Promise<void>;
  /**
   * The App Center of a Project: a shortcut for every workbench of its Agents on this server
   * whose manifest asks to be shown (or explicitly hidden when requested), in Agent list order and by title within an Agent. Read from
   * the manifests, each one's last load status and the loads under way — nothing is loaded or
   * compiled. From then on the Agents' folders are watched, so an edit loads and is announced.
   */
  abstract appCenter(
    projectId: string,
    hidden?: boolean,
    unavailable?: AppCenterUnavailable,
  ): Promise<AppCenterShortcut[]>;
  /**
   * The icon a workbench's App Center declaration names, read and checked again; null when the
   * workbench is unknown, its declaration does not hold up, or it names no icon.
   */
  abstract appCenterIcon(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<Opaque<"IconImage", IconImage> | null>;
  /**
   * The colour icon a workbench's App Center declaration names, read and checked again; null when
   * the workbench is unknown, its declaration or colour icon does not hold up, or it names none.
   */
  abstract appCenterColorIcon(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<Opaque<"IconImage", IconImage> | null>;
  /**
   * The rows of one Agent's sidebar list: the App Center's reading with the sidebar's filter, a
   * shortcut for every workbench that runs, has a tab and carries no `.hidden-from-sidebar`
   * marker, by title. Nothing is loaded or compiled; the Agent's folder is watched from then on.
   */
  abstract sidebar(projectId: string, agentId: string): Promise<AppCenterShortcut[]>;
  /**
   * Writes (`show: false`) or removes the installation's `.hidden-from-sidebar` marker. It is no
   * part of the source, so writing it records no version and does not reload the workbench; the
   * workbench as it then stands is answered and announced.
   */
  abstract setSidebar(
    projectId: string,
    agentId: string,
    workbenchId: string,
    show: boolean,
  ): Promise<WorkbenchInfo>;
  /**
   * Rewrites `penguin.appCenter.show` in the workbench's package.json, and nothing else of it,
   * then reloads the workbench — which records the edit as a version like any other.
   */
  abstract setAppCenter(
    projectId: string,
    agentId: string,
    workbenchId: string,
    show: boolean,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo>;
  /**
   * Lets go of everything held for one Agent before its folder is deleted or its State is
   * replaced: the folder watcher, pending reloads, loads in flight and the loaded instances. A
   * later listing takes them up again, so an Agent whose deletion is then refused loses nothing.
   */
  abstract releaseAgent(projectId: string, agentId: string): Promise<void>;
  /**
   * Runs `work` (an Agent State import) with the Agent's workbenches released as by
   * `releaseAgent` and kept so until it settles: a request for them meanwhile waits for the end
   * instead of watching or loading the directory being replaced.
   */
  abstract whileReleased<T>(projectId: string, agentId: string, work: () => Promise<T>): Promise<T>;
  /**
   * Serializes a single workbench's source replacement (`write`) against its in-flight loads and
   * pending debounced reloads, then reloads it if enabled — leaving the Agent's watcher and all
   * other workbenches undisturbed.
   */
  abstract replaceSource(
    projectId: string,
    agentId: string,
    workbenchId: string,
    write: () => Promise<void>,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo>;
}
