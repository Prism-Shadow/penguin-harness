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
 *   the group, loaded or not (Deselect all once all of it is chosen). A group shows ten rows a
 *   page, with a pager under them once it has more than one page; while the next page loads,
 *   the page shown stays and the pager waits.
 * - A row: a box to choose it (shown while the row is hovered or the box has keyboard focus,
 *   always on touch, and on every row while anything is chosen), the title and the time, the
 *   source as a word in a pill (on every row, a person's conversation included), a busy glyph
 *   while it runs, then a delete icon and Unarchive. Whatever is chosen, the one bar acts on it.
 * - An admin also sees the archived chats of the machines their Projects use: a machine's group
 *   names the machine after its Workspace (`[SSH: alias]`, as the sidebar's groups do), and a
 *   machine that could not be read is named in one muted line above the list.
 * - Every delete asks first, with the count — the only red on the page; unarchive does not ask.
 *
 * The page's state and every request live in archived-sessions-state.ts; this renders it, on the
 * kit's parts.
 */
import { Fragment, useEffect, useState } from "react";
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
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import { ArchiveIcon, FolderIcon, Trash2Icon } from "lucide-react";
// The failure's words with its report action after them: the renderer `failureNode` uses, for a
// failure the store already holds as a `Failure` rather than as the error it came from.
import { FailureText } from "@prismshadow/penguin-ui";
import { useStore } from "zustand/react";
import {
  formatDateTime,
  subscribeUserEvents,
  workspaceLabel,
  programSource,
  nameOnMachine,
  S,
  projectDisplayName,
  useProject,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { pageCountOf } from "./archived-sessions-paging";
import {
  createArchiveStore,
  groupKey,
  isChosen,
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

export function ArchivedSessionsSection() {
  const { projects } = useProject();
  const [store] = useState<ArchiveStore>(() =>
    createArchiveStore((reason, err) =>
      toastApiError(err, { text: S.archivedSessions.actionFailed(reason) }),
    ),
  );
  const state = useStore(store);
  const [q, setQ] = useState("");
  const [source, setSource] = useState<ArchiveFilters["source"]>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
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

  const groups = shownGroups(state);
  const hiddenGroups = (state.groups?.length ?? 0) - groups.length;
  const chosen = selectedCount(state);
  const choosing = chosen > 0;
  const filtered =
    state.filters.q.trim() !== "" ||
    state.filters.source !== null ||
    state.filters.projectId !== null;

  const askDelete = (target: ArchiveTarget, title?: string) =>
    setPendingDelete({
      target,
      count: targetCount(state, target),
      ...(title !== undefined ? { title } : {}),
    });

  /** The delete the confirm asked about: reached only from its confirm button. */
  const deletePending = () => {
    if (pendingDelete === null) return;
    void store
      .getState()
      .remove(pendingDelete.target)
      .then(() => setPendingDelete(null));
  };

  return (
    // The page fills the dialog's pane and scrolls its list itself, below the controls; the
    // list's 4px inset keeps the focus rings of its edge controls inside the box that clips it.
    <section className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={q}
            onValueChange={setQ}
            placeholder={S.archivedSessions.search}
            aria-label={S.archivedSessions.search}
            autoFocus={autoFocus}
            className="h-8 min-w-0 basis-full sm:min-w-40 sm:flex-1 sm:basis-0"
          />
          {/* ALL stands for "every source" / "every Project" inside the pickers; the filters hold null. */}
          <ChoiceSelect<typeof ALL | Source>
            aria-label={S.archivedSessions.sourceFilter}
            value={source ?? ALL}
            options={[
              { value: ALL, label: S.archivedSessions.allSources },
              ...SOURCES.map((s) => ({ value: s, label: S.chat.sessionSource[s] })),
            ]}
            onChange={(next) => setSource(next === ALL ? null : next)}
            className="flex-1 sm:w-36 sm:flex-none"
          />
          <ChoiceSelect
            aria-label={S.archivedSessions.projectFilter}
            value={projectId ?? ALL}
            options={[
              { value: ALL, label: S.archivedSessions.allProjects },
              ...projects.map((p) => ({ value: p.projectId, label: projectDisplayName(p) })),
            ]}
            onChange={(next) => setProjectId(next === ALL ? null : next)}
            className="flex-1 sm:w-44 sm:flex-none"
          />
        </div>

        {choosing && (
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
        )}

        {state.unreachable.length > 0 && (
          <Alert variant="warning">
            <AlertDescription>{S.archivedSessions.unreachable(state.unreachable)}</AlertDescription>
          </Alert>
        )}
      </div>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
        {state.groups === null ? (
          <WaitingRows rows={4} />
        ) : state.groups.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ArchiveIcon />
              </EmptyMedia>
              <EmptyDescription>
                {state.error !== null ? (
                  <FailureText
                    failure={{
                      ...state.error,
                      text: S.archivedSessions.loadFailed(state.error.text),
                    }}
                  />
                ) : filtered ? (
                  S.archivedSessions.noMatches
                ) : (
                  S.archivedSessions.empty
                )}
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
                choosing={choosing}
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
        open={pendingDelete !== null}
        title={
          pendingDelete?.title !== undefined
            ? S.chat.deleteSession
            : S.archivedSessions.deleteTitle(pendingDelete?.count ?? 0)
        }
        confirmLabel={S.common.delete}
        cancelLabel={S.common.cancel}
        busy={state.busy}
        onClose={() => (state.busy ? undefined : setPendingDelete(null))}
        onConfirm={deletePending}
      >
        {pendingDelete === null
          ? ""
          : pendingDelete.title !== undefined
            ? S.chat.deleteSessionConfirm(pendingDelete.title)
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
  choosing,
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
  choosing: boolean;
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
  const rowTarget = (sessionId: string): ArchiveTarget => ({
    kind: "ids",
    ids: [sessionId],
    ...(group.machineId !== undefined ? { machineId: group.machineId } : {}),
  });
  const page = rows?.page ?? 0;
  const pageCount = pageCountOf(group.count, page);
  const turning = rows?.turning === true;
  const heading = (
    // At phone width the heading wraps: a cut there left only the project's first word.
    <h3 className="min-w-0 flex-1 text-sm font-medium wrap-anywhere sm:truncate">
      {group.projectName}
      <span className="px-1.5 text-muted-foreground">›</span>
      {workspace}
      {machine !== null && (
        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
          {S.chat.machineTag(machine)}
        </span>
      )}
    </h3>
  );
  return (
    <section>
      <div className="flex items-center gap-2 pb-1.5">
        <FolderIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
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
          className="shrink-0 text-muted-foreground"
          disabled={busy}
          onClick={onToggleAll}
        >
          {allChosen ? S.archivedSessions.deselectAll : S.archivedSessions.selectAll}
        </Button>
      </div>
      {rows === undefined || (rows.loading && shown.length === 0) ? (
        <WaitingRows rows={Math.min(group.count, 3)} />
      ) : (
        <ItemGroup>
          {shown.map((s, i) => (
            <Fragment key={s.sessionId}>
              {i > 0 && <ItemSeparator />}
              <ArchiveRow
                s={s}
                selected={chosen(s.sessionId)}
                choosing={choosing}
                busy={busy}
                onToggle={() => onToggle(s.sessionId)}
                onUnarchive={() => onUnarchive(rowTarget(s.sessionId))}
                onDelete={() =>
                  onDelete(rowTarget(s.sessionId), s.title ?? S.chat.defaultSessionTitle)
                }
              />
            </Fragment>
          ))}
        </ItemGroup>
      )}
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
                // kit-native: the kit's compact pager (pagination-compact) turns pages held in state with a button step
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
                // kit-native: the kit's compact pager (pagination-compact) turns pages held in state with a button step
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
 * A row's box at rest: hidden until the row is hovered or the box has KEYBOARD focus. Mouse focus
 * does not count — a box clicked, or a button whose confirm returned focus to it, would otherwise
 * keep its row's box painted beside the hovered row's after nothing is chosen any more.
 */
const BOX_AT_REST =
  "opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100";

/** A row: the box, the title and the time with its marks, then delete and Unarchive. */
function ArchiveRow({
  s,
  selected,
  choosing,
  busy,
  onToggle,
  onUnarchive,
  onDelete,
}: {
  s: SessionInfo;
  selected: boolean;
  choosing: boolean;
  busy: boolean;
  onToggle: () => void;
  onUnarchive: () => void;
  onDelete: () => void;
}) {
  const title = s.title ?? S.chat.defaultSessionTitle;
  // Every row names where it came from: a program's source, or a person's conversation.
  const source = programSource(s) ?? "user";
  return (
    // At phone width the row wraps: the title takes the whole line (the source badge follows it
    // when it does not fit), and the actions go to a line of their own.
    <Item size="xs" className="group max-sm:flex-wrap">
      <ItemMedia>
        <Checkbox
          checked={selected}
          onCheckedChange={onToggle}
          aria-label={S.archivedSessions.select(title)}
          className={selected || choosing ? "" : BOX_AT_REST}
        />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full min-w-0 max-sm:flex-wrap">
          <Truncate className="min-w-0">{title}</Truncate>
          <Badge variant="secondary">{S.chat.sessionSource[source]}</Badge>
          {(s.status === "running" || s.status === "compacting") && (
            <Tooltip>
              <TooltipTrigger render={<span className="inline-flex shrink-0" />}>
                <Spinner
                  aria-label={S.archivedSessions.running}
                  className="size-3.5 text-success"
                />
              </TooltipTrigger>
              <TooltipContent>{S.archivedSessions.running}</TooltipContent>
            </Tooltip>
          )}
        </ItemTitle>
        <ItemDescription>{formatDateTime(s.lastActiveAt)}</ItemDescription>
      </ItemContent>
      <ItemActions className="max-sm:w-full max-sm:justify-end">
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
    </Item>
  );
}
