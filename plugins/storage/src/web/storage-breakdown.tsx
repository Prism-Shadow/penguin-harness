/**
 * The Storage page's two breakdowns (Settings › Storage):
 *
 * - By Project: one row per Project — its name, a thin usage bar by category and its size —
 *   largest first, each opening onto its Agents in rows of the same shape and type, one step in
 *   and muted. The chevron of a row that opens sits in a gutter every row keeps, so all the names
 *   of a level start at one edge. On a phone the
 *   name and the size share the first line and the bar takes the second, so a name is never
 *   squeezed by the bar. Every bar in the
 *   section is drawn on one scale, the largest Project's, so the rows compare at a glance. An
 *   admin also gets one muted row for the Projects of other users: how many and their size,
 *   never their names, and nothing to open.
 * - By folder: the data root for an admin, each Project's folder for a member — the path in the
 *   code face on one line, cut in the middle so its last folder always shows (the whole path is in
 *   the DOM and its title, and a copy button takes it), a copy button, the size, and in
 *   the desktop shell's own window a button that shows the folder in the file manager. An admin
 *   also gets a row that opens onto the data root's top-level entries that are not Projects,
 *   largest first.
 *
 * Until a first measurement has ended the server knows the Projects and not their sizes. Each row
 * then stands in its place with quiet bars for its name, its bar and its size: the order comes with
 * the sizes, so a name shown sooner would jump. With no size on its way (`waiting` is off: a read or
 * the measurement failed) the names and paths stand there without one, in rows of the same height.
 */
import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CopyButton,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  Button,
  UsageBar,
} from "@prismshadow/penguin-kit";
import { ChevronRightIcon, FolderOpenIcon } from "lucide-react";
import type { SettingsPageProps } from "@prismshadow/penguin-web-plugin";
import type { StorageRevealRequest, StorageServerEntry, StorageUsage } from "../types";
import { categorySegments, formatSize } from "./storage-format";
import { useKeptState } from "./storage-kept";
import { S } from "./strings";

/**
 * A breakdown row's columns. In a card of 28rem or more: the name, the bar and the size on one line, the name
 * keeping a floor. Below it: the name and the size on the first line, the bar under them.
 */
const ROW =
  "grid min-h-8 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm @max-md:py-1.5 @md:grid-cols-[minmax(8rem,1fr)_minmax(4rem,10rem)_4.5rem]";
/** The bar's cell: its own line on a phone, the middle column in a wider card. */
const BAR = "order-last col-span-2 @md:order-none @md:col-span-1";
const SIZE = "text-end tabular-nums";
/**
 * A name's cell: the chevron's gutter, then the name. A row that does not open keeps the gutter
 * empty, one pixel in: the width of the edge a row that opens has as a button.
 */
const NAME = "ms-px flex min-w-0 items-center gap-2";
const GUTTER = "size-4 shrink-0";
/** A name that does not open is as tall as the button of one that does, so the rows are one height. */
const TALL = "min-h-8";
/** A row one level in: the gutter and the name move one step. */
const CHILD = "ps-4";

/** The name of a row that does not open, behind the empty gutter. */
function RowName({ children, className }: { children: string; className?: string }) {
  return (
    <span className={className === undefined ? NAME : `${NAME} ${className}`}>
      <span aria-hidden className={GUTTER} />
      <Truncate className="min-w-0">{children}</Truncate>
    </span>
  );
}

/** A row whose size is on its way: bars where the name, the bar and the size will be. */
function RowSkeleton() {
  return (
    <div aria-hidden className={ROW}>
      <span className={`${NAME} ${TALL}`}>
        <span className={GUTTER} />
        <Skeleton className="h-4 w-28 max-w-full" />
      </span>
      <Skeleton className={`h-1.5 rounded-full ${BAR}`} />
      <SizeSkeleton />
    </div>
  );
}

/** Where a size will be, at the end of its cell. */
const SizeSkeleton = () => <Skeleton aria-hidden className="ms-auto h-4 w-12" />;

/**
 * The name of a row that opens: the kit's Collapsible trigger as a ghost Button in the row's own
 * type (14px, regular, ink), its chevron in the gutter. The button's padding is pulled back, so
 * its name starts where a plain row's does and its fill reaches past it on both sides.
 */
function RowTrigger({ children }: { children: ReactNode }) {
  return (
    <CollapsibleTrigger
      render={
        <Button
          variant="ghost"
          className="group/row -mx-2 max-w-[calc(100%+var(--spacing)*4)] min-w-0 justify-start gap-2 justify-self-start px-2 font-normal"
        />
      }
    >
      <ChevronRightIcon
        aria-hidden
        className="motion-chevron text-muted-foreground group-data-panel-open/row:rotate-90 rtl:-scale-x-100"
      />
      {children}
    </CollapsibleTrigger>
  );
}

/** Largest first, then by name, so rows of one size keep their place across reads. */
const bySize = <T extends { bytes: number; name: string }>(a: T, b: T) =>
  b.bytes - a.bytes || a.name.localeCompare(b.name);

export function ProjectBreakdown({
  usage,
  waiting,
  kept,
}: {
  usage: StorageUsage;
  /** The first sizes are on their way. */
  waiting: boolean;
  kept: SettingsPageProps["kept"];
}) {
  const [open, setOpen] = useKeptState<ReadonlySet<string>>(kept, "open-projects", new Set());
  const toggle = (projectId: string) => (now: boolean) => {
    const next = new Set(open);
    if (now) next.add(projectId);
    else next.delete(projectId);
    setOpen(next);
  };
  const measured = usage.measuredAt !== null;
  const projects = [...usage.projects].sort(bySize);
  const others = usage.server?.otherProjects;
  const scale = Math.max(0, ...projects.map((p) => p.bytes));
  return (
    <InsetGroup>
      <InsetGroupLabel>{S.storage.byProject}</InsetGroupLabel>
      <InsetGroupContent>
        <div className="flex flex-col px-4 py-2">
          {projects.length === 0 && (others?.count ?? 0) === 0 && (
            <p className="py-2 text-sm text-muted-foreground">{S.storage.noProjects}</p>
          )}
          {projects.map((project) => {
            if (waiting) return <RowSkeleton key={project.projectId} />;
            const bar = measured ? (
              <UsageBar
                items={categorySegments(project.categories)}
                size="sm"
                max={scale}
                label={project.name}
                className={BAR}
              />
            ) : (
              <span aria-hidden className={`h-1.5 ${BAR}`} />
            );
            const size = <span className={SIZE}>{measured && formatSize(project.bytes)}</span>;
            if (project.agents.length === 0) {
              return (
                <div key={project.projectId} className={ROW}>
                  <RowName className={TALL}>{project.name}</RowName>
                  {bar}
                  {size}
                </div>
              );
            }
            return (
              <Collapsible
                key={project.projectId}
                open={open.has(project.projectId)}
                onOpenChange={toggle(project.projectId)}
              >
                <div className={ROW}>
                  <RowTrigger>
                    <Truncate className="min-w-0">{project.name}</Truncate>
                  </RowTrigger>
                  {bar}
                  {size}
                </div>
                <CollapsibleContent>
                  {[...project.agents].sort(bySize).map((agent) => (
                    <div key={agent.agentId} className={`${ROW} text-muted-foreground`}>
                      <RowName className={CHILD}>{agent.name}</RowName>
                      <UsageBar
                        items={categorySegments(agent.categories)}
                        size="sm"
                        max={scale}
                        label={agent.name}
                        className={BAR}
                      />
                      <span className={SIZE}>{formatSize(agent.bytes)}</span>
                    </div>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            );
          })}
          {others !== undefined && others.count > 0 && (
            <div className={ROW}>
              <RowName className="@md:col-span-2">{S.storage.otherProjects(others.count)}</RowName>
              {waiting ? (
                <SizeSkeleton />
              ) : (
                <span className={SIZE}>{measured && formatSize(others.bytes)}</span>
              )}
            </div>
          )}
        </div>
      </InsetGroupContent>
    </InsetGroup>
  );
}

export function FolderBreakdown({
  usage,
  waiting,
  kept,
  canReveal,
  onReveal,
}: {
  usage: StorageUsage;
  /** The first sizes are on their way. */
  waiting: boolean;
  kept: SettingsPageProps["kept"];
  /** The page is in the desktop shell's own window, whose file manager can show a folder. */
  canReveal: boolean;
  onReveal: (body: StorageRevealRequest) => void;
}) {
  const measured = usage.measuredAt !== null;
  const server = usage.server;
  const folders: { key: string; path: string; bytes: number; reveal: StorageRevealRequest }[] =
    server !== undefined
      ? [{ key: "root", path: server.root, bytes: server.bytes, reveal: {} }]
      : [...usage.projects].sort(bySize).map((project) => ({
          key: project.projectId,
          path: project.path,
          bytes: project.bytes,
          reveal: { projectId: project.projectId },
        }));
  // One folder has its place already; several take theirs by size.
  const ordered = !waiting || folders.length === 1;
  return (
    <InsetGroup>
      <InsetGroupLabel>{S.storage.byFolder}</InsetGroupLabel>
      <InsetGroupContent>
        {folders.map((folder) => (
          <Item key={folder.key} size="xs">
            <ItemContent className="min-w-0">
              {ordered ? (
                <Truncate position="middle" className="min-w-0 font-mono text-sm">
                  {folder.path}
                </Truncate>
              ) : (
                <div aria-hidden className="flex h-lh items-center font-mono text-sm">
                  <Skeleton className="h-4 w-56 max-w-full" />
                </div>
              )}
            </ItemContent>
            <ItemActions>
              <CopyButton
                value={folder.path}
                aria-label={S.storage.copyPath}
                className={ordered ? undefined : "invisible"}
              />
              <span className="flex w-18 justify-end text-sm tabular-nums">
                {waiting ? <SizeSkeleton /> : measured && formatSize(folder.bytes)}
              </span>
              {canReveal && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={S.storage.reveal}
                        className={ordered ? undefined : "invisible"}
                        onClick={() => onReveal(folder.reveal)}
                      />
                    }
                  >
                    <FolderOpenIcon />
                  </TooltipTrigger>
                  <TooltipContent>{S.storage.reveal}</TooltipContent>
                </Tooltip>
              )}
            </ItemActions>
          </Item>
        ))}
        {server !== undefined && (!measured || server.entries.length > 0) && (
          <div className="px-4 py-2">
            {measured ? (
              <ServerFiles entries={server.entries} kept={kept} />
            ) : waiting ? (
              <div aria-hidden className={`${NAME} min-h-8`}>
                <span className={GUTTER} />
                <Skeleton className="h-4 w-32" />
              </div>
            ) : (
              <div className="flex text-sm">
                <RowName className={TALL}>{S.storage.serverFiles}</RowName>
              </div>
            )}
          </div>
        )}
      </InsetGroupContent>
    </InsetGroup>
  );
}

/** An admin's row that opens onto the data root's top-level entries that are not Projects. */
function ServerFiles({
  entries,
  kept,
}: {
  entries: readonly StorageServerEntry[];
  kept: SettingsPageProps["kept"];
}) {
  const [open, setOpen] = useKeptState(kept, "open-server-files", false);
  const sorted = [...entries].sort(bySize);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex min-h-8 items-center text-sm">
        <RowTrigger>
          {S.storage.serverFiles}
          <span className="text-muted-foreground tabular-nums">
            {S.storage.count(sorted.length)}
          </span>
        </RowTrigger>
      </div>
      <CollapsibleContent>
        <ul className="flex flex-col text-sm text-muted-foreground">
          {sorted.map((entry) => (
            <li key={entry.name} className="flex min-h-8 min-w-0 items-center gap-3">
              <RowName className={`${CHILD} flex-1 font-mono`}>{entry.name}</RowName>
              <span className="shrink-0 tabular-nums">{formatSize(entry.bytes)}</span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
