/**
 * The Memory panel's content (the dock provides the shell — features/dock): two levels, modeled
 * by memory-nav.ts. The list shows both scopes' memories by the sentence each says, and marks what
 * this conversation changed: a memory, or a file of its folder, listed under it; files in a folder
 * no memory keeps follow under a note of their own. A memory opened is the shared view of one
 * (the Agent's page draws the same), with Edit and Delete in the bar over it. A file deleted
 * after being changed simply leaves the list (buildMemoryList); the unavailable note below covers
 * the race where the file disappears between the listing load and the click, and a kept file the
 * server will not show (over 512 KB, or not text).
 *
 * Entry routes by origin: a memory-changes card row lands directly on that memory; entering
 * through the panel toggle lands on the list. Adding, exporting and importing whole groups stay on
 * the Agent's page, which the list links to.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { MemoryFileInfo, MemoryFolderFile } from "@prismshadow/penguin-library-agent/types";
import { ArrowLeftIcon, PencilLineIcon, SquareArrowOutUpRightIcon, Trash2Icon } from "lucide-react";
import {
  Button,
  DockSubBar,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupLabel,
  Skeleton,
  Truncate,
} from "@prismshadow/penguin-kit";
import {
  S,
  api,
  failureNode,
  isFolderFilePath,
  memoryRowKey,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import {
  MemoryDetail,
  MemoryFileCode,
  MemoryRow,
  memoryDate,
  memoryDateInFull,
  useMemoryActions,
  type MemoryThing,
} from "@prismshadow/penguin-web/internal-hub";
import type { MemoryChangeRow, MemoryLocateTarget } from "@prismshadow/penguin-web/internal";

import {
  buildMemoryList,
  memoryNavBack,
  memoryNavForRequest,
  type MemoryListGroup,
  type MemoryListRow,
  type MemoryNavMode,
  type ScopeFiles,
} from "./memory-nav";
import { useSwapFade } from "./presence";

/** The scope title, shared with the memory-changes card's rows. */
export function scopeTitle(scope: "user" | "workspace", scopeKey?: string): string {
  return scope === "user" ? S.memory.userScope : S.chat.memoryScopeWorkspace(scopeKey ?? "");
}

/** The loading rows a list or a detail shows until its read lands. */
function Waiting() {
  return (
    <div className="flex flex-col gap-2" role="status">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

/** List-group title: the User scope's fixed label, or the Workspace directory's name (its key without the hash where the path is not known). */
function groupTitle(group: {
  scope: "user" | "workspace";
  scopeKey: string;
  workspacePath?: string;
}): string {
  return group.scope === "user"
    ? S.memory.userScope
    : (group.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1) ??
        group.scopeKey.replace(/-[0-9a-f]{8}$/, ""));
}

export function ChatMemoryView({
  session,
  machineId = null,
  changes,
  scopes,
  listingError,
  request,
  active,
  onDeleted,
  onOpenSettings,
}: {
  session: SessionInfo;
  /** The machine the Session is on (null for this server): its Agent's memory is read there. */
  machineId?: string | null;
  /** This conversation's aggregated memory changes (identity-stable — chat-page only swaps the array when the content moved). */
  changes: MemoryChangeRow[];
  /** The server listing, loaded by chat-page's use-memory-listing; null = not loaded. */
  scopes: ScopeFiles[] | null;
  listingError: ReactNode;
  /** Navigation command from openMemory (object identity re-triggers): with a target it lands on that memory's detail, without one on the list. */
  request: { target: MemoryLocateTarget | null } | null;
  /** Whether the panel is showing (detail loading waits for it). */
  active: boolean;
  /** A memory or a file was deleted here: read the listing again. */
  onDeleted: () => void;
  /** Opens the Agent's page on its memories: adding, exporting and importing live there. */
  onOpenSettings?: () => void;
}) {
  const { locale } = useLocale();

  // ---- navigation (memory-nav.ts): entry routing + back ----
  const [mode, setMode] = useState<MemoryNavMode>({ kind: "list" });
  // Landing on a located memory just shows its content — no highlight, no transient tint —
  // the same arrival the file-summary card's rows give (they only preview the file).
  useEffect(() => {
    if (request === null) return;
    setMode(memoryNavForRequest(request));
  }, [request]);

  // ---- detail content (loaded per target; keyed so a stale response can't cross targets) ----
  const detailKey = mode.kind === "detail" ? memoryRowKey(mode.target) : null;
  const [detail, setDetail] = useState<{
    key: string;
    content: string | null;
    failed: boolean;
    /** Why the content could not be read, once it failed. */
    failure?: ReactNode;
    /** The files a topic keeps; empty for a kept file's own detail. */
    files: MemoryFolderFile[];
    /** The file as its read answered: its sentence and date, before the list is there. */
    file?: MemoryFileInfo;
  } | null>(null);
  useEffect(() => {
    if (!active || mode.kind !== "detail") return;
    const target = mode.target;
    const key = memoryRowKey(target);
    const scopeKey = target.scope === "user" ? "user" : (target.scopeKey ?? "");
    let cancelled = false;
    setDetail({ key, content: null, failed: false, files: [] });
    // One route reads both: a topic answers with the files it keeps, a kept file with none.
    void api
      .getMemoryFile(session.projectId, session.agentId, scopeKey, target.file, machineId)
      .then((res) => {
        if (!cancelled) {
          setDetail({
            key,
            content: res.content,
            files: res.file.files,
            file: res.file,
            failed: false,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setDetail({
          key,
          content: null,
          failed: true,
          files: [],
          failure: failureNode(err, {
            text: S.chat.memoryContentUnavailable,
            what: "a memory's content could not be read",
          }),
        });
      });
    return () => {
      cancelled = true;
    };
    // detailKey stands in for mode.target's identity; changes refresh a just-rewritten file
    // (identity-stable, so streaming ticks never re-fire this).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, detailKey, session.projectId, session.agentId, machineId, changes]);

  const groups = buildMemoryList(scopes, changes);
  const empty = groups.length === 0;
  const listPhase =
    listingError !== null && empty
      ? "error"
      : scopes === null && empty
        ? "waiting"
        : groups.every((g) => g.rows.length === 0 && g.orphanRows.length === 0)
          ? "empty"
          : "list";
  const detailPhase =
    detail === null || detail.key !== detailKey || (!detail.failed && detail.content === null)
      ? "waiting"
      : detail.failed
        ? "failed"
        : "body";
  // The skeleton gives way to what it stood for with a fade (DESIGN.md §Motion: skeleton →
  // content), in the list and in a memory's own page.
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  useSwapFade(listRef, listPhase);
  useSwapFade(detailRef, `${detailKey ?? ""}|${detailPhase}`);

  const actions = useMemoryActions({
    onDeleted: () => {
      setMode((mode) => memoryNavBack(mode, groups));
      onDeleted();
    },
  });
  /** What the actions act on, for a row or the memory in view. */
  const thingOf = (group: MemoryListGroup, row: MemoryListRow): MemoryThing | null => {
    const place = {
      projectId: session.projectId,
      agentId: session.agentId,
      machineId,
      scopeKey: group.scopeKey,
      ...(group.workspacePath !== undefined ? { workspacePath: group.workspacePath } : {}),
    };
    if (row.kind === "file") return { kind: "file", place, path: row.target.file };
    return row.memory === undefined ? null : { kind: "topic", place, file: row.memory };
  };
  const editing = (thing: MemoryThing | null) =>
    thing?.kind === "topic" ? { onEdit: () => actions.edit(thing) } : {};
  const removing = (thing: MemoryThing | null) =>
    thing === null ? {} : { onDelete: () => actions.remove(thing) };

  // ---- detail level ----
  if (mode.kind === "detail") {
    const target = mode.target;
    const group = groups.find((g) =>
      [...g.rows, ...g.orphanRows].some((r) => memoryRowKey(r.target) === detailKey),
    );
    const row =
      group &&
      [...group.rows, ...group.orphanRows].find((r) => memoryRowKey(r.target) === detailKey);
    const isFile = isFolderFilePath(target.file);
    // A file a memory keeps has no row of its own unless this conversation changed it.
    const thing: MemoryThing | null =
      group && row
        ? thingOf(group, row)
        : isFile
          ? {
              kind: "file",
              place: {
                projectId: session.projectId,
                agentId: session.agentId,
                machineId,
                scopeKey: target.scope === "user" ? "user" : (target.scopeKey ?? ""),
              },
              path: target.file,
            }
          : null;
    const { onEdit } = editing(thing);
    const { onDelete } = removing(thing);
    const back = memoryNavBack(mode, groups);
    const loaded = detail !== null && detail.key === detailKey;
    return (
      <div className="flex h-full min-h-0 flex-col">
        <DockSubBar size="sm" className="gap-1">
          <Button variant="ghost" size="sm" onClick={() => setMode(back)}>
            <ArrowLeftIcon />
            {back.kind === "list" ? S.chat.memoryBack : S.chat.memoryBackToTopic}
          </Button>
          <span className="flex-1" />
          {onEdit && (
            <Button variant="ghost" size="sm" onClick={onEdit}>
              <PencilLineIcon />
              {S.memory.edit}
            </Button>
          )}
          {onDelete && (
            <Button variant="ghost" size="sm" onClick={onDelete}>
              <Trash2Icon />
              {S.memory.delete}
            </Button>
          )}
        </DockSubBar>
        <div ref={detailRef} className="min-h-0 flex-1 overflow-y-auto px-(--dock-gutter) py-4">
          {!loaded || (!detail.failed && detail.content === null) ? (
            <Waiting />
          ) : detail.failed ? (
            <p className="text-sm text-muted-foreground">{detail.failure}</p>
          ) : isFile ? (
            <div className="flex flex-col gap-3">
              <Truncate position="middle" className="font-mono text-sm">
                {target.file}
              </Truncate>
              <MemoryFileCode path={target.file} code={detail.content ?? ""} />
            </div>
          ) : (
            <MemoryDetail
              memory={{
                name: target.file,
                title: detail.file?.title ?? target.file,
                description: detail.file?.description ?? "",
                files: detail.files,
              }}
              content={detail.content ?? ""}
              facts={[
                target.scope === "user" || group === undefined
                  ? scopeTitle(target.scope, target.scopeKey)
                  : S.chat.memoryScopeWorkspace(groupTitle(group)),
                detail.file ? memoryDate(detail.file, locale) : null,
              ]}
              onOpenFile={(file) =>
                setMode({ kind: "detail", target: { ...target, file: file.path } })
              }
              locale={locale}
            />
          )}
        </div>
        {actions.dialogs}
      </div>
    );
  }

  const listRow = (group: MemoryListGroup, row: MemoryListRow) => {
    const thing = thingOf(group, row);
    const notes = [
      row.changed !== undefined ? S.chat.memoryChangedMark : null,
      row.fileCount !== undefined && row.fileCount > 0 ? S.memory.fileCount(row.fileCount) : null,
    ].filter((note) => note !== null);
    return (
      <MemoryRow
        key={memoryRowKey(row.target)}
        title={row.title}
        {...(notes.length > 0 ? { note: notes.join(" · ") } : {})}
        date={memoryDate(row, locale)}
        dateInFull={memoryDateInFull(row, locale)}
        onOpen={() => setMode({ kind: "detail", target: row.target })}
        {...editing(thing)}
        {...removing(thing)}
      />
    );
  };

  // ---- list level ----
  const manage = onOpenSettings && (
    <Button variant="ghost" size="sm" onClick={onOpenSettings}>
      <SquareArrowOutUpRightIcon />
      {S.chat.openAgentMemory}
    </Button>
  );
  return (
    <div className="h-full min-h-0 overflow-y-auto px-(--dock-gutter) py-4">
      <div ref={listRef} className="flex flex-col gap-6">
        {listPhase === "error" ? (
          <p className="text-sm text-muted-foreground">{listingError}</p>
        ) : listPhase === "waiting" ? (
          <Waiting />
        ) : listPhase === "empty" ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{S.chat.memoryEmptyAll}</EmptyTitle>
              <EmptyDescription>{S.chat.memoryEmptyHow}</EmptyDescription>
            </EmptyHeader>
            {manage && <EmptyContent>{manage}</EmptyContent>}
          </Empty>
        ) : (
          groups.map((group) => (
            <Fragment key={`${group.scope} ${group.scopeKey}`}>
              {group.rows.length > 0 && (
                <InsetGroup>
                  <InsetGroupLabel title={group.workspacePath}>{groupTitle(group)}</InsetGroupLabel>
                  <InsetGroupContent>
                    {group.rows.map((row) => listRow(group, row))}
                  </InsetGroupContent>
                </InsetGroup>
              )}
              {group.orphanRows.length > 0 && (
                <InsetGroup>
                  <InsetGroupLabel title={group.workspacePath}>
                    {S.memory.orphanFiles}
                  </InsetGroupLabel>
                  <InsetGroupDescription>{groupTitle(group)}</InsetGroupDescription>
                  <InsetGroupContent>
                    {group.orphanRows.map((row) => listRow(group, row))}
                  </InsetGroupContent>
                </InsetGroup>
              )}
            </Fragment>
          ))
        )}
        {listPhase !== "waiting" && listPhase !== "empty" && <div>{manage}</div>}
      </div>
      {actions.dialogs}
    </div>
  );
}
