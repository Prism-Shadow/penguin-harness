/** The palette's conversations: those under way in every Project, and all of them. */
import { useCallback, useMemo, useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { MessageSquareIcon } from "kubai-icons-react/line";
import * as api from "../../api/endpoints";
import { LineIcon } from "../../components/ui/group-list";
import { isConversationAgent } from "../../lib/builtin-agents";
import { SEARCH_PAGE, conversationTotal, searchWord } from "../../lib/palette/conversation-search";
import { BATCH_MAX, chunks, matchItems } from "../../lib/palette/palette-match";
import {
  inPlace,
  inPlaceProject,
  type PaletteItem,
  type PaletteQuery,
  type PaletteSourceResult,
} from "../../lib/palette/palette-types";
import { unanswered, usePaletteFetch } from "../../lib/palette/use-palette-fetch";
import { sessionActivityLabel } from "../../lib/session-activity";
import {
  compareActivityDesc,
  isSidebarRow,
  isTempWorkspace,
  workspaceLabel,
} from "../../lib/session-grouping";
import { machineForSession } from "../../lib/session-machines";
import { S } from "../../lib/strings";
import { agentDisplayName, projectDisplayName, useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";
import {
  OTHER_LATEST,
  readLatest,
  rememberedAgents,
  rememberedLatest,
  useOtherProjects,
} from "./other-projects";
import type { ShellActions } from "./shell-actions";

/** How many of the loaded conversations become rows: more than any tab lists. */
const LOCAL_ROWS = 60;

/** Drawn once: a row that keeps its mark skips drawing it. */
const CONVERSATION_MARK = <LineIcon icon={MessageSquareIcon} />;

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
        failed: answers.some(unanswered),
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
