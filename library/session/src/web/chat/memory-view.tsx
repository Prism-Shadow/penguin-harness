/**
 * The Memory tab's content (the dock provides the shell — features/dock): two levels, modeled
 * by memory-nav.ts. The list shows both scopes' topic lists — the same server routes the
 * agent-settings memory tab reads — with a marker on what this conversation changed: a topic,
 * or a file of its folder, listed under it; files in a folder no topic keeps follow under a note
 * of their own. A topic's detail is the memory's content rendered like the file viewer
 * (Markdown, frontmatter stripped — the header already shows those fields), then the files it
 * keeps, each opening as read-only code with line numbers. A file deleted after being changed
 * simply leaves the list (buildMemoryList); the unavailable note below covers the race where
 * the file disappears between the listing load and the click, and a kept file the server will
 * not show (over 512 KB, or not text).
 *
 * Entry routes by origin: a memory-changes card row lands directly on that memory's detail;
 * entering through the panel toggle lands on the list. Management (add / edit / delete)
 * stays on the agent-settings tab — the list header links there — so this view never
 * duplicates the bridge-modal flows.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { MemoryFolderFile } from "@prismshadow/penguin-library-agent/types";
import {
  ArrowLeftIcon,
  FolderIcon,
  PaperclipIcon,
  PencilLineIcon,
  SquareArrowOutUpRightIcon,
  UserIcon,
} from "lucide-react";
import {
  Button,
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  DockSubBar,
  Item,
  Markdown,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import {
  S,
  api,
  failureNode,
  formatBytes,
  formatMonthDay,
  formatRelativeDays,
  isFolderFilePath,
  localYmd,
  memoryRowKey,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type { MemoryChangeRow, MemoryLocateTarget } from "@prismshadow/penguin-web/internal";

import {
  buildMemoryList,
  memoryNavBack,
  memoryNavForRequest,
  type MemoryListRow,
  type MemoryNavMode,
  type ScopeFiles,
} from "./memory-nav";
import { useSwapFade } from "./presence";

/** The scope marks: the folder for the Workspace scope, the person for the User scope. */
const ScopeIcon = { user: UserIcon, workspace: FolderIcon } as const;

/** The scope title, shared with the memory-changes card's rows. */
export function scopeTitle(scope: "user" | "workspace", scopeKey?: string): string {
  return scope === "user" ? S.memory.userScope : S.chat.memoryScopeWorkspace(scopeKey ?? "");
}

/** A memory's text without its frontmatter: the header already shows those fields. */
function bodyWithoutFrontmatter(content: string): string {
  return content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

/** A kept file as read-only code: highlighted by its extension, numbered, wrapped. */
function MemoryFileCode({ file, code }: { file: string; code: string }) {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  const lines = useHighlightedCode(code, dot >= 0 ? base.slice(dot + 1) : base);
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap lineNumbers>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/**
 * A memory's date as the rest of the app writes one: today / yesterday when recent, otherwise the
 * month and day ('Dec 13' / '12月13日'). `updatedAt` is the calendar date the memory's own
 * frontmatter states (read as written, no timezone round trip); `modifiedAt` is the file's mtime,
 * an instant, so it is read on the viewer's calendar.
 */
function memoryDate(
  row: { updatedAt?: string; modifiedAt?: string },
  locale: "zh" | "en",
): string | null {
  let ymd: string | null = null;
  if (row.updatedAt !== undefined) {
    ymd = /^\d{4}-\d{2}-\d{2}/.exec(row.updatedAt)?.[0] ?? null;
    if (ymd === null) {
      const d = new Date(row.updatedAt);
      if (Number.isNaN(d.getTime())) return row.updatedAt;
      ymd = localYmd(d);
    }
  } else if (row.modifiedAt !== undefined) {
    const d = new Date(row.modifiedAt);
    if (Number.isNaN(d.getTime())) return null;
    ymd = localYmd(d);
  }
  if (ymd === null) return null;
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (ymd === localYmd(today) || ymd === localYmd(yesterday)) {
    const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
    return formatRelativeDays(new Date(y, m - 1, d).toISOString(), locale);
  }
  return formatMonthDay(ymd, locale);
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

/** Text with a tooltip that says what it marks (an icon, a dot, a count). */
function Hinted({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex shrink-0 items-center" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/** List-group title: the User scope's fixed label, or the Workspace directory's basename. */
function groupTitle(group: {
  scope: "user" | "workspace";
  scopeKey: string;
  workspacePath?: string;
}): string {
  return group.scope === "user"
    ? S.memory.userScope
    : (group.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1) ?? group.scopeKey);
}

export function ChatMemoryView({
  session,
  machineId = null,
  changes,
  scopes,
  listingError,
  request,
  active,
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
  /** Opens the agent-settings memory tab, where management (add / edit / delete) lives. */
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
          setDetail({ key, content: res.content, files: res.file.files, failed: false });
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

  // ---- detail level ----
  if (mode.kind === "detail") {
    const target = mode.target;
    const listedRow = groups
      .flatMap((g) => [...g.rows, ...g.orphanRows])
      .find((r) => memoryRowKey(r.target) === detailKey);
    const isFile = isFolderFilePath(target.file);
    const loaded = detail !== null && detail.key === detailKey;
    const scopeLabel = scopeTitle(target.scope, target.scopeKey);
    return (
      <div className="flex h-full min-h-0 flex-col">
        <DockSubBar size="sm" className="gap-2">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-ms-1.5"
                  aria-label={S.chat.memoryBack}
                  onClick={() => setMode(memoryNavBack())}
                />
              }
            >
              <ArrowLeftIcon />
            </TooltipTrigger>
            <TooltipContent>{S.chat.memoryBack}</TooltipContent>
          </Tooltip>
          <Hinted hint={scopeLabel}>
            <ScopeGlyph scope={target.scope} />
            <span className="sr-only">{scopeLabel}</span>
          </Hinted>
          {/* A topic's title is a human title in the UI face; a kept file's is a path. */}
          <Truncate
            {...(isFile ? { position: "middle" as const } : {})}
            className={`min-w-0 flex-1 text-sm font-medium ${isFile ? "font-mono" : ""}`}
          >
            {listedRow?.title ?? target.file}
          </Truncate>
          {listedRow && memoryDate(listedRow, locale) !== null && (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {memoryDate(listedRow, locale)}
            </span>
          )}
        </DockSubBar>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-(--dock-gutter) py-3">
          {listedRow?.description !== undefined && (
            <p className="text-xs text-muted-foreground">{listedRow.description}</p>
          )}
          <div ref={detailRef} className="space-y-3">
            {!loaded || (!detail.failed && detail.content === null) ? (
              <Waiting />
            ) : detail.failed ? (
              <p className="text-xs text-muted-foreground">{detail.failure}</p>
            ) : isFile ? (
              <MemoryFileCode file={target.file} code={detail.content ?? ""} />
            ) : (
              <>
                <Markdown className="text-sm">
                  {bodyWithoutFrontmatter(detail.content ?? "")}
                </Markdown>
                {detail.files.length > 0 && (
                  // The files the topic keeps, ruled off below its text: each opens as code.
                  <section className="border-t pt-2">
                    <p className="py-1 text-xs text-muted-foreground">{S.memory.keptFiles}</p>
                    <ul>
                      {detail.files.map((file) => (
                        <li key={file.path}>
                          <Item
                            size="xs"
                            className="-mx-2.5 flex-nowrap gap-3 text-start hover:bg-muted"
                            render={
                              // kit-native: the kit's Item as a button, the way the kit's own examples render one
                              <button
                                type="button"
                                onClick={() =>
                                  setMode({ kind: "detail", target: { ...target, file: file.path } })
                                }
                              />
                            }
                          >
                            <Truncate position="middle" className="min-w-0 flex-1 font-mono text-xs">
                              {file.path}
                            </Truncate>
                            <span className="flex shrink-0 gap-2 text-xs text-muted-foreground">
                              <span>{formatBytes(file.size)}</span>
                              <span>{memoryDate(file, locale)}</span>
                            </span>
                          </Item>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  /** One list row: a topic (with a count of the files it keeps), or a kept file indented under it. */
  const listRow = (row: MemoryListRow, indent: boolean) => (
    <li key={memoryRowKey(row.target)}>
      <Item
        size="xs"
        // Rows run the dock's full width (their hover fill reaches both edges) and keep their
        // words on its gutter; a kept file indents one icon step past it.
        className={`flex-nowrap gap-3 rounded-none border-x-0 px-(--dock-gutter) text-start hover:bg-muted ${indent ? "ps-[calc(var(--dock-gutter)+var(--spacing)*4)]" : ""}`}
        // kit-native: the kit's Item as a button, the way the kit's own examples render one
        render={<button type="button" onClick={() => setMode({ kind: "detail", target: row.target })} />}
      >
        <div className="min-w-0 flex-1">
          <p
            // A topic's title is a human title in the UI face; only a kept file's path is code.
            className={`flex items-center gap-1.5 font-medium ${row.kind === "file" ? "font-mono text-xs" : "text-sm"}`}
          >
            <Truncate className="min-w-0">{row.title}</Truncate>
            {row.changed !== undefined && (
              // What this conversation changed: a pencil, its words on hover and for screen readers.
              <Hinted hint={S.chat.memoryChangedMark}>
                <span className="flex shrink-0 text-info">
                  <PencilLineIcon className="size-3.5" />
                  <span className="sr-only">{S.chat.memoryChangedMark}</span>
                </span>
              </Hinted>
            )}
            {row.fileCount !== undefined && row.fileCount > 0 && (
              <Hinted hint={S.memory.fileCount(row.fileCount)}>
                <span className="flex items-center gap-1 font-sans text-xs font-normal text-muted-foreground">
                  <PaperclipIcon className="size-3.5" />
                  <span aria-hidden="true">{row.fileCount}</span>
                  <span className="sr-only">{S.memory.fileCount(row.fileCount)}</span>
                </span>
              </Hinted>
            )}
          </p>
          {row.description !== undefined && (
            <Truncate className="block text-xs text-muted-foreground">{row.description}</Truncate>
          )}
        </div>
        {memoryDate(row, locale) !== null && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {memoryDate(row, locale)}
          </span>
        )}
      </Item>
    </li>
  );

  // ---- list level ----
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="flex items-center gap-1 px-(--dock-gutter) pb-1 pt-2">
        <span className="min-w-0 flex-1" />
        {onOpenSettings && (
          // Labelled, not a bare glyph: the arrow says the click leaves this panel, the text
          // says where it lands, and nobody has to hover to find that out. `title` repeats the
          // label verbatim rather than expanding on it, so the accessible name matches the
          // visible one. The label fits the shared width's 320px minimum; past that (a larger
          // text size) it truncates instead of pushing the row wider.
          <Button
            variant="ghost"
            size="xs"
            onClick={onOpenSettings}
            // Pulled out by its inset (padding and hairline), so its words end on the gutter with the
            // rows' dates.
            className="-me-[calc(var(--spacing)*2+1px)] min-w-0 text-muted-foreground"
          >
            <SquareArrowOutUpRightIcon />
            {S.chat.openAgentMemory}
          </Button>
        )}
      </div>
      <div ref={listRef}>
        {listPhase === "error" ? (
          <p className="px-(--dock-gutter) py-2 text-xs text-muted-foreground">{listingError}</p>
        ) : listPhase === "waiting" ? (
          <div className="px-(--dock-gutter) py-2">
            <Waiting />
          </div>
        ) : listPhase === "empty" ? (
          <p className="px-(--dock-gutter) py-2 text-xs text-muted-foreground">{S.chat.memoryEmptyAll}</p>
        ) : (
          groups.map((group) =>
            group.rows.length === 0 && group.orphanRows.length === 0 ? null : (
              <div key={`${group.scope} ${group.scopeKey}`} className="pb-2">
                <div className="flex items-center gap-2 px-(--dock-gutter) py-1.5">
                  <ScopeGlyph scope={group.scope} />
                  <GroupTitle title={groupTitle(group)} path={group.workspacePath} />
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {S.memory.itemCount(group.rows.filter((r) => r.kind === "topic").length)}
                  </span>
                </div>
                <ul>{group.rows.map((row) => listRow(row, row.kind === "file"))}</ul>
                {group.orphanRows.length > 0 && (
                  <>
                    <p className="px-(--dock-gutter) pb-1 pt-2 text-xs text-muted-foreground">
                      {S.memory.orphanFiles}
                    </p>
                    <ul>{group.orphanRows.map((row) => listRow(row, false))}</ul>
                  </>
                )}
              </div>
            ),
          )
        )}
      </div>
    </div>
  );
}

/** A scope's mark in the muted ink. */
function ScopeGlyph({ scope }: { scope: "user" | "workspace" }) {
  const Icon = ScopeIcon[scope];
  return <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />;
}

/** A group's title; a Workspace group's full path is one hover away. */
function GroupTitle({ title, path }: { title: string; path: string | undefined }) {
  const text = <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{title}</p>;
  if (path === undefined) return text;
  return (
    <Tooltip>
      <TooltipTrigger render={text} />
      <TooltipContent>{path}</TooltipContent>
    </Tooltip>
  );
}
