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
import { useMatch, useNavigate } from "react-router";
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
  CalendarIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderIcon,
  MessageSquareIcon,
} from "kubai-icons-react/line";
import type { KubaiIconComponent } from "kubai-icons-react";
import { DRAFT_SESSION_ID, prepareNewChatDraft } from "@prismshadow/penguin-library-session/web";
import { ApiError } from "../../api/client";
import * as api from "../../api/endpoints";
import { PaletteDialog, type PalettePlacePicker } from "../../components/palette/palette-dialog";
import { LineIcon } from "../../components/ui/group-list";
import { agentSettingsPath } from "../../lib/agent-location";
import { isConversationAgent } from "../../lib/builtin-agents";
import { COMMAND_ICONS } from "../../lib/shortcuts/command-icons";
import { SEARCH_PAGE, conversationTotal, searchWord } from "../../lib/palette/conversation-search";
import { BATCH_MAX, chunks, matchItems } from "../../lib/palette/palette-match";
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
  type PaletteSourceResult,
} from "../../lib/palette/palette-types";
import { usePaletteFetch } from "../../lib/palette/use-palette-fetch";
import {
  OTHER_LATEST,
  forgetOtherProjects,
  readLatest,
  rememberedAgents,
  rememberedLatest,
  useOtherProjects,
} from "./other-projects";
import { leaveRunningPages } from "../../lib/frame-unsaved";
import { navKeysFor } from "../../lib/nav-pages";
import { requestSettings } from "../../lib/settings-request";
import {
  compareActivityDesc,
  isSidebarRow,
  isTempWorkspace,
  workspaceGroupKey,
  workspaceGroupMachine,
  workspaceLabel,
} from "../../lib/session-grouping";
import { machineForSession } from "../../lib/session-machines";
import { hasCommandHandler, runCommand } from "../../lib/shortcuts/dispatcher";
import { formatChord } from "../../lib/shortcuts/format";
import { currentPlatform } from "../../lib/shortcuts/platform";
import { keyboardLayout } from "../../lib/shortcuts/store";
import type { CommandId } from "../../lib/shortcuts/types";
import { displayedBinding, useKeymap } from "../../lib/shortcuts/use-keymap";
import { sessionActivityLabel } from "../../lib/session-activity";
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
import { DestinationIcon, pageApp } from "../sidebar/nav-icon";

const glyph = (icon: KubaiIconComponent) => <LineIcon icon={icon} />;

/**
 * Whether a read had no answer: the server failed, or nobody was reached (status 0). A refusal (a
 * folder that is gone) is an answer.
 */
const broke = (read: PromiseSettledResult<unknown>): boolean => {
  if (read.status === "fulfilled") return false;
  const status = read.reason instanceof ApiError ? read.reason.status : 0;
  return status < 400 || status >= 500;
};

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
      void leaveRunningPages(() => {
        rememberProject(target);
        setCurrentProjectId(target);
        setTimeout(go, 0);
      }, target);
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
// Conversations

/** How many of the loaded conversations become rows: more than any tab lists. */
const LOCAL_ROWS = 60;

/** The one mark of each kind of row, drawn once: a row that keeps its mark skips drawing it. */
const CONVERSATION_MARK = glyph(MessageSquareIcon);
const FOLDER_MARK = glyph(FolderIcon);
const FILE_MARK = glyph(FileTextIcon);
const SCHEDULES_MARK = glyph(CalendarIcon);

/** A conversation as it is matched: the words its row will show. */
interface NamedSession {
  s: SessionInfo;
  title: string;
  detail: string;
}

function named(
  s: SessionInfo,
  agentName: (id: string) => string,
  projectName?: string,
): NamedSession {
  const folder = isTempWorkspace(s.workspace) ? null : workspaceLabel(s.workspace);
  const where = [projectName, agentName(s.agentId), folder].filter((x): x is string => !!x);
  return { s, title: s.title ?? S.chat.defaultSessionTitle, detail: where.join(" / ") };
}

const rowId = (sessionId: string | null): string => `session:${sessionId ?? ""}`;

const sessionItem = ({ s, title, detail }: NamedSession, actions: ShellActions): PaletteItem => ({
  id: rowId(s.sessionId),
  title,
  detail,
  icon: CONVERSATION_MARK,
  ...stateOf(s),
  run: () => actions.openSession(s),
});

/** Whether it waits for the person before it goes on. */
const waitsForPerson = (s: SessionInfo): boolean => s.pendingApprovalCount > 0;

/** What a conversation is doing, as the sidebar's row says it. */
function stateOf(s: SessionInfo): Pick<PaletteItem, "state"> {
  if (waitsForPerson(s))
    return {
      state: { label: S.chat.runWaiting, short: S.commandPalette.waitsShort, waits: true },
    };
  if (s.status === "idle") return {};
  return { state: { label: sessionActivityLabel(s.status) } };
}

/** The most of them a group lists: the last conversations stay in sight below it. */
const UNDER_WAY_ROWS = 5;

/** Those of `sessions` that wait for the person, then those that run; the latest first. */
const underWay = (sessions: readonly SessionInfo[]): SessionInfo[] =>
  sessions
    .filter((s) => isSidebarRow(s) && (waitsForPerson(s) || s.status !== "idle"))
    .sort(
      (a, b) => Number(waitsForPerson(b)) - Number(waitsForPerson(a)) || compareActivityDesc(a, b),
    );

/** Rows asked of an Agent while nothing is typed: the tab itself lists more than All does. */
const latestLimit = ({ tab }: PaletteQuery): number =>
  tab === "conversations" ? SEARCH_PAGE + 1 : OTHER_LATEST;

/** The other Projects' latest conversations: the last opening's until the server has answered. */
function useLatestElsewhere(query: PaletteQuery) {
  const { others, pending } = useOtherProjects(query.place, query.ready);
  const { projects, currentProject } = useProject();
  const currentId = currentProject?.projectId ?? null;
  const limit = latestLimit(query);
  const asks = others.map((p) => ({ ...p, agentIds: p.agents.map((a) => a.agentId) }));
  const fetched = usePaletteFetch<SessionInfo[]>(
    asks.length > 0
      ? `${asks.map((a) => `${a.projectId}:${a.agentIds.join(",")}`).join("\n")}\n${limit}`
      : null,
    async () => {
      // One that does not answer is said by the conversations' own source, which asks for the same.
      const answers = await Promise.allSettled(
        asks.map((a) => readLatest(a.projectId, a.agentIds, limit)),
      );
      return answers.flatMap((a) =>
        a.status === "fulfilled" ? a.value.flatMap((r) => (r.ok ? r.sessions : [])) : [],
      );
    },
  );
  const { machine } = query.place;
  const remembered = useMemo(
    () =>
      machine !== null && machine !== "all"
        ? []
        : projects
            .filter((p) => p.projectId !== currentId)
            .flatMap((p) => rememberedLatest(p.projectId)),
    [projects, currentId, machine],
  );
  return { sessions: fetched.data ?? remembered, others, pending: pending || fetched.pending };
}

/**
 * The conversations of every Project in the place that wait for the person, then those that run.
 * A row keeps its place while someone reads: each is ranked as it was when the panel first knew of
 * it, and one that ends stays, its word gone. This Project's are known at once; the others' are
 * the last opening's at first, and what the server adds to those joins below all that is listed.
 */
export function useUnderWay(query: PaletteQuery, actions: ShellActions): PaletteSourceResult {
  const { place } = query;
  const { sessions, loading } = useSessions();
  const { projects, currentProject, agents } = useProject();
  const currentId = currentProject?.projectId ?? null;
  const elsewhere = useLatestElsewhere(query);
  /** Each as the panel first knew of it, and those it has listed. */
  const [known] = useState(() => ({
    own: false,
    far: null as readonly SessionInfo[] | null,
    first: new Map<string, SessionInfo>(),
    listed: new Set<string>(),
  }));
  const meet = (list: readonly SessionInfo[]) => {
    for (const s of underWay(list))
      if (!known.first.has(s.sessionId)) known.first.set(s.sessionId, s);
  };
  // This Project's are settled with the first list there is; the others' with each answer.
  if (!known.own && !loading) {
    known.own = true;
    meet(sessions);
  }
  if (known.far !== elsewhere.sessions) {
    known.far = elsewhere.sessions;
    meet(elsewhere.sessions);
  }
  const count = known.first.size;
  const { others, pending } = elsewhere;
  return useMemo(() => {
    const own = new Map(agents.map((a) => [a.agentId, agentDisplayName(a)]));
    const far = new Map(others.map((p) => [p.projectId, p]));
    const now = new Map([...elsewhere.sessions, ...sessions].map((s) => [s.sessionId, s]));
    const all = underWay([...known.first.values()]).flatMap((first) => {
      const { sessionId, projectId } = first;
      // Only a few of another Project's are asked for: one that is not among them has ended.
      const ended = { ...first, status: "idle" as const, pendingApprovalCount: 0 };
      const s = now.get(sessionId) ?? (projectId === currentId ? undefined : ended);
      if (s === undefined || !isSidebarRow(s) || !inPlaceProject(place, s.projectId)) return [];
      return s.projectId !== currentId || inPlace(place, machineForSession(sessionId)) ? [s] : [];
    });
    const shown = all.filter((s, i) => i < UNDER_WAY_ROWS || known.listed.has(s.sessionId));
    for (const s of shown) known.listed.add(s.sessionId);
    const items = shown.map((s) => {
      if (s.projectId === currentId)
        return sessionItem(
          named(s, (id) => own.get(id) ?? id),
          actions,
        );
      const project = projects.find((p) => p.projectId === s.projectId);
      const agent = (id: string) => {
        const list = far.get(s.projectId)?.agents ?? rememberedAgents(s.projectId);
        const there = list.find((a) => a.agentId === id);
        return there === undefined ? id : agentDisplayName(there);
      };
      return sessionItem(named(s, agent, project && projectDisplayName(project)), actions);
    });
    // The conversations' own source counts them.
    return { items, total: 0, of: all.length, pending };
  }, [
    known,
    count,
    sessions,
    elsewhere.sessions,
    others,
    pending,
    projects,
    agents,
    currentId,
    place,
    actions,
  ]);
}

/** What the server answered about conversations: rows, how many there are, and whether that is all. */
interface FoundSessions {
  sessions: SessionInfo[];
  /** The totals of the lists asked for whole, by Project. */
  totals: ReadonlyMap<string, number>;
  /** A server's failure left some out. */
  failed: boolean;
  /** A page came back full, or did not come: there may be more. */
  more: boolean;
}

/**
 * The conversations. The loaded pages answer at once. The server joins with the rest: every
 * Agent's finds once something is typed, and on the source's own tab the latest ones past the
 * loaded pages; the other Projects in the place answer with their recent or matching ones.
 */
export function useConversations(
  query: PaletteQuery,
  actions: ShellActions,
  /** The conversation on screen: the highlight starts on the one before it. */
  openId: string | null = null,
): PaletteSourceResult {
  const { sessions, loading, machineIds, workspaceCountsByAgent, activityWatermarkFor } =
    useSessions();
  const { currentProject, agents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const { place, text, ready } = query;
  const here = inPlaceProject(place, projectId);
  const { others, pending: othersPending } = useOtherProjects(place, ready);
  const names = useMemo(() => {
    const map = new Map(agents.map((a) => [a.agentId, agentDisplayName(a)]));
    for (const p of others)
      for (const a of p.agents) map.set(`${p.projectId}/${a.agentId}`, agentDisplayName(a));
    return map;
  }, [agents, others]);
  const agentName = useCallback((id: string) => names.get(id) ?? id.split("/").pop()!, [names]);
  const conversationAgents = useMemo(
    () => agents.filter(isConversationAgent).map((a) => a.agentId),
    [agents],
  );
  const rows = useMemo(
    () =>
      here
        ? sessions
            .filter((s) => isSidebarRow(s) && inPlace(place, machineForSession(s.sessionId)))
            .sort(compareActivityDesc)
            .map((s) => named(s, agentName))
        : [],
    [sessions, place, here, agentName],
  );
  // The latest conversations of the loaded pages, as far as none can be missing between them.
  const latest = useMemo(() => {
    const mark = activityWatermarkFor(conversationAgents);
    return rows.filter(({ s }) => mark === null || compareActivityDesc(s, mark) <= 0);
  }, [rows, activityWatermarkFor, conversationAgents]);
  /** Every conversation of this Project in the place, and whether each of the machines' is loaded. */
  const { total, machinesWhole } = useMemo(() => {
    const on = (m: string) => rows.filter(({ s }) => machineForSession(s.sessionId) === m).length;
    const asked = machineIds.filter((m) => inPlace(place, m));
    return {
      total: here ? conversationTotal(workspaceCountsByAgent, place.machine) : 0,
      machinesWhole:
        !here || asked.every((m) => on(m) >= conversationTotal(workspaceCountsByAgent, m)),
    };
  }, [rows, workspaceCountsByAgent, place, here, machineIds]);

  const recent = text === "";
  const ownTab = query.tab === "conversations";
  /** Rows asked for an Agent: with one over what is listed, a full page says there are more. */
  const limit = recent ? latestLimit(query) : SEARCH_PAGE + 1;
  const asks: Array<{ projectId: string; name?: string; agentIds: string[] }> = !ready
    ? []
    : [
        ...(here &&
        projectId !== null &&
        inPlace(place, null) &&
        (!recent || (ownTab && latest.length < Math.min(SEARCH_PAGE, total)))
          ? [{ projectId, agentIds: conversationAgents }]
          : []),
        // One typed letter asks this Project alone: every other Project waits for a second one.
        ...(text.length === 1
          ? []
          : others.map((p) => ({
              projectId: p.projectId,
              name: p.name,
              agentIds: p.agents.map((a) => a.agentId),
            }))),
      ];
  // One request a Project: every Agent's page in one batch, searched by a word when there is text.
  const fetched = usePaletteFetch<FoundSessions>(
    asks.length > 0
      ? `${asks.map((a) => `${a.projectId}:${a.agentIds.join(",")}`).join("\n")}\n${limit}\n${text}`
      : null,
    async (signal) => {
      const totals = new Map<string, number>();
      let more = false;
      const answers = await Promise.allSettled(
        asks.flatMap((ask) => {
          // One request a Project, or one per BATCH_MAX Agents for a Project with more: the
          // server refuses a longer batch whole.
          const reads =
            recent && ask.name !== undefined
              ? [readLatest(ask.projectId, ask.agentIds, limit)]
              : chunks(ask.agentIds, BATCH_MAX).map((agentIds) =>
                  api
                    .batchSessions(
                      ask.projectId,
                      agentIds.map((agentId) => {
                        const own = agentName(
                          ask.name === undefined ? agentId : `${ask.projectId}/${agentId}`,
                        );
                        const word = searchWord(text, `${ask.name ?? ""} ${own}`);
                        return {
                          agentId,
                          limit,
                          order: "activity" as const,
                          category: "active" as const,
                          ...(recent ? { withCounts: true } : {}),
                          ...(word !== undefined ? { search: word } : {}),
                        };
                      }),
                      null,
                      signal,
                    )
                    .then((res) => res.results),
                );
          return reads.map(async (read) => {
            const results = await read;
            for (const r of results) {
              if (!r.ok) {
                // An Agent another machine holds: its conversations are the loaded pages'.
                if (r.reason === "error") more = true;
                continue;
              }
              if (recent)
                totals.set(
                  ask.projectId,
                  (totals.get(ask.projectId) ?? 0) + (r.counts?.active ?? r.sessions.length),
                );
              else if (r.sessions.length >= limit) more = true;
            }
            return results.flatMap((r) => (r.ok ? r.sessions : []));
          });
        }),
      );
      return {
        sessions: answers.flatMap((a) => (a.status === "fulfilled" ? a.value : [])),
        totals,
        more: more || answers.some((a) => a.status === "rejected"),
        failed: answers.some(broke),
      };
    },
  );
  /** The Projects this answer may speak for: a row of any other (an older answer's) is dropped. */
  const askedKey = asks.map((a) => a.projectId).join("\n");
  const allAsked = text.length !== 1 || others.length === 0;
  const { retry } = fetched;
  const failed = fetched.failed || (fetched.current && fetched.data?.failed === true);
  return useMemo(() => {
    const asked = new Set(askedKey.split("\n"));
    const local = recent ? latest : matchItems(rows, text);
    const seen = new Set(local.map(({ s }) => s.sessionId));
    const projectNames = new Map(others.map((p) => [p.projectId, p.name]));
    // Server rows join after the loaded ones, so the rows on screen keep their places.
    const joined = (fetched.data?.sessions ?? [])
      .filter(
        (s) =>
          isSidebarRow(s) &&
          asked.has(s.projectId) &&
          inPlaceProject(place, s.projectId) &&
          !seen.has(s.sessionId),
      )
      .sort(compareActivityDesc)
      .map((s) => {
        const other = projectNames.get(s.projectId);
        return named(
          s,
          other === undefined ? agentName : (id) => agentName(`${s.projectId}/${id}`),
          other,
        );
      });
    const more = matchItems(joined, text);
    // Right after the app starts its own list is still on its way: an empty one says nothing yet.
    // Another Project is asked once its Agents are known, and not for one letter.
    const ownWaits = here && loading;
    const waiting = fetched.pending || ownWaits || (othersPending && text.length !== 1);
    // Only the rows the panel can list become items: a Project of hundreds builds a few dozen.
    // With nothing typed this Project's come first, and what is lit keeps its place: none of
    // another Project's before them, though its answer may be the earlier one.
    const items =
      recent && ownWaits
        ? []
        : [...local.slice(0, LOCAL_ROWS), ...more].map((n) => sessionItem(n, actions));
    const again = failed ? { retry } : {};
    if (recent) {
      // This Project's total is known without asking; another's is once any answer told it.
      const elsewhere = others.map((p) => fetched.data?.totals.get(p.projectId));
      const start = items.find((item) => item.id !== rowId(openId))?.id;
      return {
        ...again,
        items,
        ...(start !== undefined ? { start } : {}),
        pending: waiting,
        total: Math.max(
          items.length,
          elsewhere.reduce<number>((sum, n) => sum + (n ?? 0), total),
        ),
        more: !ready || fetched.data?.more === true || elsewhere.includes(undefined),
      };
    }
    return {
      ...again,
      items,
      pending: waiting,
      total: local.length + more.length,
      more: !fetched.current || fetched.data?.more === true || !machinesWhole || !allAsked,
    };
  }, [
    rows,
    latest,
    recent,
    ready,
    text,
    fetched.data,
    fetched.pending,
    fetched.current,
    agentName,
    actions,
    others,
    place,
    here,
    loading,
    othersPending,
    failed,
    retry,
    askedKey,
    total,
    machinesWhole,
    allAsked,
    openId,
  ]);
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
  const { currentProject, agents, agentsLoading } = useProject();
  const { sessions } = useSessions();
  const projectId = currentProject?.projectId ?? null;
  const place = query.place;
  const text = query.text;
  const ready = query.ready;
  const { others, pending: othersPending } = useOtherProjects(place, ready);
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
      pending: othersPending || (agentsLoading && inPlaceProject(place, projectId)),
    };
  }, [
    agents,
    agentsLoading,
    sessions,
    projectId,
    place,
    text,
    actions,
    others,
    othersPending,
    ready,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Workspace folders, and the files in them

interface Folder {
  path: string;
  machineId: string | null;
}

/**
 * The folders conversations worked in, most recently used first: the loaded conversations' and
 * then, by the lists' own totals, those of conversations no page has reached. The temporary one
 * is not a folder.
 */
function useFolders(place: PalettePlace): Folder[] {
  const { sessions, workspaceLatestActiveByAgent } = useSessions();
  const { currentProject } = useProject();
  const here = inPlaceProject(place, currentProject?.projectId ?? null);
  return useMemo(() => {
    // The loaded conversations are the current Project's: another Project's folders are not known.
    if (!here) return [];
    const out = new Map<string, Folder>();
    for (const s of sessions) {
      if (s.source === "subagent" || s.source === "company" || isTempWorkspace(s.workspace))
        continue;
      const machineId = machineForSession(s.sessionId);
      const key = workspaceGroupKey(s.workspace, machineId);
      if (inPlace(place, machineId) && !out.has(key))
        out.set(key, { path: s.workspace, machineId });
    }
    const unread = new Map<string, string>();
    for (const latest of workspaceLatestActiveByAgent.values())
      for (const [key, at] of Object.entries(latest))
        if (!out.has(key) && at > (unread.get(key) ?? "")) unread.set(key, at);
    for (const [key] of [...unread].sort((a, b) => (a[1] < b[1] ? 1 : -1))) {
      const machineId = workspaceGroupMachine(key);
      const path = machineId === null ? key : key.slice(machineId.length + 1);
      if (inPlace(place, machineId) && !path.startsWith("\0") && !isTempWorkspace(path))
        out.set(key, { path, machineId });
    }
    return [...out.values()];
  }, [sessions, workspaceLatestActiveByAgent, place, here]);
}

function useWorkspaces(query: PaletteQuery, actions: ShellActions) {
  const folders = useFolders(query.place);
  const { machineLabels, loading } = useSessions();
  const { currentProject } = useProject();
  // The folders are those of the loaded conversations.
  const pending = loading && inPlaceProject(query.place, currentProject?.projectId ?? null);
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
          icon: FOLDER_MARK,
          run: () => actions.chatInFolder(f.path, f.machineId),
          secondary: {
            label: S.commandPalette.showConversations,
            run: () => openPalette({ scope: "conversations", query: workspaceLabel(f.path) }),
          },
        })),
        text,
      ),
      pending,
    }),
    [folders, machineLabels, text, actions, pending],
  );
}

/** How many of the most recent folders a file search walks, and the rows it keeps from each. */
const FILE_FOLDERS = 3;
const FILES_KEPT = 20;

function useFiles(query: PaletteQuery, actions: ShellActions): PaletteSourceResult {
  const folders = useFolders(query.place);
  const { currentProject } = useProject();
  const { sessionVia } = useAuth();
  const projectId = currentProject?.projectId ?? null;
  const text = query.text;
  const searched = folders.slice(0, FILE_FOLDERS);
  // On All the count is of what was found; on the files' own tab it says there may be more.
  const unsearched = query.tab === "workspaces" && folders.length > FILE_FOLDERS;
  // A name search walks a folder on disk: it waits for two characters, so one letter walks nothing.
  const key =
    query.ready && projectId !== null && text.length >= 2 && searched.length > 0
      ? `${projectId}\n${searched.map((f) => `${f.machineId ?? ""}:${f.path}`).join("\n")}\n${text}`
      : null;
  const fetched = usePaletteFetch(key, async (signal) => {
    let whole = true;
    const answers = await Promise.allSettled(
      searched.map(async (f) => {
        const dir = { projectId: projectId!, workspace: f.path, machineId: f.machineId };
        const res = await api.searchWorkspaceDirFiles(dir, text, signal);
        const files = res.hits.filter((hit) => hit.kind === "file");
        if (res.truncated) whole = false;
        return files.map((hit) => ({ dir, path: hit.path }));
      }),
    );
    return {
      files: answers.flatMap((a) => (a.status === "fulfilled" ? a.value.slice(0, FILES_KEPT) : [])),
      total: answers.reduce((n, a) => n + (a.status === "fulfilled" ? a.value.length : 0), 0),
      whole: whole && answers.every((a) => a.status === "fulfilled"),
      failed: answers.some(broke),
    };
  });
  const { retry } = fetched;
  const failed = fetched.failed || (fetched.current && fetched.data?.failed === true);
  return useMemo(() => {
    if (key === null) return { items: [] };
    const items = (fetched.data?.files ?? []).map(({ dir, path }): PaletteItem => {
      const name = path.split("/").pop() ?? path;
      // The desktop window can show the file in its folder on this computer; a browser tab opens it.
      const reveal = sessionVia === "desktop" && dir.machineId === null;
      return {
        id: `file:${dir.machineId ?? ""}:${dir.workspace}:${path}`,
        title: name,
        detail: `${workspaceLabel(dir.workspace)}/${path}`,
        detailFinds: false,
        icon: FILE_MARK,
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
    const kept = matchItems(items, text);
    const { current, data } = fetched;
    return {
      ...(failed ? { retry } : {}),
      items: kept,
      pending: fetched.pending,
      ...(current && data !== null ? { total: Math.max(kept.length, data.total) } : {}),
      // The folders further back are not walked, nor is a large one to its end.
      more: !current || data?.whole !== true || unsearched,
    };
  }, [
    key,
    fetched.data,
    fetched.pending,
    fetched.current,
    failed,
    retry,
    sessionVia,
    text,
    actions,
    unsearched,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Commands and pages

/** The shell's own commands, ahead of the palette's standing ones. */
const TOGGLES: ReadonlyArray<{ id: CommandId; words: string[] }> = [
  { id: "sidebar.toggle", words: ["sidebar", "侧栏", "侧边栏"] },
  { id: "dock.toggleRight", words: ["dock", "panel", "右侧"] },
  { id: "dock.toggleBottom", words: ["dock", "panel", "底部", "下侧"] },
  { id: "terminal.toggle", words: ["terminal", "shell", "终端"] },
  { id: "terminal.new", words: ["terminal", "shell", "终端"] },
  { id: "appearance.reset", words: ["theme", "font", "主题", "字体", "外观"] },
];

/** Scheduled tasks have no page of their own: they are one of the Agent's. */
export const schedulesItem = (agent: AgentSummary, go: (path: string) => void): PaletteItem => ({
  id: "cmd:schedules",
  title: S.commandPalette.goTo(S.agent.tabSchedules),
  name: S.agent.tabSchedules,
  detail: agentDisplayName(agent),
  keywords: ["schedule", "scheduled tasks", "cron", "timer", "定时任务", "计划任务"],
  icon: SCHEDULES_MARK,
  run: () => go(agentSettingsPath(agent.agentId, null, "schedules")),
});

function useShellCommands(actions: ShellActions): PaletteItem[] {
  const keymap = useKeymap();
  const standing = usePaletteCommands();
  const { currentAgent } = useProject();
  return useMemo(() => {
    // A toggle is offered while a surface answers it (a page without a dock has no dock toggle).
    const offered = TOGGLES.filter((t) => hasCommandHandler(t.id));
    return [
      {
        id: "cmd:new-chat",
        title: S.commandPalette.newChat,
        keywords: ["new chat", "conversation", "新对话"],
        icon: glyph(COMMAND_ICONS["chat.new"]),
        shortcut: displayedBinding("chat.new"),
        run: () => {
          if (!runCommand("chat.new")) actions.go(`/chat/${DRAFT_SESSION_ID}`);
        },
      },
      {
        id: "cmd:settings",
        title: S.commandPalette.openSettings,
        keywords: ["settings", "preferences", "设置", "偏好"],
        icon: glyph(COMMAND_ICONS["settings.open"]),
        shortcut: displayedBinding("settings.open"),
        run: () => requestSettings(),
      },
      ...(currentAgent === null ? [] : [schedulesItem(currentAgent, actions.go)]),
      ...offered.map((t): PaletteItem => ({
        id: `cmd:${t.id}`,
        title: S.shortcuts.commands[t.id],
        keywords: t.words,
        icon: glyph(COMMAND_ICONS[t.id]),
        shortcut: displayedBinding(t.id),
        run: () => void runCommand(t.id),
      })),
      ...standing,
    ];
  }, [keymap, standing, currentAgent, actions]);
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
            name,
            keywords: [page.title ?? key, page.titleZh ?? "", key],
            icon: <DestinationIcon name={page.icon ?? key} app={pageApp(key)} />,
            place: page.path,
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

/** The place chosen, as far as it still stands: a Project deleted since, or a machine gone, is any. */
function useStandingPlace({ projectId, machine }: PalettePlace): PalettePlace {
  const { projects } = useProject();
  const { machineIds } = useSessions();
  const project = projects.some((p) => p.projectId === projectId) ? projectId : null;
  const on = machine === null || machineIds.includes(machine) ? machine : "all";
  const alone = projects.length < 2 && machineIds.length === 0;
  return useMemo(
    () => ({ projectId: alone ? null : project, machine: alone ? "all" : on }),
    [project, on, alone],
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
function usePlacePicker(
  place: PalettePlace,
  setPlace: (place: PalettePlace) => void,
): PalettePlacePicker | undefined {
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
    touch: true,
    className: "min-w-11 shrink-999 font-normal text-foreground",
    "aria-label": `${S.commandPalette.placeLabel}: ${label}`,
    "aria-haspopup": "menu",
    "aria-keyshortcuts": "Alt+ArrowDown",
    "data-tooltip": S.commandPalette.placeShortcut(chord),
    "data-tooltip-extra": "",
  } as const;
  const face = (
    <>
      <LineIcon icon={FolderIcon} box={14} />
      {/* One line of a wrapping box, whose first item never wraps: a name with no room for a few
          letters goes to the next line, out of sight. */}
      <span className="flex h-4 min-w-0 flex-wrap overflow-hidden leading-4">
        <span className="h-4 w-0" />
        <span className="max-w-full min-w-6 flex-1 basis-auto truncate">{label}</span>
      </span>
      <LineIcon icon={ChevronDownIcon} box={12} />
    </>
  );
  // With one Project and no machine there is one place, and no word about it.
  if (!choices) return undefined;
  return {
    render: ({ open, onOpenChange }) => (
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
}

// ---------------------------------------------------------------------------------------------
// The host

/** Mounted once in the app layout. */
export function ShellPalette() {
  useHostShellPalette();
  const { user } = useAuth();
  const added = useAddedPaletteSources();
  const [chosen, setPlace] = useState<PalettePlace>({ projectId: null, machine: "all" });
  const place = useStandingPlace(chosen);
  const sources = useMemo<PaletteSource[]>(
    () => [
      {
        id: "under-way",
        tab: "conversations",
        order: 5,
        recentOnly: true,
        heading: () => S.commandPalette.headings.underWay,
        // This Project's are there from the start: a later one is another's.
        laterHeading: () => S.commandPalette.headings.underWayElsewhere,
        use: (q) => useUnderWay(q, useShellActions()),
      },
      {
        id: "conversations",
        tab: "conversations",
        order: 10,
        starts: true,
        heading: () => S.commandPalette.headings.conversations,
        use: (q) =>
          useConversations(
            q,
            useShellActions(),
            useMatch("/chat/:sessionId")?.params.sessionId ?? null,
          ),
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
  const userId = user?.userId;
  useEffect(() => forgetOtherProjects, [userId]);
  return (
    <PaletteDialog
      sources={sources}
      place={place}
      placePicker={picker}
      userId={user?.userId ?? null}
    />
  );
}
