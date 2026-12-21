/**
 * The search palette's host inside the signed-in shell: the panel with every source this
 * Project has data for — conversations, Agents, workspace folders and their files, the commands
 * and the pages — and the ones other modules add (the App Center's apps, the Settings rows).
 * While it is mounted the root host stands down (lib/palette/palette-store.ts).
 *
 * Local first: each source reads what this server already handed the page (the Session list,
 * the Agent list) and answers at once; a server search (conversation titles past the loaded
 * pages, file names in a folder) joins after a pause in typing, cancelled by the next keystroke.
 * Nothing here is read before the panel opens: a source runs only while it is on screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { AgentSummary, SessionInfo } from "@prismshadow/penguin-server/api";
import {
  AgentAvatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@prismshadow/penguin-kit";
import {
  ChevronDownIcon,
  FileTextIcon,
  FolderIcon,
  MessageSquareIcon,
  PanelBottomIcon,
  PanelRightIcon,
  SettingsIcon,
  SidebarIcon,
  SquarePenIcon,
  TerminalIcon,
} from "kubai-icons-react/line";
import type { KubaiIconComponent } from "kubai-icons-react";
import { DRAFT_SESSION_ID, prepareNewChatDraft } from "@prismshadow/penguin-library-session/web";
import * as api from "../../api/endpoints";
import { PaletteDialog, type PalettePlacePicker } from "../../components/palette/palette-dialog";
import { LineIcon } from "../../components/ui/group-list";
import { agentSettingsPath } from "../../lib/agent-location";
import { isConversationAgent } from "../../lib/builtin-agents";
import { matchItems } from "../../lib/palette/palette-match";
import {
  openPalette,
  useAddedPaletteSources,
  useHostShellPalette,
} from "../../lib/palette/palette-store";
import {
  inPlaceProject,
  type PaletteItem,
  type PalettePlace,
  type PaletteQuery,
  type PaletteSource,
} from "../../lib/palette/palette-types";
import { usePaletteFetch } from "../../lib/palette/use-palette-fetch";
import { markSoftwareCompositing } from "../../lib/palette/software-compositing";
import { navKeysFor } from "../../lib/nav-pages";
import { requestSettings } from "../../lib/settings-request";
import { isSidebarRow, isTempWorkspace, workspaceLabel } from "../../lib/session-grouping";
import { machineForSession } from "../../lib/session-machines";
import { hasCommandHandler, runCommand } from "../../lib/shortcuts/dispatcher";
import { formatChord } from "../../lib/shortcuts/format";
import { currentPlatform } from "../../lib/shortcuts/platform";
import { keyboardLayout } from "../../lib/shortcuts/store";
import type { CommandId } from "../../lib/shortcuts/types";
import { displayedBinding, useKeymap } from "../../lib/shortcuts/use-keymap";
import { S } from "../../lib/strings";
import { listSource, usePaletteCommands } from "../../rescue/palette";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import {
  agentDisplayName,
  projectDisplayName,
  rememberProject,
  rememberSelection,
  useProject,
} from "../../state/project";
import { useSessions } from "../../state/sessions";
import { navPagesOf, pageTitle } from "../page-table";
import { useWebAppPages } from "../contributions";
import { DestinationIcon } from "../sidebar/nav-icon";

const glyph = (icon: KubaiIconComponent) => <LineIcon icon={icon} />;

/** A row's chord, as the platform writes it; null while unbound or unreachable on this host. */
function chordOf(id: CommandId): string | null {
  const chord = displayedBinding(id);
  return chord === null
    ? null
    : formatChord(chord, currentPlatform(), keyboardLayout() ?? undefined);
}

/** Whether a row on `machine` (null: this computer) is inside the place searched. */
function inPlace(place: PalettePlace, machine: string | null): boolean {
  return place.machine === "all" || place.machine === machine;
}

// ---------------------------------------------------------------------------------------------
// What the shell does when a row is chosen

interface ShellActions {
  openSession: (s: SessionInfo) => void;
  /** `projectId` names another Project's Agent: choosing it goes there. */
  chatWithAgent: (agentId: string, machineId: string | null, projectId?: string) => void;
  openAgent: (agentId: string, machineId: string | null, projectId?: string) => void;
  chatInFolder: (workspace: string, machineId: string | null) => void;
  go: (path: string) => void;
}

function useShellActions(): ShellActions {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentProject, setCurrentAgentId, setCurrentProjectId } = useProject();
  const userId = user?.userId ?? null;
  const projectId = currentProject?.projectId ?? null;
  return useMemo(() => {
    // Typed-but-unsent draft text becomes a parked draft first, as every New chat does (new-chat.ts).
    const draft = (state: Record<string, unknown>) => {
      if (userId !== null && projectId !== null) prepareNewChatDraft(userId, projectId);
      void navigate(`/chat/${DRAFT_SESSION_ID}`, { state });
    };
    /**
     * A row of another Project is that Project's: choosing it (never the place picker) makes it
     * current, then goes there once the switch has committed — a page that names an Agent
     * belongs to the Project it was opened under (lib/use-opened-in-project.ts).
     */
    const inProject = (target: string | undefined, go: () => void) => {
      if (target === undefined || target === projectId) return go();
      rememberProject(target);
      setCurrentProjectId(target);
      setTimeout(go, 0);
    };
    return {
      openSession: (s) =>
        inProject(s.projectId, () => {
          // The current Agent follows the opened Session's, as the sidebar's row does.
          if (machineForSession(s.sessionId) === null) setCurrentAgentId(s.agentId);
          void navigate(`/chat/${s.sessionId}`);
        }),
      chatWithAgent: (agentId, machineId, target) => {
        if (target !== undefined && target !== projectId) {
          rememberSelection(target, agentId);
          return inProject(target, () =>
            navigate(`/chat/${DRAFT_SESSION_ID}`, { state: { agentId, projectId: target } }),
          );
        }
        // A machine's Agent is not one of this server's, so it cannot be the current Agent: the
        // draft takes it from the route state with the machine's temporary workspace (agents-page.tsx).
        if (machineId === null) setCurrentAgentId(agentId);
        draft(machineId === null ? { agentId } : { agentId, workspace: "", machineId });
      },
      openAgent: (agentId, machineId, target) =>
        inProject(target, () => void navigate(agentSettingsPath(agentId, machineId))),
      chatInFolder: (workspace, machineId) =>
        draft(machineId === null ? { workspace } : { workspace, machineId }),
      go: (path) => void navigate(path),
    };
  }, [navigate, userId, projectId, setCurrentAgentId, setCurrentProjectId]);
}

// ---------------------------------------------------------------------------------------------
// The other Projects

interface OtherProject {
  projectId: string;
  name: string;
  agents: AgentSummary[];
}

/** Each other Project's Agent list, read once a minute at most: the palette opens many times a day. */
const otherAgents = new Map<string, { at: number; read: Promise<AgentSummary[]> }>();
const OTHER_AGENTS_TTL_MS = 60_000;

function readOtherAgents(projectId: string): Promise<AgentSummary[]> {
  const held = otherAgents.get(projectId);
  if (held !== undefined && Date.now() - held.at < OTHER_AGENTS_TTL_MS) return held.read;
  const read = api
    .listAgents(projectId, null)
    .then((res) => res.agents.filter(isConversationAgent))
    .catch(() => []);
  otherAgents.set(projectId, { at: Date.now(), read });
  return read;
}

/**
 * The Projects other than the current one that the place takes in, with their Agents on this
 * server; none while the place is the current Project or one machine (a machine is asked about
 * the current Project only). Read after the panel opens, beside the current Project's local rows.
 */
function useOtherProjects(place: PalettePlace): readonly OtherProject[] {
  const { projects, currentProject } = useProject();
  const currentId = currentProject?.projectId ?? null;
  const wanted = useMemo(
    () =>
      place.machine !== null && place.machine !== "all"
        ? []
        : projects.filter((p) => p.projectId !== currentId && inPlaceProject(place, p.projectId)),
    [projects, currentId, place],
  );
  const key = wanted.map((p) => p.projectId).join("\n");
  const [held, setHeld] = useState<{ key: string; list: OtherProject[] }>({ key: "", list: [] });
  useEffect(() => {
    if (key === "") return;
    let live = true;
    void Promise.all(
      wanted.map(async (p) => ({
        projectId: p.projectId,
        name: projectDisplayName(p),
        agents: await readOtherAgents(p.projectId),
      })),
    ).then((list) => {
      if (live) setHeld({ key, list });
    });
    return () => {
      live = false;
    };
  }, [key]);
  return held.key === key ? held.list : NO_OTHERS;
}
const NO_OTHERS: readonly OtherProject[] = [];

/** How many recent conversations each other Project's Agent offers while the field is empty. */
const OTHER_RECENT_PER_AGENT = 3;

// ---------------------------------------------------------------------------------------------
// Conversations

/** How many of the loaded conversations become rows: more than any tab draws. */
const LOCAL_ROWS = 60;

/** What a conversation's detail is matched on: its Agent and its folder, as its row shows them. */
function rowDetail(s: SessionInfo, agentName: (id: string) => string): string {
  const agent = agentName(s.agentId);
  return isTempWorkspace(s.workspace) ? agent : `${agent} ${workspaceLabel(s.workspace)}`;
}

/** The most entries the sessions batch takes (MAX_BATCH_REQUESTS in the server's route). */
export const BATCH_MAX = 256;

/** `list` in runs of at most `size`. */
export function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** How many conversations a server search asks each Agent for. */
const SEARCH_PER_AGENT = 8;

function sessionItem(
  s: SessionInfo,
  agentName: (id: string) => string,
  actions: ShellActions,
  projectName?: string,
): PaletteItem {
  const folder = isTempWorkspace(s.workspace) ? null : workspaceLabel(s.workspace);
  const where = [projectName, agentName(s.agentId), folder].filter((x): x is string => !!x);
  return {
    id: `session:${s.sessionId}`,
    title: s.title ?? S.chat.defaultSessionTitle,
    detail: where.join(" / "),
    icon: glyph(MessageSquareIcon),
    run: () => actions.openSession(s),
  };
}

function useConversations(query: PaletteQuery, actions: ShellActions) {
  const { sessions } = useSessions();
  const { currentProject, agents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const place = query.place;
  const here = inPlaceProject(place, projectId);
  const others = useOtherProjects(place);
  const names = useMemo(() => {
    const map = new Map(agents.map((a) => [a.agentId, agentDisplayName(a)]));
    for (const p of others)
      for (const a of p.agents) map.set(`${p.projectId}/${a.agentId}`, agentDisplayName(a));
    return map;
  }, [agents, others]);
  const agentName = useCallback((id: string) => names.get(id) ?? id.split("/").pop()!, [names]);
  const rows = useMemo(
    () =>
      here
        ? sessions.filter((s) => isSidebarRow(s) && inPlace(place, machineForSession(s.sessionId)))
        : [],
    [sessions, place, here],
  );
  const text = query.text;
  const conversationAgents = useMemo(
    () => agents.filter(isConversationAgent).map((a) => a.agentId),
    [agents],
  );
  // The loaded pages answer at once; the server's title search finds the rest of this server's,
  // and the other Projects in the place answer with their recent or matching conversations.
  const asks: Array<{ projectId: string; agentIds: string[] }> = [
    ...(here && projectId !== null && inPlace(place, null) && text !== ""
      ? [{ projectId, agentIds: conversationAgents }]
      : []),
    // One typed letter asks this Project alone: every other Project waits for a second one.
    ...(text.length === 1
      ? []
      : others.map((p) => ({ projectId: p.projectId, agentIds: p.agents.map((a) => a.agentId) }))),
  ];
  // One request a Project: every Agent's page in one batch, searched by title when there is text.
  const fetched = usePaletteFetch(
    asks.length > 0
      ? `${asks.map((a) => `${a.projectId}:${a.agentIds.join(",")}`).join("\n")}\n${text}`
      : null,
    async (signal) => {
      const answers = await Promise.allSettled(
        // One request a Project, or one per BATCH_MAX Agents for a Project with more: the
        // server refuses a longer batch whole.
        asks.flatMap((ask) =>
          chunks(ask.agentIds, BATCH_MAX).map(async (agentIds) => {
            const res = await api.batchSessions(
              ask.projectId,
              agentIds.map((agentId) => ({
                agentId,
                limit: text === "" ? OTHER_RECENT_PER_AGENT : SEARCH_PER_AGENT,
                order: "activity",
                category: "active",
                ...(text !== "" ? { search: text } : {}),
              })),
              null,
              signal,
            );
            return res.results.flatMap((r) => (r.ok ? r.sessions : []));
          }),
        ),
      );
      return answers.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
    },
  );
  /** The Projects this answer may speak for: a row of any other (an older answer's) is dropped. */
  const askedKey = asks.map((a) => a.projectId).join("\n");
  return useMemo(() => {
    const asked = new Set(askedKey.split("\n"));
    // Only the rows the panel can show become items: matched on their bare title and detail
    // first, so a Project of hundreds of conversations builds a few dozen rows, not all of them.
    const local = matchItems(
      rows.map((s) => ({
        s,
        title: s.title ?? S.chat.defaultSessionTitle,
        detail: rowDetail(s, agentName),
      })),
      text,
    )
      .slice(0, LOCAL_ROWS)
      .map(({ s }) => sessionItem(s, agentName, actions));
    const seen = new Set(local.map((item) => item.id));
    const projectNames = new Map(others.map((p) => [p.projectId, p.name]));
    // Server rows join after the loaded ones, so the rows on screen keep their places.
    const more = (fetched.data ?? [])
      .filter(
        (s) =>
          isSidebarRow(s) &&
          asked.has(s.projectId) &&
          inPlaceProject(place, s.projectId) &&
          !seen.has(`session:${s.sessionId}`),
      )
      .sort((a, b) => (b.lastActiveAt ?? "").localeCompare(a.lastActiveAt ?? ""))
      .map((s) => {
        const other = projectNames.get(s.projectId);
        return sessionItem(
          s,
          other === undefined ? agentName : (id) => agentName(`${s.projectId}/${id}`),
          actions,
          other,
        );
      });
    return {
      items: [...local, ...(text === "" ? more : matchItems(more, text))],
      pending: fetched.pending,
    };
  }, [rows, text, fetched.data, fetched.pending, agentName, actions, others, place, askedKey]);
}

// ---------------------------------------------------------------------------------------------
// Agents

function agentItem(
  agent: AgentSummary,
  machineId: string | null,
  projectId: string | null,
  actions: ShellActions,
  /** Another Project's Agent: its Project's id and name. */
  other?: { projectId: string; name: string },
): PaletteItem {
  const rev = (agent as AgentSummary & { avatarRev?: string }).avatarRev;
  const src =
    rev !== undefined && projectId !== null
      ? api.agentAvatarUrl(projectId, agent.agentId, rev, machineId)
      : undefined;
  const detail = [other?.name, agent.description].filter((x): x is string => !!x).join(" / ");
  return {
    id: `agent:${other?.projectId ?? ""}:${machineId ?? ""}:${agent.agentId}`,
    title: agentDisplayName(agent),
    ...(detail !== "" ? { detail } : {}),
    keywords: [agent.agentId],
    icon: <AgentAvatar id={agent.agentId} src={src} size={18} />,
    run: () => actions.chatWithAgent(agent.agentId, machineId, other?.projectId),
    secondary: {
      label: S.commandPalette.openAgentPage,
      run: () => actions.openAgent(agent.agentId, machineId, other?.projectId),
    },
  };
}

function useAgents(query: PaletteQuery, actions: ShellActions) {
  const { currentProject, agents } = useProject();
  const { sessions } = useSessions();
  const projectId = currentProject?.projectId ?? null;
  const place = query.place;
  const text = query.text;
  const others = useOtherProjects(place);
  const ready = query.ready;
  return useMemo(() => {
    if (!inPlace(place, null)) return { items: [] };
    const mine = inPlaceProject(place, projectId) ? agents.filter(isConversationAgent) : [];
    // Before the panel's first frame is up: no avatars drawn, only whether there are Agents.
    if (!ready) return { items: [], available: mine.length > 0 || others.length > 0 };
    // Recents: the Agents of the latest conversations first, then the rest in the list's order.
    const order = new Map<string, number>();
    for (const s of sessions) if (!order.has(s.agentId)) order.set(s.agentId, order.size);
    const ordered =
      text === ""
        ? [...mine].sort(
            (a, b) => (order.get(a.agentId) ?? Infinity) - (order.get(b.agentId) ?? Infinity),
          )
        : mine;
    // The other Projects' Agents follow the current Project's.
    const theirs = others.flatMap((p) =>
      p.agents.map((a) =>
        agentItem(a, null, p.projectId, actions, { projectId: p.projectId, name: p.name }),
      ),
    );
    return {
      items: matchItems(
        [...ordered.map((a) => agentItem(a, null, projectId, actions)), ...theirs],
        text,
      ),
    };
  }, [agents, sessions, projectId, place, text, actions, others, ready]);
}

// ---------------------------------------------------------------------------------------------
// Workspace folders, and the files in them

interface Folder {
  path: string;
  machineId: string | null;
}

/** The folders of the loaded conversations, most recently used first; the temporary one is not a folder. */
function useFolders(place: PalettePlace): Folder[] {
  const { sessions } = useSessions();
  const { currentProject } = useProject();
  const here = inPlaceProject(place, currentProject?.projectId ?? null);
  return useMemo(() => {
    const seen = new Set<string>();
    const out: Folder[] = [];
    // The loaded conversations are the current Project's: another Project's folders are not known.
    if (!here) return out;
    for (const s of sessions) {
      if (s.source === "subagent" || s.source === "company" || isTempWorkspace(s.workspace))
        continue;
      const machineId = machineForSession(s.sessionId);
      if (!inPlace(place, machineId)) continue;
      const key = `${machineId ?? ""}\n${s.workspace}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ path: s.workspace, machineId });
    }
    return out;
  }, [sessions, place, here]);
}

function useWorkspaces(query: PaletteQuery, actions: ShellActions) {
  const folders = useFolders(query.place);
  const { machineLabels } = useSessions();
  const text = query.text;
  return useMemo(
    () => ({
      items: matchItems(
        folders.map((f): PaletteItem => ({
          id: `folder:${f.machineId ?? ""}:${f.path}`,
          title: workspaceLabel(f.path),
          detail:
            f.machineId === null
              ? f.path
              : `${machineLabels.get(f.machineId) ?? f.machineId}: ${f.path}`,
          detailFinds: false,
          icon: glyph(FolderIcon),
          run: () => actions.chatInFolder(f.path, f.machineId),
          secondary: {
            label: S.commandPalette.showConversations,
            run: () => openPalette({ scope: "conversations", query: workspaceLabel(f.path) }),
          },
        })),
        text,
      ),
    }),
    [folders, machineLabels, text, actions],
  );
}

/** How many of the most recent folders a file search walks, and the rows it keeps from each. */
const FILE_FOLDERS = 3;
const FILES_PER_FOLDER = 20;

function useFiles(query: PaletteQuery, actions: ShellActions) {
  const folders = useFolders(query.place);
  const { currentProject } = useProject();
  const { sessionVia } = useAuth();
  const projectId = currentProject?.projectId ?? null;
  const text = query.text;
  const searched = folders.slice(0, FILE_FOLDERS);
  // A name search walks a folder on disk: it waits for two characters, so one letter walks nothing.
  const key =
    query.ready && projectId !== null && text.length >= 2 && searched.length > 0
      ? `${projectId}\n${searched.map((f) => `${f.machineId ?? ""}:${f.path}`).join("\n")}\n${text}`
      : null;
  const fetched = usePaletteFetch(key, async (signal) => {
    const answers = await Promise.allSettled(
      searched.map(async (f) => {
        const dir = { projectId: projectId!, workspace: f.path, machineId: f.machineId };
        const res = await api.searchWorkspaceDirFiles(dir, text, signal);
        return res.hits
          .filter((hit) => hit.kind === "file")
          .slice(0, FILES_PER_FOLDER)
          .map((hit) => ({ dir, path: hit.path }));
      }),
    );
    return answers.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
  });
  return useMemo(() => {
    if (key === null) return { items: [] };
    const items = (fetched.data ?? []).map(({ dir, path }): PaletteItem => {
      const name = path.split("/").pop() ?? path;
      // The desktop window can show the file in its folder on this computer; a browser tab opens it.
      const reveal = sessionVia === "desktop" && dir.machineId === null;
      return {
        id: `file:${dir.machineId ?? ""}:${dir.workspace}:${path}`,
        title: name,
        detail: `${workspaceLabel(dir.workspace)}/${path}`,
        detailFinds: false,
        icon: glyph(FileTextIcon),
        run: () => {
          if (reveal) void api.revealWorkspaceDirFile(dir, path).catch(() => undefined);
          else window.open(api.workspaceDirFileUrl(dir, path), "_blank", "noopener");
        },
        secondary: {
          label: S.commandPalette.newChatHere,
          run: () => actions.chatInFolder(dir.workspace, dir.machineId),
        },
      };
    });
    return { items: matchItems(items, text), pending: fetched.pending };
  }, [key, fetched.data, fetched.pending, sessionVia, text, actions]);
}

// ---------------------------------------------------------------------------------------------
// Commands and pages

/** The shell's own commands, ahead of the palette's standing ones. */
const TOGGLES: ReadonlyArray<{ id: CommandId; icon: KubaiIconComponent; words: string[] }> = [
  { id: "sidebar.toggle", icon: SidebarIcon, words: ["sidebar", "侧栏", "侧边栏"] },
  { id: "dock.toggleRight", icon: PanelRightIcon, words: ["dock", "panel", "右侧"] },
  { id: "dock.toggleBottom", icon: PanelBottomIcon, words: ["dock", "panel", "底部", "下侧"] },
  { id: "terminal.toggle", icon: TerminalIcon, words: ["terminal", "shell", "终端"] },
  { id: "terminal.new", icon: TerminalIcon, words: ["terminal", "shell", "终端"] },
];

function useShellCommands(actions: ShellActions): PaletteItem[] {
  const keymap = useKeymap();
  const standing = usePaletteCommands();
  return useMemo(() => {
    // A toggle is offered while a surface answers it (a page without a dock has no dock toggle).
    const offered = TOGGLES.filter((t) => hasCommandHandler(t.id));
    return [
      {
        id: "cmd:new-chat",
        title: S.commandPalette.newChat,
        keywords: ["new chat", "conversation", "新对话"],
        icon: glyph(SquarePenIcon),
        shortcut: chordOf("chat.new"),
        run: () => {
          if (!runCommand("chat.new")) actions.go(`/chat/${DRAFT_SESSION_ID}`);
        },
      },
      {
        id: "cmd:settings",
        title: S.commandPalette.openSettings,
        keywords: ["settings", "preferences", "设置", "偏好"],
        icon: glyph(SettingsIcon),
        shortcut: chordOf("settings.open"),
        run: () => requestSettings(),
      },
      ...offered.map((t): PaletteItem => ({
        id: `cmd:${t.id}`,
        title: S.shortcuts.commands[t.id],
        keywords: t.words,
        icon: glyph(t.icon),
        shortcut: chordOf(t.id),
        run: () => void runCommand(t.id),
      })),
      ...standing,
    ];
  }, [keymap, standing, actions]);
}

function usePages(actions: ShellActions): PaletteItem[] {
  const all = useWebAppPages();
  const pages = useMemo(() => navPagesOf(all), [all]);
  const { user } = useAuth();
  const { locale } = useLocale();
  return useMemo(
    () =>
      navKeysFor(pages, user?.isAdmin === true).flatMap((key) => {
        const page = pages.find((p) => p.key === key);
        if (page === undefined) return [];
        const name = pageTitle(page, locale);
        return [
          {
            id: `page:${key}`,
            title: S.commandPalette.goTo(name),
            keywords: [page.title ?? key, page.titleZh ?? "", key],
            icon: <DestinationIcon name={page.icon ?? key} />,
            run: () => actions.go(page.path),
          },
        ];
      }),
    [pages, user?.isAdmin, locale, actions],
  );
}

// ---------------------------------------------------------------------------------------------
// The place picker

/**
 * The picker's button, and its menu while open. The menu (Base UI's floating, focus and portal
 * machinery) mounts only while it is open, anchored to the button, which itself never changes:
 * the panel opens many times a day, this menu rarely.
 */
function PlaceMenu({
  open,
  onOpenChange,
  triggerProps,
  face,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerProps: Record<string, unknown>;
  face: ReactNode;
  /** The menu's content, anchored to the button. */
  children: (anchor: React.RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const button = useRef<HTMLButtonElement | null>(null);
  /** A press that began while the menu was open closes it (as an outside press): not again open. */
  const pressedOpen = useRef(false);
  /** Mounted from its opening until its close has finished (its exit and its focus handling). */
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  return (
    <>
      <Button
        {...triggerProps}
        ref={button}
        aria-expanded={open}
        onPointerDown={() => {
          pressedOpen.current = open;
        }}
        onClick={() => {
          if (!open && !pressedOpen.current) onOpenChange(true);
          pressedOpen.current = false;
        }}
      >
        {face}
      </Button>
      {shown && (
        <DropdownMenu
          open={open}
          onOpenChange={onOpenChange}
          // Once closed (its own focus handling done), the caret goes back to the panel's field.
          onOpenChangeComplete={(isOpen: boolean) => {
            if (isOpen) return;
            setShown(false);
            button.current
              ?.closest("[cmdk-root]")
              ?.querySelector<HTMLInputElement>("[cmdk-input]")
              ?.focus();
          }}
        >
          {children(button)}
        </DropdownMenu>
      )}
    </>
  );
}

/** The radio value standing for "this computer" (a machine id is never empty). */
const HERE = "";
/** The radio value standing for every Project (a Project id is never empty). */
const EVERY = "";

/**
 * Where the search looks: every Project or one, every machine, this computer or one machine. It
 * narrows the search and nothing else; the app's current Project stays as it is.
 */
function usePlacePicker(place: PalettePlace, setPlace: (place: PalettePlace) => void) {
  const { projects } = useProject();
  const { machineIds, machineLabels } = useSessions();
  const machineName = (id: string) => machineLabels.get(id) ?? id;
  const projectName = (id: string) => {
    const p = projects.find((x) => x.projectId === id);
    return p === undefined ? id : projectDisplayName(p);
  };
  const parts = [
    place.projectId === null ? null : projectName(place.projectId),
    place.machine === "all"
      ? null
      : place.machine === null
        ? S.commandPalette.thisComputer
        : machineName(place.machine),
  ].filter((x): x is string => x !== null);
  const label = parts.length === 0 ? S.commandPalette.allPlaces : parts.join(" / ");
  const chord = formatChord(
    { code: "ArrowDown", mod: false, ctrl: false, alt: true, shift: false },
    currentPlatform(),
  );
  const choices = projects.length > 1 || machineIds.length > 0;
  const triggerProps = {
    variant: "ghost",
    size: "xs",
    className: "min-w-0 gap-1 px-1.5 text-xs font-normal text-foreground",
    "aria-label": `${S.commandPalette.placeLabel}: ${label}`,
    "aria-haspopup": "menu",
    "aria-keyshortcuts": "Alt+ArrowDown",
    "data-tooltip": S.commandPalette.placeShortcut(chord),
    "data-tooltip-extra": "",
  } as const;
  const face = (
    <>
      <LineIcon icon={FolderIcon} box={14} />
      <span className="truncate">{label}</span>
      <LineIcon icon={ChevronDownIcon} box={12} />
    </>
  );
  const picker: PalettePlacePicker = {
    render: ({ open, onOpenChange }) =>
      // With one Project and no machine there is nothing to choose: the place is a label.
      !choices ? (
        <span className="flex min-w-0 items-center gap-1 px-1.5 text-foreground">
          <LineIcon icon={FolderIcon} box={14} />
          <span className="truncate">{label}</span>
        </span>
      ) : (
        <PlaceMenu open={open} onOpenChange={onOpenChange} triggerProps={triggerProps} face={face}>
          {(anchor) => (
            <DropdownMenuContent anchor={anchor} align="end" className="min-w-52">
              {projects.length > 1 && (
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{S.commandPalette.placeProjects}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={place.projectId ?? EVERY}
                    onValueChange={(id: string) =>
                      setPlace({ ...place, projectId: id === EVERY ? null : id })
                    }
                  >
                    <DropdownMenuRadioItem closeOnClick value={EVERY}>
                      {S.commandPalette.allProjects}
                    </DropdownMenuRadioItem>
                    {projects.map((p) => (
                      <DropdownMenuRadioItem closeOnClick key={p.projectId} value={p.projectId}>
                        {projectDisplayName(p)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              )}
              {projects.length > 1 && machineIds.length > 0 && <DropdownMenuSeparator />}
              {machineIds.length > 0 && (
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{S.commandPalette.placeMachines}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={place.machine === null ? HERE : place.machine}
                    onValueChange={(value: string) =>
                      setPlace({ ...place, machine: value === HERE ? null : value })
                    }
                  >
                    <DropdownMenuRadioItem closeOnClick value="all">
                      {S.commandPalette.allMachines}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem closeOnClick value={HERE}>
                      {S.commandPalette.thisComputer}
                    </DropdownMenuRadioItem>
                    {machineIds.map((id) => (
                      <DropdownMenuRadioItem closeOnClick key={id} value={id}>
                        {machineName(id)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              )}
            </DropdownMenuContent>
          )}
        </PlaceMenu>
      ),
  };
  return picker;
}

// ---------------------------------------------------------------------------------------------
// The host

/** Mounted once in the app layout. */
export function ShellPalette() {
  useHostShellPalette();
  useEffect(markSoftwareCompositing, []);
  const { user } = useAuth();
  const added = useAddedPaletteSources();
  const [place, setPlace] = useState<PalettePlace>({ projectId: null, machine: "all" });
  const sources = useMemo<PaletteSource[]>(
    () => [
      {
        id: "conversations",
        tab: "conversations",
        order: 10,
        heading: () => S.commandPalette.headings.conversations,
        use: (q) => useConversations(q, useShellActions()),
      },
      {
        id: "agents",
        defer: true,
        tab: "agents",
        order: 20,
        heading: () => S.commandPalette.headings.agents,
        use: (q) => useAgents(q, useShellActions()),
      },
      {
        id: "workspaces",
        tab: "workspaces",
        order: 30,
        heading: () => S.commandPalette.headings.workspaces,
        use: (q) => useWorkspaces(q, useShellActions()),
      },
      {
        id: "files",
        defer: true,
        tab: "workspaces",
        order: 35,
        heading: () => S.commandPalette.headings.files,
        use: (q) => useFiles(q, useShellActions()),
      },
      listSource(
        "commands",
        "commands",
        60,
        () => S.commandPalette.headings.commands,
        () => useShellCommands(useShellActions()),
      ),
      // The pages are a handful of rows from memory: they paint with the commands, so the
      // Commands tab is whole in its first frame.
      listSource(
        "pages",
        "commands",
        65,
        () => S.commandPalette.headings.navigation,
        () => usePages(useShellActions()),
      ),
      ...added,
    ],
    [added],
  );
  const picker = usePlacePicker(place, setPlace);
  return (
    <PaletteDialog
      sources={sources}
      place={place}
      placePicker={picker}
      userId={user?.userId ?? null}
    />
  );
}
