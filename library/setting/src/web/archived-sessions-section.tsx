/**
 * The two pages of conversations that are not in the sidebar, one component:
 *
 * - Settings › Personal › Archived chats: the ones the user archived. They never run; one shows
 *   only its title and its time. Unarchiving returns it to the sidebar.
 * - Settings › Personal › Background chats: the ones a program opened (`penguin run`, a scheduled
 *   task, the Agent API, a workbench) that the user has not taken into the sidebar, working or
 *   finished. A row's title opens the conversation (and closes the settings); Keep in sidebar
 *   takes it in for good, Archive puts it away — one at work is stopped, which is asked first.
 *
 * Deleting removes a conversation for good, on either.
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
 *   while it runs, then its actions. Whatever is chosen, the one bar acts on it.
 * - An admin also sees the archived chats of the machines their Projects use: a machine's group
 *   names the machine after its Workspace (`[SSH: alias]`, as the sidebar's groups do), and a
 *   machine that could not be read is named in one muted line above the list.
 * - Every delete asks first, with the count — the only red on the page; unarchive and keep do not.
 *
 * The page's state and every request live in archived-sessions-state.ts; this renders it.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type {
  ArchivedSessionGroup,
  ArchivedSessionList,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import {
  Pill,
  Button,
  Checkbox,
  ConfirmModal,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  MoreRow,
  Pager,
  SearchInput,
  Select,
  SettingsEmpty,
  Spinner,
  FailureText,
  Waiting,
} from "@prismshadow/penguin-ui";
import { useStore } from "zustand/react";
import {
  formatDateTime,
  subscribeUserEvents,
  workspaceLabel,
  programSource,
  rememberSessionMachine,
  nameOnMachine,
  S,
  projectDisplayName,
  useProject,
  Truncated,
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

/** How long typing in the search box rests before the page reads again. */
const SEARCH_DEBOUNCE_MS = 250;

/** The source filter's choices, in the order the menu lists them. */
const SOURCES = ["user", "api", "schedule", "cli", "workbench"] as const;
type Source = (typeof SOURCES)[number];

/** Each list's choices: a person's own conversation is never in the background. */
const SOURCES_OF: Record<ArchivedSessionList, readonly Source[]> = {
  archived: SOURCES,
  background: SOURCES.filter((s) => s !== "user"),
};

/** The words in which the two pages differ; everything else reads the same. */
const wordsOf = (list: ArchivedSessionList) =>
  list === "background" ? S.backgroundSessions : S.archivedSessions;

/** A delete waiting for its confirm: what it removes, and how many. */
interface PendingDelete {
  target: ArchiveTarget;
  count: number;
  /** One conversation's title, when the delete names one row: the confirm then reads like the chat's own. */
  title?: string;
}

/** An archive that waits for the user's word: some of what it names is at work. */
interface PendingArchive {
  target: ArchiveTarget;
  running: number;
}

export function ArchivedSessionsSection({
  list = "archived",
  onLeave,
}: {
  list?: ArchivedSessionList;
  /** A row's title was selected: the settings close, over the conversation it opens. */
  onLeave?: () => void;
}) {
  const { projects, currentProject, setCurrentProjectId } = useProject();
  const navigate = useNavigate();
  const words = wordsOf(list);
  const [store] = useState<ArchiveStore>(() =>
    createArchiveStore(
      (reason, err) => toastApiError(err, { text: S.archivedSessions.actionFailed(reason) }),
      list,
    ),
  );
  const [pendingArchive, setPendingArchive] = useState<PendingArchive | null>(null);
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

  const archive = async (target: ArchiveTarget, stop = false) => {
    const { running } = await store.getState().archive(target, stop);
    setPendingArchive(running > 0 ? { target, running } : null);
  };
  const archivePending = () => {
    if (pendingArchive !== null) void archive(pendingArchive.target, true);
  };

  /** Opens a background conversation, in the Project it belongs to, over the closing settings. */
  const openChat = (s: SessionInfo, group: ArchivedSessionGroup) => {
    rememberSessionMachine(s.sessionId, group.machineId ?? null);
    if (currentProject?.projectId !== s.projectId) setCurrentProjectId(s.projectId);
    navigate(`/chat/${s.sessionId}`);
    onLeave?.();
  };

  return (
    // The page fills the dialog's pane and scrolls its list itself, below the controls; the
    // list's 4px inset keeps the focus rings of its edge controls inside the box that clips it.
    <section className="flex h-full min-h-0 flex-col gap-4">
      <div className="shrink-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            size="sm"
            icon
            value={q}
            onChange={setQ}
            placeholder={words.search}
            aria-label={words.search}
            autoFocus={autoFocus}
            className="min-w-0 basis-full sm:flex-1 sm:basis-auto"
          />
          <Select
            size="sm"
            aria-label={S.archivedSessions.sourceFilter}
            value={source ?? ""}
            onChange={(e) => setSource(e.target.value === "" ? null : (e.target.value as Source))}
            className="min-w-0 flex-1 sm:w-36 sm:flex-none"
          >
            <option value="">{S.archivedSessions.allSources}</option>
            {SOURCES_OF[list].map((s) => (
              <option key={s} value={s}>
                {S.chat.sessionSource[s]}
              </option>
            ))}
          </Select>
          <Select
            size="sm"
            aria-label={S.archivedSessions.projectFilter}
            value={projectId ?? ""}
            onChange={(e) => setProjectId(e.target.value === "" ? null : e.target.value)}
            className="min-w-0 flex-1 sm:w-44 sm:flex-none"
          >
            <option value="">{S.archivedSessions.allProjects}</option>
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                {projectDisplayName(p)}
              </option>
            ))}
          </Select>
        </div>

        {choosing && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-line-muted py-2">
            <span className="text-sm font-medium">{S.archivedSessions.selected(chosen)}</span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={state.busy}
                onClick={() => void store.getState().unarchive({ kind: "selection" })}
              >
                {list === "background" ? S.chat.keepInSidebar : S.chat.unarchiveSession}
              </Button>
              {list === "background" && (
                <Button
                  size="sm"
                  disabled={state.busy}
                  onClick={() => void archive({ kind: "selection" })}
                >
                  {S.chat.archiveSession}
                </Button>
              )}
              <Button
                size="sm"
                disabled={state.busy}
                onClick={() => askDelete({ kind: "selection" })}
              >
                {S.common.delete}
              </Button>
            </div>
            <button
              type="button"
              onClick={() => store.getState().clearSelection()}
              className="text-xs text-fg-muted transition-colors duration-150 hover:text-fg"
            >
              {S.archivedSessions.clearSelection}
            </button>
          </div>
        )}

        {state.unreachable.length > 0 && (
          <p className="text-xs text-fg-muted">{words.unreachable(state.unreachable)}</p>
        )}
      </div>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
        {state.groups === null ? (
          <Waiting rows={4} />
        ) : state.groups.length === 0 ? (
          <SettingsEmpty>
            {state.error !== null ? (
              <FailureText failure={{ ...state.error, text: words.loadFailed(state.error.text) }} />
            ) : filtered ? (
              S.archivedSessions.noMatches
            ) : (
              words.empty
            )}
          </SettingsEmpty>
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <ArchiveGroup
                key={groupKey(group)}
                list={list}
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
                onArchive={(target) => void archive(target)}
                onOpen={openChat}
                onDelete={askDelete}
              />
            ))}
            {hiddenGroups > 0 && (
              <MoreRow
                label={S.archivedSessions.moreGroups(hiddenGroups)}
                ariaLabel={S.archivedSessions.moreGroups(hiddenGroups)}
                onClick={() => void store.getState().showMoreGroups()}
              />
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        open={pendingArchive !== null}
        title={S.chat.archiveRunning.title(pendingArchive?.running ?? 1)}
        confirmLabel={S.chat.archiveRunning.confirm}
        cancelLabel={S.common.cancel}
        busy={state.busy}
        onClose={() => (state.busy ? undefined : setPendingArchive(null))}
        onConfirm={archivePending}
      >
        <p className="text-sm text-fg-muted">
          {S.chat.archiveRunning.body(pendingArchive?.running ?? 1)}
        </p>
      </ConfirmModal>

      <ConfirmModal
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
        <p className="text-sm text-fg-muted">
          {pendingDelete === null
            ? ""
            : pendingDelete.title !== undefined
              ? S.chat.deleteSessionConfirm(pendingDelete.title)
              : S.archivedSessions.deleteConfirm(pendingDelete.count)}
        </p>
      </ConfirmModal>
    </section>
  );
}

/** One group: its header (Project › Workspace, the count, Select all), its page of rows, and the pager. */
function ArchiveGroup({
  list,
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
  onArchive,
  onOpen,
  onDelete,
}: {
  list: ArchivedSessionList;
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
  onArchive: (target: ArchiveTarget) => void;
  onOpen: (session: SessionInfo, group: ArchivedSessionGroup) => void;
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
  return (
    <section>
      <div className="flex items-center gap-2 pb-1.5">
        <GlyphIcon
          d={ICONS.folder}
          size={ICON_SIZE.groupHeaderGlyph}
          className="shrink-0 text-fg-subtle"
        />
        <h3
          className="min-w-0 flex-1 truncate text-sm font-medium"
          // The heading names the directory by its basename; the path behind it is nowhere else
          // on this page — and a path means a directory only on the machine it is on.
          {...(temp
            ? {}
            : {
                "data-tooltip": nameOnMachine(group.workspace, machine),
                "data-tooltip-extra": true,
              })}
        >
          {group.projectName}
          <span className="px-1.5 text-fg-subtle">›</span>
          {workspace}
          {machine !== null && (
            <span className="ml-1.5 text-xs font-normal text-fg-subtle">
              {S.chat.machineTag(machine)}
            </span>
          )}
        </h3>
        <span className="shrink-0 text-xs text-fg-muted">
          {S.archivedSessions.count(group.count)}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={onToggleAll}
          className="shrink-0 text-xs text-fg-muted transition-colors duration-150 hover:text-fg disabled:opacity-60"
        >
          {allChosen ? S.archivedSessions.deselectAll : S.archivedSessions.selectAll}
        </button>
      </div>
      {rows === undefined || (rows.loading && shown.length === 0) ? (
        <Waiting rows={Math.min(group.count, 3)} />
      ) : (
        <ul className="divide-y divide-line-muted border-t border-line-muted">
          {shown.map((s) => (
            <ArchiveRow
              key={s.sessionId}
              s={s}
              selected={chosen(s.sessionId)}
              choosing={choosing}
              busy={busy}
              onToggle={() => onToggle(s.sessionId)}
              onUnarchive={() => onUnarchive(rowTarget(s.sessionId))}
              {...(list === "background"
                ? {
                    background: {
                      onOpen: () => onOpen(s, group),
                      onArchive: () => onArchive(rowTarget(s.sessionId)),
                    },
                  }
                : {})}
              onDelete={() =>
                onDelete(rowTarget(s.sessionId), s.title ?? S.chat.defaultSessionTitle)
              }
            />
          ))}
        </ul>
      )}
      {pageCount > 1 && (
        <Pager
          page={page}
          pageCount={pageCount}
          onChange={onPage}
          disabled={rows?.turning === true}
          className="mt-1"
        />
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
  "opacity-0 transition-opacity duration-150 group-hover:opacity-100 has-[:focus-visible]:opacity-100 [@media(hover:none)]:opacity-100";

/**
 * A row: the box, the title and the time with its marks, then delete and Unarchive. A background
 * row's title opens the conversation, and its actions are delete, Archive and Keep in sidebar.
 */
function ArchiveRow({
  s,
  selected,
  choosing,
  busy,
  onToggle,
  onUnarchive,
  onDelete,
  background,
}: {
  s: SessionInfo;
  selected: boolean;
  choosing: boolean;
  busy: boolean;
  onToggle: () => void;
  onUnarchive: () => void;
  onDelete: () => void;
  background?: { onOpen: () => void; onArchive: () => void };
}) {
  const title = s.title ?? S.chat.defaultSessionTitle;
  // Every row names where it came from: a program's source, or a person's conversation.
  const source = programSource(s) ?? "user";
  return (
    <li className="group flex items-center gap-3 py-2.5">
      <Checkbox
        checked={selected}
        onChange={onToggle}
        aria-label={S.archivedSessions.select(title)}
        className={selected || choosing ? "" : BOX_AT_REST}
      />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          {background ? (
            <button
              type="button"
              onClick={background.onOpen}
              className="min-w-0 text-left hover:underline"
            >
              <Truncated text={title} className="min-w-0" />
            </button>
          ) : (
            <Truncated text={title} className="min-w-0" />
          )}
          <Pill tone="neutral">{S.chat.sessionSource[source]}</Pill>
          {(s.status === "running" || s.status === "compacting") && (
            <span className="shrink-0" data-tooltip={S.archivedSessions.running}>
              <Spinner size="sm" tone="success" label={S.archivedSessions.running} />
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-fg-muted">{formatDateTime(s.lastActiveAt)}</p>
      </div>
      <button
        type="button"
        data-tooltip={S.common.delete}
        aria-label={`${S.common.delete} · ${title}`}
        disabled={busy}
        onClick={onDelete}
        className="flex h-7 w-7 shrink-0 items-center justify-center text-fg-subtle transition-colors duration-150 hover:text-fg disabled:opacity-60"
      >
        <GlyphIcon d={ICONS.trash} size={ICON_SIZE.iconButton} />
      </button>
      {background && (
        <Button size="sm" disabled={busy} onClick={background.onArchive} className="shrink-0">
          {S.chat.archiveSession}
        </Button>
      )}
      <Button size="sm" disabled={busy} onClick={onUnarchive} className="shrink-0">
        {background ? S.chat.keepInSidebar : S.chat.unarchiveSession}
      </Button>
    </li>
  );
}
