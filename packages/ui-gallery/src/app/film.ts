/**
 * The stage a film of the app is shot on (scripts/films): the demo account with only what the
 * scene brings, and a hand on what the server would send. The script names the scene on the
 * window before the page loads, and moves it through `window.galleryFilm` afterwards; everything
 * a viewer sees in between is the app's own answer to those messages and to the pointer.
 */
import type {
  BuiltinBrowserServerEvent,
  BuiltinBrowserStatus,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { SIDEBAR_WIDTH_KEY } from "../../../web/src/lib/sidebar-width";
import { TREE_VISIBLE_KEY } from "../../../web/src/lib/workspace-tree";
import { IDS } from "./mock/ids";
import type { DemoStore } from "./mock/store";
import type { AmspRecord } from "./mock/types";

/** An app an Agent of the scene has: its page is served by the script at `src`. */
export interface FilmApp {
  id: string;
  title: string;
  titleZh: string;
  /** The icon's URL. */
  icon: string;
  src: string;
  /** Changes when the page does; the open frame reloads on a new one. */
  rev: string;
}

export interface FilmScene {
  user: string;
  project: string;
  /** The conversations of the sidebar, newest first: their rows, and what each says already. */
  sessions: { row: Partial<SessionInfo> & { sessionId: string }; history: AmspRecord[] }[];
  apps: FilmApp[];
  /** The Workspace's files, path to text; one the page streams itself (a video) is empty. */
  files?: Record<string, string>;
  /** Whether the scene is in the desktop app, with its built-in browser. */
  browser?: boolean;
  /** `false` puts the floating launcher away, as a person can in Settings. */
  launcher?: boolean;
  /** The sidebar's width in px, as a person drags it. */
  sidebar?: number;
}

export interface FilmStage {
  /** Sends records on a conversation's stream, stamped now. */
  say(sessionId: string, records: AmspRecord[]): void;
  status(sessionId: string, state: SessionInfo["status"]): void;
  /** Installs an app, or puts a new version of it in its place, as the server announces it. */
  app(app: FilmApp): void;
  /** What the built-in browser's server side announces: a page, the agent's hold, its pointer. */
  browser(event: BuiltinBrowserServerEvent): void;
}

type FilmWindow = Window & { galleryFilmScene?: FilmScene; galleryFilm?: FilmStage };

const AGENT = IDS.agents.general;

/** What a video, whose bytes the page streams itself, weighs in a listing. */
const VIDEO_BYTES = 480_000;

const BROWSER: BuiltinBrowserStatus = {
  available: true,
  backend: "builtin",
  backends: [{ backend: "builtin", available: true }],
  tabs: [],
  activeTabId: null,
  leases: [],
};

export function stageFilm(store: DemoStore, win: Window = window): void {
  const stage = win as FilmWindow;
  const scene = stage.galleryFilmScene;
  if (!scene) return;
  if (scene.sidebar) win.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(scene.sidebar));
  // A file opens at the panel's full width, the tree beside it folded away.
  win.localStorage.setItem(TREE_VISIBLE_KEY, "0");
  const { f } = store;
  const agent = f.agents.find((candidate) => candidate.agentId === AGENT)!;
  f.agents = [agent];
  f.schedules = [];
  f.usageErrors = [];
  f.user.displayName = scene.user;
  f.project.name = scene.project;
  f.chatDefaults.agentId = AGENT;
  f.appCenter = { shortcuts: [], layout: null };
  f.installed[AGENT] = { skills: [], hooks: [], workbenches: [] };
  f.update = { ...f.update, latestVersion: f.update.currentVersion };
  if (scene.launcher === false) f.prefs.launcherHidden = true;
  store.film = { browser: scene.browser ? BROWSER : null };
  f.workspace = { entries: { "": [] }, content: {} };
  for (const [path, content] of Object.entries(scene.files ?? {})) {
    const parts = path.split("/");
    parts.forEach((name, depth) => {
      const folder = (f.workspace.entries[parts.slice(0, depth).join("/")] ??= []);
      if (folder.some((entry) => entry.name === name)) return;
      folder.push({
        name,
        kind: depth === parts.length - 1 ? "file" : "dir",
        sizeBytes: content.length || VIDEO_BYTES,
        mtime: new Date().toISOString(),
      });
    });
    f.workspace.content[path] = content;
  }
  store.clearSessions();
  for (const { row, history } of [...scene.sessions].reverse()) {
    store.stageSession({ agentId: AGENT, ...row }, history);
  }
  const install = (app: FilmApp): WorkbenchInfo => {
    const base = `/api/projects/${IDS.project}/agents/${AGENT}/workbenches/${app.id}`;
    const colorIcon = { url: app.icon, tint: false };
    const workbench: WorkbenchInfo = {
      id: app.id,
      name: app.id,
      version: "1.0.0",
      revision: app.rev,
      uiRev: app.rev,
      loadedAt: null,
      error: null,
      hints: [],
      colorIcon,
      appCenter: { show: true, title: app.title, titleZh: app.titleZh },
      tabs: [
        {
          id: `${app.id}:main`,
          key: "main",
          title: app.title,
          titleZh: app.titleZh,
          renderer: { iframe: { src: app.src } },
        },
      ],
    };
    const installed = f.installed[AGENT]!;
    installed.workbenches = [
      ...(installed.workbenches ?? []).filter((old) => old.id !== app.id),
      workbench,
    ];
    f.appCenter.shortcuts = [
      ...f.appCenter.shortcuts.filter((old) => old.workbenchId !== app.id),
      {
        agentId: AGENT,
        agentName: agent.name ?? AGENT,
        workbenchId: app.id,
        title: app.title,
        titleZh: app.titleZh,
        colorIcon,
        tab: "main",
        build: "ready",
        path: `${base.replace("/api/projects", "/app").replace(/\/agents\/|\/workbenches\//g, "/")}`,
      },
    ];
    return workbench;
  };
  scene.apps.forEach(install);
  stage.galleryFilm = {
    say: (sessionId, records) => {
      for (const record of records) store.stageRecord(sessionId, record);
    },
    status: (sessionId, state) => store.stageStatus(sessionId, state),
    app: (app) => {
      store.userChannel.event({
        type: "workbench_updated",
        projectId: IDS.project,
        agentId: AGENT,
        workbench: install(app),
      });
    },
    browser: (event) => store.userChannel.event(event),
  };
}
