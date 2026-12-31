import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  MotionItem,
  MotionList,
  PageHeaderActions,
  SearchInput,
  Spinner,
  cn,
  toast,
  usePresence,
} from "@prismshadow/penguin-kit";
import {
  PageIdentity,
  S,
  closeSessionResources,
  getSession,
  hasAppCenterDirectory,
  isPassingFailure,
  latestConversation,
  listSessionResourceCounts,
  listSessions,
  machineForSession,
  mixAgents,
  sessionWorkbenchPage,
  useAuth,
  useMachineAgents,
  usePageWorkspace,
  useProject,
  apiErrorText,
  useSessionsIfAny,
  withoutOrgSessions,
} from "@prismshadow/penguin-web/internal";
import type { SessionWorkbenchKind } from "@prismshadow/penguin-web/internal";

import { QUIET_MS } from "../quiet-time";
import { ENTER, NothingOpen, ToolPage } from "./tool-page";

const PAGE_SIZE = 32;
const RESOURCE_REFRESH_MS = 5_000;
type Row = { session: SessionInfo; machineId: string | null; host: string; count: number | null };
/** How a list of conversations was left: its page is built anew, and takes this up. */
interface Left {
  query: string;
  pages: number;
  rows: Row[];
  more: boolean;
  errors: string[];
  loading: boolean;
  scrollTop: number;
}
/** By person, tool and Project, for as long as the window lives; the least recently used goes. */
const left = new Map<string, Left>();
const MAX_LEFT = 8;
const idOf = (row: Row) => JSON.stringify([row.machineId, row.session.sessionId]);

/** The conversations a tool can open beside, with what each has open of it. */
export function SessionPicker({
  kind,
  title,
  project,
}: {
  kind: SessionWorkbenchKind;
  title: string;
  /** The current Project; null until it is known, and the list is loading. */
  project: string | null;
}) {
  const { agents } = useProject();
  const { lists } = useMachineAgents(project);
  // Terminals and Browser are kept off screen with what they show (page-area.tsx).
  const leftKey = JSON.stringify([useAuth().user?.userId ?? null, kind, project]);
  const [was] = useState(() => (hasAppCenterDirectory(kind) ? null : (left.get(leftKey) ?? null)));
  const self = useContext(PageIdentity);
  const workspace = usePageWorkspace();
  const sources = useMemo(() => mixAgents(agents, lists, { liveOnly: true }), [agents, lists]);
  const [query, setQuery] = useState(was?.query ?? "");
  const needle = query.trim();
  const [pages, setPages] = useState(was?.pages ?? 1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(was?.loading ?? true);
  const [rows, setRows] = useState<Row[]>(was?.rows ?? []);
  const [more, setMore] = useState(was?.more ?? false);
  const [errors, setErrors] = useState<string[]>(was?.errors ?? []);
  const [result, setResult] = useState<string[]>([]);
  const [closed, setClosed] = useState<number | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const directory = useRef<HTMLElement>(null);
  const refreshResources = useRef<() => void>(() => {});
  /** What stood here is being asked for again, and the answer takes its time. */
  const [rereading, setRereading] = useState(false);
  /** Nobody asked for the last read, and part of it failed on its way: the rows may be old. */
  const [stale, setStale] = useState(false);
  const shown = useRef({ rows, errors });
  shown.current = { rows, errors };
  /**
   * What was asked for the rows on screen: the same again, on Back or Forward, leaves them there.
   * Null for rows that were there before this page.
   */
  const answered = useRef<unknown[] | null>(was === null || was.loading ? [] : null);
  useLayoutEffect(() => {
    if (was !== null && directory.current) directory.current.scrollTop = was.scrollTop;
  }, [was]);
  const scrollTop = useRef(was?.scrollTop ?? 0);
  useEffect(() => {
    if (hasAppCenterDirectory(kind)) return;
    left.delete(leftKey);
    const top = scrollTop.current;
    left.set(leftKey, { query, pages, rows, more, errors, loading, scrollTop: top });
    for (const oldest of left.keys()) {
      if (left.size <= MAX_LEFT) break;
      left.delete(oldest);
    }
  }, [kind, leftKey, query, pages, rows, more, errors, loading]);
  const resource = kind === "terminal" || kind === "builtin-browser" ? kind : null;
  // The conversation the sidebar would call the last one, on a machine that answers now.
  const conversations = useSessionsIfAny();
  const last = useMemo(() => {
    const reachable = new Set<string | null>([null]);
    for (const { live, machine } of lists) if (live) reachable.add(machine.machineId);
    return latestConversation(
      withoutOrgSessions(conversations?.sessions ?? []).filter((session) =>
        reachable.has(machineForSession(session.sessionId)),
      ),
    );
  }, [conversations?.sessions, lists]);
  useEffect(() => {
    if (project === null) return;
    const from = project;
    let current = true;
    let reading = false;
    let requested = false;
    let timer: ReturnType<typeof setTimeout>;
    let hasLaterSessions = false;
    const asked = [sources, resource, project, needle, pages, refresh];
    const before = (answered.current ??= asked);
    const again = asked.every((part, i) => part === before[i]);
    const quiet = again ? setTimeout(() => setRereading(true), QUIET_MS) : undefined;
    // Rows of an earlier answer stand where a read fails on its way (`missed`: which ones it leaves
    // open). It is an error when the person asked for the read or the page says so already,
    // otherwise a word under the list.
    let stands = asked.slice(0, 4).every((part, i) => part === before[i]);
    let unasked = again;
    const said = new Set(shown.current.errors);
    type Problem = { line: string; missed: ((row: Row) => boolean) | null };
    const problem = (error: unknown, line: string, of: (row: Row) => boolean): Problem => ({
      line,
      missed: isPassingFailure(error) ? of : null,
    });
    const listProblems: Problem[] = [];
    const hosts = new Map<string | null, string>([[null, S.dock.here]]);
    for (const source of sources)
      if (source.on) hosts.set(source.on.machine.machineId, source.on.machine.label);
    const directories = [...hosts].map(([machineId, host]) => ({
      machineId,
      host,
      agents: sources.filter((source) => (source.on?.machine.machineId ?? null) === machineId),
      listed: new Map<string, SessionInfo>(),
      active: new Map<string, SessionInfo>(),
    }));
    const visible = () =>
      document.visibilityState !== "hidden" && !directory.current?.closest("[inert]");
    // Page through the Session directory once per search, page or machine change.
    // Polling a resource count never scans this history again.
    async function listHistory() {
      await Promise.all(
        directories.flatMap(({ machineId, host, agents, listed }) =>
          agents.map(async ({ agent }) => {
            try {
              let before: { lastActiveAt: string; sessionId: string } | undefined;
              for (let index = 0; current && index < pages; index++) {
                const { sessions } = await listSessions(
                  from,
                  agent.agentId,
                  {
                    order: "activity",
                    limit: PAGE_SIZE + 1,
                    ...(needle ? { search: needle } : {}),
                    ...(before ? { before } : {}),
                  },
                  machineId,
                );
                const page = sessions.slice(0, PAGE_SIZE);
                for (const session of page)
                  if (session.projectId === project && session.agentId === agent.agentId)
                    listed.set(session.sessionId, session);
                const last = page.at(-1);
                if (!last || sessions.length <= PAGE_SIZE) break;
                before = { lastActiveAt: last.lastActiveAt, sessionId: last.sessionId };
                if (index === pages - 1) hasLaterSessions = true;
              }
            } catch (error) {
              listProblems.push(
                problem(
                  error,
                  host + " (" + agent.agentId + "): " + apiErrorText(error),
                  (row) => row.machineId === machineId && row.session.agentId === agent.agentId,
                ),
              );
            }
          }),
        ),
      );
    }
    async function readCounts() {
      if (!current) return;
      if (reading) {
        requested = true;
        return;
      }
      clearTimeout(timer);
      reading = true;
      const output: Row[] = [];
      const problems = [...listProblems];
      let hasMore = hasLaterSessions;
      await Promise.all(
        directories.map(async ({ machineId, host, agents, listed, active }) => {
          let counts: Record<string, number> | null = null;
          if (resource)
            try {
              counts = await listSessionResourceCounts(resource, from, machineId);
            } catch (error) {
              active.clear();
              const line = host + ": " + apiErrorText(error);
              problems.push(problem(error, line, (row) => row.machineId === machineId));
            }
          if (!current) return;
          // Off-page owners (including historical subagents) come from the complete
          // authorized resource index. Only newly active IDs need a metadata lookup.
          if (counts !== null) {
            const leaders = Object.entries(counts)
              .filter(([, count]) => count > 0)
              .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
            // Search all resource owners, including those beyond the current page.
            const limit = needle ? leaders.length : pages * PAGE_SIZE;
            if (leaders.length > limit) hasMore = true;
            const relevant = new Set(leaders.slice(0, limit).map(([id]) => id));
            for (const id of active.keys()) if (!relevant.has(id)) active.delete(id);
            const missing = [...relevant].filter((id) => !listed.has(id) && !active.has(id));
            for (let start = 0; current && start < missing.length; start += 6) {
              await Promise.all(
                missing.slice(start, start + 6).map(async (id) => {
                  try {
                    const { session } = await getSession(id, machineId);
                    if (
                      session.sessionId === id &&
                      session.projectId === project &&
                      agents.some(({ agent }) => agent.agentId === session.agentId)
                    )
                      active.set(id, session);
                  } catch (error) {
                    const line = host + ": " + apiErrorText(error);
                    problems.push(
                      problem(
                        error,
                        line,
                        (row) => row.machineId === machineId && row.session.sessionId === id,
                      ),
                    );
                  }
                }),
              );
            }
          }
          for (const [id, session] of new Map([...listed, ...active])) {
            const count = counts === null ? null : (counts[id] ?? 0);
            if (resource && !count) continue;
            if (
              !listed.has(id) &&
              needle &&
              ![session.title, session.sessionId, session.workspace, session.agentId, host].some(
                (value) => value?.toLowerCase().includes(needle.toLowerCase()),
              )
            )
              continue;
            output.push({
              session,
              host,
              machineId,
              count,
            });
          }
        }),
      );
      reading = false;
      if (!current) return;
      const missed = stands ? problems.flatMap((p) => p.missed ?? []) : [];
      const read = new Set(output.map(idOf));
      for (const row of shown.current.rows)
        if (!read.has(idOf(row)) && missed.some((of) => of(row))) output.push(row);
      const quietly = (p: Problem) => stands && unasked && p.missed !== null && !said.has(p.line);
      const errors = problems.filter((p) => !quietly(p)).map((p) => p.line);
      for (const line of errors) said.add(line);
      setRows(
        output.sort(
          (a, b) =>
            (b.count ?? 0) - (a.count ?? 0) ||
            b.session.lastActiveAt.localeCompare(a.session.lastActiveAt) ||
            idOf(a).localeCompare(idOf(b)),
        ),
      );
      setErrors(errors);
      setStale(problems.some(quietly));
      setMore((was) => hasMore || (missed.length > 0 && was));
      stands = unasked = true;
      setLoading(false);
      clearTimeout(quiet);
      setRereading(false);
      answered.current = asked;
      if (requested) {
        requested = false;
        void readCounts();
      } else if (resource) {
        timer = setTimeout(poll, RESOURCE_REFRESH_MS);
      }
    }
    function poll() {
      if (visible()) void readCounts();
      else if (current) timer = setTimeout(poll, RESOURCE_REFRESH_MS);
    }
    function onFocus() {
      if (visible()) refreshResources.current();
    }
    timer = setTimeout(
      async () => {
        if (!again) setLoading(true);
        if (!resource) await listHistory();
        if (!current) return;
        refreshResources.current = () => {
          void readCounts();
        };
        if (resource) {
          document.addEventListener("visibilitychange", onFocus);
          window.addEventListener("focus", onFocus);
        }
        await readCounts();
      },
      // A pause in the typing; what is only read again, nobody is typing.
      needle && !again ? 150 : 0,
    );
    return () => {
      current = false;
      refreshResources.current = () => {};
      clearTimeout(timer);
      clearTimeout(quiet);
      setRereading(false);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [sources, resource, project, needle, pages, refresh]);
  // With nothing open, the page names the conversation a new one starts beside: it waits for the
  // sidebar's list, so it never offers a new chat first and the last conversation a moment later.
  const nothing = !loading && !rows.length && !errors.length;
  const empty = nothing && !(resource !== null && !needle && conversations?.loading);
  const countLabel = kind === "terminal" ? S.dock.openTerminals : S.dock.openBrowserPages;
  const searchLabel = {
    terminal: S.dock.searchActiveSessions,
    "builtin-browser": S.dock.searchBrowserSessions,
    all: S.dock.searchSessions,
  }[resource ?? "all"];
  const chosen = rows.filter((row) => selected.includes(idOf(row)) && (row.count ?? 0) > 0);
  const closeWanted = resource !== null && chosen.length > 0;
  const closeRef = useRef<HTMLDivElement>(null);
  const closeShown = usePresence(closeRef, closeWanted);
  const [shownCount, setShownCount] = useState(chosen.length);
  if (closeWanted && shownCount !== chosen.length) setShownCount(chosen.length);
  function open(row: Pick<Row, "session" | "machineId">) {
    if (project === null) return;
    workspace?.openBesideSession(
      row.session.sessionId,
      sessionWorkbenchPage(
        kind,
        { projectId: project, machineId: row.machineId, sessionId: row.session.sessionId },
        title,
      ),
      { projectId: project, machineId: row.machineId, session: row.session },
      { from: self?.id },
    );
  }
  /** A row may be older than what it names: one whose terminals or pages are gone says so. */
  function openRow(row: Row) {
    // Asked first: the panel that opens starts a new one where there is none.
    if (resource !== null && project !== null)
      void listSessionResourceCounts(resource, project, row.machineId).then(
        (counts) => {
          if (!counts[row.session.sessionId])
            toast.info(
              S.dock.nothingOpen[resource].gone(row.session.title || row.session.sessionId),
            );
        },
        () => {},
      );
    open(row);
  }
  async function close() {
    if (!resource || !confirm || busy || project === null) return;
    setBusy(true);
    const failures: string[] = [];
    let closedCount = 0;
    const unresolved: string[] = [];
    const groups = Map.groupBy(confirm, (r) => r.machineId);
    await Promise.all(
      [...groups].map(async ([machine, batch]) => {
        try {
          const { results } = await closeSessionResources(
            resource,
            project,
            machine,
            batch.map((r) => r.session.sessionId),
          );
          for (const row of batch) {
            const outcome = results.find((r) => r.sessionId === row.session.sessionId);
            closedCount += outcome?.closed ?? 0;
            if (!outcome || outcome.error) {
              unresolved.push(idOf(row));
              failures.push(
                row.host +
                  " (" +
                  row.session.sessionId +
                  "): " +
                  (outcome?.error ?? S.dock.toolUnavailable),
              );
            }
          }
        } catch (e) {
          for (const row of batch) unresolved.push(idOf(row));
          failures.push(batch[0]!.host + ": " + apiErrorText(e));
        }
      }),
    );
    setClosed(closedCount);
    setResult(failures);
    setSelected(unresolved);
    setConfirm(null);
    setBusy(false);
    refreshResources.current();
  }
  return (
    <ToolPage
      ref={directory}
      onScroll={({ target, currentTarget }) => {
        if (target !== currentTarget) return;
        scrollTop.current = currentTarget.scrollTop;
        const kept = left.get(leftKey);
        if (kept) kept.scrollTop = scrollTop.current;
      }}
      title={title}
      actions={
        // Comes with the first row picked and fades out after the last, still naming the count it had.
        closeShown && (
          <PageHeaderActions ref={closeRef} inert={!closeWanted || undefined}>
            <Button size="sm" variant="destructive" onClick={() => setConfirm(chosen)}>
              {S.dock.closeSelected} ({shownCount})
            </Button>
          </PageHeaderActions>
        )
      }
    >
      <SearchInput
        value={query}
        placeholder={searchLabel}
        aria-label={searchLabel}
        onValueChange={(value) => {
          setQuery(value);
          if (value.trim() === needle) return;
          setLoading(true);
          setRows([]);
          setPages(1);
          setSelected([]);
          setResult([]);
          setClosed(null);
        }}
      />
      {lists
        .filter((l) => !l.live)
        .map((l) => (
          <Alert key={l.machine.machineId} variant="warning" role="status" className={ENTER}>
            <AlertTitle>
              {l.machine.label} ({S.dock.unavailableMachine})
            </AlertTitle>
          </Alert>
        ))}
      {closed !== null && (
        <Alert variant="success" role="status" className={ENTER}>
          <AlertTitle>{S.dock.closedResources(closed)}</AlertTitle>
        </Alert>
      )}
      {[...errors, ...result].map((msg, index) => (
        <Alert variant="destructive" key={index} className={ENTER}>
          <AlertDescription>{msg}</AlertDescription>
          {index === 0 && errors.length > 0 && (
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => setRefresh((n) => n + 1)}>
                {S.common.retry}
              </Button>
            </AlertAction>
          )}
        </Alert>
      ))}
      {/* Rows fade in as a page of them arrives and out as they go (a search, a close). */}
      <ul className="relative flex flex-col gap-1">
        <MotionList>
          {rows.map((row) => {
            const { session, count } = row;
            const name = session.title || session.sessionId;
            return (
              <MotionItem
                key={idOf(row)}
                render={<li className="flex min-w-0 items-center gap-2 ps-2" />}
              >
                {resource && (
                  <Checkbox
                    aria-label={S.dock.selectSession(name, row.host)}
                    disabled={!count || busy}
                    checked={selected.includes(idOf(row))}
                    onCheckedChange={(checked) =>
                      setSelected((previous) =>
                        checked
                          ? [...previous, idOf(row)]
                          : previous.filter((id) => id !== idOf(row)),
                      )
                    }
                  />
                )}
                <Item
                  size="sm"
                  className="min-w-0 flex-1 cursor-pointer"
                  render={<button type="button" onClick={() => openRow(row)} />}
                >
                  <ItemContent className="min-w-0">
                    <ItemTitle className="wrap-anywhere">{name}</ItemTitle>
                    <ItemDescription className="flex flex-wrap gap-x-2 wrap-anywhere">
                      {[
                        row.host,
                        session.agentId,
                        session.archived ? S.dock.archivedSession : null,
                        session.source === "subagent" ? S.dock.childSession : null,
                        session.source === "subagent" && session.title ? session.sessionId : null,
                      ]
                        .filter((label): label is string => Boolean(label))
                        .map((label, index) => (
                          <span key={index}>{label}</span>
                        ))}
                    </ItemDescription>
                    {kind === "workspace" && session.workspace && (
                      <ItemDescription dir="auto" className="font-mono wrap-anywhere">
                        {session.workspace}
                      </ItemDescription>
                    )}
                  </ItemContent>
                  {resource && (
                    <ItemActions>
                      <Badge variant={count ? "info" : "secondary"}>
                        {count === null ? S.dock.unavailableMachine : countLabel(count)}
                      </Badge>
                    </ItemActions>
                  )}
                </Item>
              </MotionItem>
            );
          })}
        </MotionList>
      </ul>
      {empty &&
        (resource !== null && !needle ? (
          <NothingOpen
            kind={resource}
            last={last}
            onOpen={(session) => open({ session, machineId: machineForSession(session.sessionId) })}
          />
        ) : (
          <Empty variant="outline" className={ENTER}>
            <EmptyHeader>
              <EmptyTitle>{S.dock.emptySessions}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ))}
      {more && (
        <Button
          variant="outline"
          className="self-start"
          disabled={loading}
          onClick={() => setPages((n) => n + 1)}
        >
          {S.dock.moreSessions}
        </Button>
      )}
      {/* Last, so that nothing on the page moves when it comes or goes. */}
      {(loading || rereading || (nothing && !empty)) && (
        <p
          role="status"
          className={cn("flex items-center gap-2 text-sm text-muted-foreground", ENTER)}
        >
          <Spinner aria-hidden />
          {S.common.loading}
        </p>
      )}
      {stale && !loading && !rereading && (
        <p
          role="status"
          className={cn("flex items-center gap-2 text-sm text-muted-foreground", ENTER)}
        >
          {S.common.refreshFailed}
          <Button variant="outline" size="sm" onClick={() => setRefresh((n) => n + 1)}>
            {S.common.retry}
          </Button>
        </p>
      )}
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.dock.closeSelected}</AlertDialogTitle>
            <AlertDialogDescription>
              {kind === "terminal" ? S.dock.terminalImpact : S.dock.browserImpact}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="text-sm">
            {confirm?.map((r) => (
              <li key={idOf(r)}>
                {r.session.title || r.session.sessionId} ({r.host}) {countLabel(r.count ?? 0)}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void close()}>
              {busy && <Spinner aria-hidden />}
              {S.common.close}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ToolPage>
  );
}
