/**
 * Settings › Personal › Archived chats: the conversations that are not in the sidebar — the ones
 * the user archived, and the ones a program opened (the Agent API, a scheduled task, `penguin
 * run`) that the user has not kept. An archived conversation shows only its title and its time;
 * unarchiving returns it to the sidebar, deleting removes it for good.
 *
 * - A search box and two filters (source, Project) on top, and under them, while rows are
 *   chosen, the batch bar: both stay put while the list scrolls in its own box below, so a batch
 *   chosen far down the list is still in reach. The list holds the groups, one per Workspace of
 *   a Project, newest first, each with its count and Select all, which chooses every Session of
 *   the group, loaded or not (Deselect all once all of it is chosen). A group's head stays at the
 *   top of the list while its rows scroll under it, and the list fades out at the page's bottom
 *   edge. A group shows ten rows a page, with a pager under them once it has more than one page;
 *   while the next page loads, the page shown stays and the pager waits.
 * - A row: a box to choose it, the title and the time, the source as a word in a pill (on every
 *   row, a person's conversation included), what goes on in it (the sidebar's mark: archiving
 *   stops nothing, and an approval may wait), then a delete icon and
 *   Unarchive; at phone width the two actions are one menu at the row's end, so a row stays one
 *   line. Whatever is chosen, the one bar acts on it.
 * - An admin also sees the archived chats of the machines their Projects use: a machine's group
 *   names the machine after its Workspace (`[SSH: alias]`, as the sidebar's groups do), and a
 *   machine that could not be read is named in one muted line above the list.
 * - While one of this Project's archived chats waits for an approval, a row above the list opens
 *   it: a group may hold hundreds, and the sidebar's count on this page's button leads here.
 * - Every delete asks first, with the count — the only red on the page; unarchive does not ask. A
 *   delete that takes more than one request counts in the same dialog and can be stopped there.
 *
 * The page's state and every request live in archived-sessions-state.ts; this renders it, on the
 * kit's parts.
 */
import { Fragment, useEffect, useRef, useState } from "react";
import type { ArchivedSessionGroup, SessionInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Checkbox,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
  SearchInput,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import { toastError, toastInfo } from "@prismshadow/penguin-ui";
import { ArchiveIcon, ArchiveRestoreIcon, FolderIcon, Trash2Icon } from "lucide-react";
import { useStore } from "zustand/react";
import {
  failureWords,
  formatDateTime,
  sessionWork,
  sessionWorkLabel,
  subscribeUserEvents,
  workspaceLabel,
  programSource,
  nameOnMachine,
  S,
  projectDisplayName,
  useProject,
  toastApiError,
  useWaitingChats,
  WaitingChats,
  WorkMark,
  MENU_KEY,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
} from "@prismshadow/penguin-web/internal";
import { pageCountOf } from "./archived-sessions-paging";
import {
  createArchiveStore,
  groupKey,
  isChosen,
  rowTime,
  selectedCount,
  shownGroups,
  shownRows,
  targetCount,
  wholeGroupChosen,
  type ArchiveFilters,
  type ArchiveStore,
  type ArchiveTarget,
  type GroupRows,
} from "./archived-sessions-state";
import { Presence } from "./lib/presence";
import { useSwapFade } from "./lib/swap-fade";
import { ChoiceSelect, ConfirmDialog } from "./settings-kit";

/** How long typing in the search box rests before the page reads again. */
const SEARCH_DEBOUNCE_MS = 250;

/** The source filter's choices, in the order the menu lists them. */
const SOURCES = ["user", "api", "schedule", "cli", "workbench"] as const;
type Source = (typeof SOURCES)[number];
/** A picker's "no filter" choice: not a source, and not a Project id (those never hold "*"). */
const ALL = "*";

/** A delete waiting for its confirm: what it removes, and how many. */
interface PendingDelete {
  target: ArchiveTarget;
  count: number;
  /** One conversation's title, when the delete names one row: the confirm then reads like the chat's own. */
  title?: string;
}

/** Rows standing in for a list on its way: the rows' own height, so nothing moves when they land. */
function WaitingRows({ rows }: { rows: number }) {
  return (
    <div aria-busy className="flex flex-col gap-1">
      {Array.from({ length: Math.max(rows, 1) }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

/** Whether a delete stops a run: a row's own, of a row shown running. */
const stopsRun = (target: ArchiveTarget): boolean =>
  target.kind === "ids" && target.evenInUse === true;

export function ArchivedSessionsSection() {
  const { projects } = useProject();
  const [store] = useState<ArchiveStore>(() =>
    createArchiveStore(
      (reason, err, how) => {
        const words = S.archivedSessions;
        const why = how?.mayGoOn ? words.deleteUnanswered(reason) : words.actionFailed(reason);
        const before =
          how?.action === "delete" && how.done > 0 ? words.cameTo(how.done, how.left) : "";
        toastApiError(err, { text: `${before}${why}` });
      },
      ({ kept, failed, gone, stopped }) => {
        const words = S.archivedSessions;
        const before = stopped !== undefined ? words.cameTo(stopped.done, stopped.left) : "";
        const said = `${before}${words.stayed(kept, failed, gone)}`.trim();
        if (failed > 0) toastError(said);
        else toastInfo(said);
      },
    ),
  );
  const state = useStore(store);
  const [q, setQ] = useState("");
  const [source, setSource] = useState<ArchiveFilters["source"]>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  // What was asked about last stays, so the dialog closes on the words it had.
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [asking, setAsking] = useState(false);
  /** The delete asked about is under way: it holds the dialog until the server has answered. */
  const [deleting, setDeleting] = useState(false);
  // Focus the search on open where a keyboard is the likely way in; on a phone a focused box
  // would put the keyboard over the list the user came to read.
  const [autoFocus] = useState(() => window.matchMedia("(pointer: fine)").matches);

  // A new query or filter starts over. The query waits for typing to rest; the pickers apply at once.
  useEffect(() => {
    const filters = { q, source, projectId };
    const timer = setTimeout(
      () => void store.getState().load(filters),
      q === store.getState().filters.q ? 0 : SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [store, q, source, projectId]);

  // The page follows the user channel: what changes elsewhere refreshes it.
  useEffect(() => subscribeUserEvents((ev) => store.getState().noteEvent(ev)), [store]);
  useEffect(() => () => store.getState().dispose(), [store]);

  const waitingChats = useWaitingChats({ archived: true });
  const groups = shownGroups(state);
  const hiddenGroups = (state.groups?.length ?? 0) - groups.length;
  const chosen = selectedCount(state);
  const choosing = chosen > 0;
  const filtered =
    state.filters.q.trim() !== "" ||
    state.filters.source !== null ||
    state.filters.projectId !== null;

  // The list fades in what replaces the waiting rows, the empty state or the groups.
  const listRef = useRef<HTMLDivElement>(null);
  useSwapFade(
    [listRef],
    state.groups === null ? "waiting" : state.groups.length === 0 ? "empty" : "groups",
  );

  const askDelete = (target: ArchiveTarget, title?: string) => {
    setPendingDelete({
      target,
      count: targetCount(state, target),
      ...(title !== undefined ? { title } : {}),
    });
    setAsking(true);
  };

  /** The delete the confirm asked about: reached only from its confirm button. */
  const deletePending = () => {
    if (pendingDelete === null) return;
    setAsking(false);
    setDeleting(true);
    void store
      .getState()
      .remove(pendingDelete.target)
      .then(() => setDeleting(false));
  };

  return (
    // The page fills the dialog's pane and scrolls its list itself, below the controls, so the
    // search, the filters and the batch bar stay in reach; the list's 4px inset keeps the focus
    // rings of its edge controls inside the box that clips it.
    <section className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-col gap-3">
        {/* One toolbar size. The search takes the room the filters leave; when the row is too
            narrow for all three, the two filters move to the next line together, and each takes a
            line of its own once they do not fit side by side. */}
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            size="sm"
            value={q}
            onValueChange={setQ}
            // Short, so that it is whole beside the filters; the field's name says what it searches.
            placeholder={S.nav.search}
            aria-label={S.archivedSessions.search}
            autoFocus={autoFocus}
            className="min-w-0 flex-[4_1_13rem]"
          />
          <div className="flex min-w-0 flex-[1_0_min(100%,calc(var(--spacing)*78))] flex-wrap items-center gap-2 max-sm:flex-[1_1_100%]">
            {/* ALL stands for "every source" / "every Project" inside the pickers; the filters hold null. */}
            <ChoiceSelect<typeof ALL | Source>
              aria-label={S.archivedSessions.sourceFilter}
              value={source ?? ALL}
              options={[
                { value: ALL, label: S.archivedSessions.allSources },
                ...SOURCES.map((s) => ({ value: s, label: S.chat.sessionSource[s] })),
              ]}
              onChange={(next) => setSource(next === ALL ? null : next)}
              size="sm"
              className="flex-1 basis-32 max-sm:min-w-fit max-sm:basis-0"
            />
            <ChoiceSelect
              aria-label={S.archivedSessions.projectFilter}
              value={projectId ?? ALL}
              options={[
                { value: ALL, label: S.archivedSessions.allProjects },
                ...projects.map((p) => ({ value: p.projectId, label: projectDisplayName(p) })),
              ]}
              onChange={(next) => setProjectId(next === ALL ? null : next)}
              size="sm"
              className="flex-1 basis-44 max-sm:min-w-fit max-sm:basis-0"
            />
          </div>
        </div>

        {/* The batch bar comes and goes as rows are chosen and cleared. */}
        <Presence show={choosing}>
          <Item variant="muted" size="sm" className="flex-wrap">
            <ItemContent>
              <ItemTitle>{S.archivedSessions.selected(chosen)}</ItemTitle>
            </ItemContent>
            <ItemActions className="flex-wrap">
              <Button
                size="sm"
                variant="outline"
                disabled={state.busy}
                onClick={() => void store.getState().unarchive({ kind: "selection" })}
              >
                {S.chat.unarchiveSession}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={state.busy}
                onClick={() => askDelete({ kind: "selection" })}
              >
                {S.common.delete}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => store.getState().clearSelection()}>
                {S.archivedSessions.clearSelection}
              </Button>
            </ItemActions>
          </Item>
        </Presence>

        <Presence show={waitingChats.length > 0}>
          <WaitingChats chats={waitingChats} />
        </Presence>

        <Presence show={state.unreachable.length > 0}>
          <Alert variant="warning">
            <AlertDescription>{S.archivedSessions.unreachable(state.unreachable)}</AlertDescription>
          </Alert>
        </Presence>
      </div>

      {/* The list runs to the pane's bottom edge and fades out there; its top edge is whichever
          group head is stuck, so no row is cut through its text at either end. */}
      <div
        ref={listRef}
        data-slot="archived-list"
        data-settings-scroller=""
        className="scroll-fade-b -mx-1 -mb-4 min-h-0 flex-1 overflow-y-auto px-1 pb-4 [--scroll-fade-size:--spacing(8)]"
      >
        {state.groups === null ? (
          <WaitingRows rows={4} />
        ) : state.groups.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ArchiveIcon />
              </EmptyMedia>
              <EmptyDescription>
                {state.error !== null
                  ? failureWords({
                      ...state.error,
                      text: S.archivedSessions.loadFailed(state.error.text),
                    })
                  : filtered
                    ? S.archivedSessions.noMatches
                    : S.archivedSessions.empty}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-6">
            {groups.map((group) => (
              <ArchiveGroup
                key={groupKey(group)}
                group={group}
                rows={state.rows.get(groupKey(group))}
                allChosen={wholeGroupChosen(state, group)}
                chosen={(id) => isChosen(state, groupKey(group), id)}
                busy={state.busy}
                onPage={(page) => void store.getState().turnPage(groupKey(group), page)}
                onToggle={(id) => store.getState().toggle(groupKey(group), id)}
                onToggleAll={() => store.getState().toggleGroup(groupKey(group))}
                onUnarchive={(target) => void store.getState().unarchive(target)}
                onDelete={askDelete}
              />
            ))}
            {hiddenGroups > 0 && (
              <Button
                size="sm"
                variant="ghost"
                className="self-center text-muted-foreground"
                onClick={() => void store.getState().showMoreGroups()}
              >
                {S.archivedSessions.moreGroups(hiddenGroups)}
              </Button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={asking || (deleting && state.busy)}
        title={
          pendingDelete?.title !== undefined
            ? S.chat.deleteSession
            : S.archivedSessions.deleteTitle(pendingDelete?.count ?? 0)
        }
        confirmLabel={S.common.delete}
        cancelLabel={S.common.cancel}
        busy={state.busy}
        progress={
          state.run === null
            ? undefined
            : {
                ...state.run,
                label: state.run.stopping
                  ? S.archivedSessions.stopping(state.run.done, state.run.total)
                  : S.archivedSessions.deleting(state.run.done, state.run.total),
                stopLabel: S.archivedSessions.stop,
                onStop: () => store.getState().stop(),
              }
        }
        onClose={() => (state.busy ? undefined : setAsking(false))}
        onConfirm={deletePending}
      >
        {pendingDelete === null
          ? ""
          : pendingDelete.title !== undefined
            ? S.chat.deleteSessionConfirm(pendingDelete.title) +
              (stopsRun(pendingDelete.target) ? S.archivedSessions.deleteStopsRun : "")
            : S.archivedSessions.deleteConfirm(pendingDelete.count)}
      </ConfirmDialog>
    </section>
  );
}

/** One group: its header (Project › Workspace, the count, Select all), its page of rows, and the pager. */
function ArchiveGroup({
  group,
  rows,
  allChosen,
  chosen,
  busy,
  onPage,
  onToggle,
  onToggleAll,
  onUnarchive,
  onDelete,
}: {
  group: ArchivedSessionGroup;
  rows: GroupRows | undefined;
  /** Every Session of the group is chosen: its button deselects them all. */
  allChosen: boolean;
  /** Whether one of the group's rows is chosen. */
  chosen: (sessionId: string) => boolean;
  busy: boolean;
  onPage: (page: number) => void;
  onToggle: (sessionId: string) => void;
  onToggleAll: () => void;
  onUnarchive: (target: ArchiveTarget) => void;
  onDelete: (target: ArchiveTarget, title?: string) => void;
}) {
  const temp = group.workspace === "temp";
  const workspace = temp ? S.chat.tempWorkspaces : workspaceLabel(group.workspace);
  /** The machine the group's Sessions live on, by its ssh alias; null on this server. */
  const machine = group.machineAlias ?? null;
  const shown = shownRows(rows);
  /** One row's own action, on the server the group is on. */
  const rowTarget = (sessionId: string) => ({
    kind: "ids" as const,
    ids: [sessionId],
    ...(group.machineId !== undefined ? { machineId: group.machineId } : {}),
  });
  /** A row's own delete, of the row as it stands here; one shown running is stopped and deleted. */
  const rowDelete = (s: SessionInfo): ArchiveTarget => {
    const until = rows === undefined ? undefined : rowTime(rows, s);
    return {
      ...rowTarget(s.sessionId),
      ...(until !== undefined ? { until } : {}),
      ...(s.status !== "idle" ? { evenInUse: true } : {}),
    };
  };
  const page = rows?.page ?? 0;
  const pageCount = pageCountOf(group.count, page);
  const turning = rows?.turning === true;
  const waiting = rows === undefined || (rows.loading && shown.length === 0);
  // The rows fade in over the waiting rows they replace, and over the page they turn from.
  const bodyRef = useRef<HTMLDivElement>(null);
  useSwapFade([bodyRef], waiting ? "waiting" : page);
  const heading = (
    // One line at every width, and the workspace is what it keeps: the Project's name (the same
    // in many heads) gives up its room first and drops, with its ›, once the head is narrow; the
    // workspace (what tells two heads apart) is cut only when it alone is wider than the head.
    // The whole name is the tooltip's.
    <h3 className="@container/archived-head flex min-w-0 flex-1 items-baseline text-sm font-medium whitespace-nowrap">
      {/* ui-allow hand-width: two names fit down to this; at the next step a phone would lose one */}
      <span className="min-w-0 truncate @max-[13rem]/archived-head:hidden">
        {group.projectName}
      </span>
      {/* ui-allow hand-width: goes with the name before it */}
      <span className="shrink-0 px-1.5 text-muted-foreground @max-[13rem]/archived-head:hidden">
        ›
      </span>
      <span className="max-w-full shrink-0 truncate">{workspace}</span>
      {machine !== null && (
        <span className="ml-1.5 min-w-0 truncate text-xs font-normal text-muted-foreground">
          {S.chat.machineTag(machine)}
        </span>
      )}
    </h3>
  );
  return (
    <section>
      {/* The head stays at the top of the list while its rows scroll, in the page's
          own colour over the list's side insets, with the rule the rows pass under. Over a
          wallpaper it is clear like the page, so it goes with its rows rather than over them. */}
      <div
        data-slot="archived-group-head"
        className="sticky top-0 z-sticky -mx-1 flex items-center gap-2 border-b in-data-wallpaper:static in-data-wallpaper:bg-transparent bg-background px-1 py-1.5"
      >
        <span className="flex w-4 shrink-0 justify-center">
          <FolderIcon aria-hidden className="size-4 text-muted-foreground" />
        </span>
        {temp ? (
          heading
        ) : (
          // The heading names the directory by its basename; the path behind it is nowhere else
          // on this page — and a path means a directory only on the machine it is on.
          <Tooltip>
            <TooltipTrigger render={heading} />
            <TooltipContent>{nameOnMachine(group.workspace, machine)}</TooltipContent>
          </Tooltip>
        )}
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {S.archivedSessions.count(group.count)}
        </span>
        <Button
          size="xs"
          variant="ghost"
          className="-me-2 shrink-0 text-muted-foreground"
          disabled={busy}
          onClick={onToggleAll}
        >
          {allChosen ? S.archivedSessions.deselectAll : S.archivedSessions.selectAll}
        </Button>
      </div>
      <div ref={bodyRef} className="@container/archived-rows">
        {waiting ? (
          <WaitingRows rows={Math.min(group.count, 3)} />
        ) : (
          <ItemGroup>
            {shown.map((s, i) => (
              <Fragment key={s.sessionId}>
                {i > 0 && <ItemSeparator />}
                <ArchiveRow
                  s={s}
                  selected={chosen(s.sessionId)}
                  busy={busy}
                  onToggle={() => onToggle(s.sessionId)}
                  onUnarchive={() => onUnarchive(rowTarget(s.sessionId))}
                  onDelete={() => onDelete(rowDelete(s), s.title ?? S.chat.defaultSessionTitle)}
                />
              </Fragment>
            ))}
          </ItemGroup>
        )}
      </div>
      {pageCount > 1 && (
        // Steps and position only: a group's pages are turned one at a time, and both steps wait
        // while the next page loads.
        <Pagination className="mt-1">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                text=""
                size="icon-sm"
                aria-label={S.common.previousPage}
                render={<button type="button" />}
                disabled={turning || page <= 0}
                onClick={() => onPage(page - 1)}
              />
            </PaginationItem>
            <PaginationItem>
              <PaginationPageField
                page={page + 1}
                pageCount={pageCount}
                disabled={turning}
                onPageChange={(typed) => onPage(typed - 1)}
              />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                text=""
                size="icon-sm"
                aria-label={S.common.nextPage}
                render={<button type="button" />}
                disabled={turning || page >= pageCount - 1}
                onClick={() => onPage(page + 1)}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </section>
  );
}

/**
 * A row: the box, the title and the time with its marks, then delete and Unarchive. The row has no
 * side padding, so its box sits under the group's folder and its actions end at the content edge.
 */
function ArchiveRow({
  s,
  selected,
  busy,
  onToggle,
  onUnarchive,
  onDelete,
}: {
  s: SessionInfo;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onUnarchive: () => void;
  onDelete: () => void;
}) {
  const title = s.title ?? S.chat.defaultSessionTitle;
  // Every row names where it came from: a program's source, or a person's conversation.
  const source = programSource(s) ?? "user";
  const work = sessionWork(s);
  return (
    <ThingMenu
      getItems={() =>
        busy
          ? []
          : [
              {
                id: "unarchive",
                label: S.chat.unarchiveSession,
                icon: <ArchiveRestoreIcon />,
                group: "open",
                hotkey: MENU_KEY.archive,
                onSelect: onUnarchive,
              },
              deleteEntry(onDelete),
            ]
      }
      render={<Item size="xs" className="flex-nowrap border-x-0 px-0" />}
    >
      <ItemMedia>
        <Checkbox
          checked={selected}
          onCheckedChange={onToggle}
          aria-label={S.archivedSessions.select(title)}
        />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full min-w-0">
          <Truncate className="min-w-0">{title}</Truncate>
          <Badge variant="secondary">{S.chat.sessionSource[source]}</Badge>
          {work !== null && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    role="img"
                    aria-label={sessionWorkLabel(work)}
                    data-work={work.kind}
                    className="inline-flex shrink-0"
                  />
                }
              >
                <WorkMark kind={work.kind} />
              </TooltipTrigger>
              <TooltipContent>{sessionWorkLabel(work)}</TooltipContent>
            </Tooltip>
          )}
        </ItemTitle>
        <ItemDescription>{formatDateTime(s.lastActiveAt)}</ItemDescription>
      </ItemContent>
      {/* In a narrow list, on a phone or beside the sidebar: the two actions in one menu, so the
          title keeps the line. */}
      <ItemActions className="@lg/archived-rows:hidden">
        <ThingMenuButton label={S.archivedSessions.rowActions(title)} disabled={busy} />
      </ItemActions>
      <ItemActions className="@max-lg/archived-rows:hidden">
        {/* Named with the row's title; the tooltip says the verb alone, which is what the icon is. */}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`${S.common.delete} · ${title}`}
                disabled={busy}
                onClick={onDelete}
              />
            }
          >
            <Trash2Icon />
          </TooltipTrigger>
          <TooltipContent>{S.common.delete}</TooltipContent>
        </Tooltip>
        <Button size="sm" variant="outline" disabled={busy} onClick={onUnarchive}>
          {S.chat.unarchiveSession}
        </Button>
      </ItemActions>
    </ThingMenu>
  );
}
