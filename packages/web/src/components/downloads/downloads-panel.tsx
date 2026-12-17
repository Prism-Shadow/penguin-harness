/**
 * The download window bound to the app's download list (lib/downloads/): a small kit Card
 * floating in the bottom-right corner column (web-app/corner-stack.tsx), over the page and clear
 * of the composer, never taking room from the page. It is there while someone is signed in, the
 * list has rows and the window is open: every new download opens it, the close cross hides it
 * until the next one, and the account menu's Downloads row and the command palette bring it back
 * while the list has rows. Each row's actions follow where it stands — Cancel while it moves or
 * waits; Retry once it stopped short; Open (and, in the desktop shell, Show in folder) once it
 * landed; Remove once it is over.
 *
 * The header is the title, then how many are under way in the muted ink, on one line (both inside
 * the one heading, so it reads "Downloads 2 active, 1 waiting"), then Clear finished (only when
 * there are finished rows) and the close cross. Under it, one kit Item per download: a leading
 * mark whose tone says where it stands (the words say it too), the name on one line, a running
 * row's thin bar with its speed and amount, any other row's plain words, and the row's actions as
 * icon buttons named by their tooltips. When the newest download changes, the list scrolls it
 * into view — only the list, and the keyboard focus stays where it was.
 */
import { useId, useLayoutEffect, useMemo, useRef } from "react";
import {
  ArrowDownToLineIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  FileIcon,
  FolderOpenIcon,
  HourglassIcon,
  ListXIcon,
  RotateCwIcon,
  Trash2Icon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  Card,
  CardAction,
  CardHeader,
  CardTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Progress,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  cn,
} from "@prismshadow/penguin-kit";
import type { PaletteAction } from "@prismshadow/penguin-ui";
import { downloads, downloadsStore, useDownloads } from "../../lib/downloads";
import type { DownloadItem } from "../../lib/downloads";
import { FINISHED } from "../../lib/downloads/download-store";
import { amountWords, phaseOf, statusWords } from "../../lib/downloads/download-words";
import type { DownloadPhase } from "../../lib/downloads/download-words";
import { usePaletteActions } from "../../lib/palette-actions";
import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";

export interface DownloadRowAction {
  /** A stable key within the row (`cancel`, `retry`, `open` …). */
  id: string;
  icon: LucideIcon;
  /** The accessible name and the tooltip. */
  label: string;
  onClick: () => void;
}

export interface DownloadRowView {
  id: string;
  name: string;
  phase: DownloadPhase;
  /** A running row's speed and time left; the state's words for any other. */
  status: string;
  /** A running row's amount ("3.2 / 9.6 MB"), padded to one width; null before anything counts. */
  amount: string | null;
  /** A running row's progress, with `max`; omitted while the total is unknown (indeterminate). */
  value?: number;
  max?: number;
  actions: readonly DownloadRowAction[];
}

function actionsOf(item: DownloadItem): DownloadRowAction[] {
  const actions: DownloadRowAction[] = [];
  if (item.state === "running" || item.state === "waiting") {
    actions.push({
      id: "cancel",
      icon: XIcon,
      label: S.downloads.cancel,
      onClick: () => downloads.cancel(item.id),
    });
  }
  if (item.state === "failed" || item.state === "cancelled" || item.state === "interrupted") {
    actions.push({
      id: "retry",
      icon: RotateCwIcon,
      label: S.downloads.retry,
      onClick: () => void downloads.retry(item.id),
    });
  }
  if (item.state === "done" && item.openable) {
    actions.push({
      id: "open",
      icon: ExternalLinkIcon,
      label: S.downloads.open,
      onClick: () => void downloads.open(item.id),
    });
  }
  if (item.state === "done" && item.revealable) {
    actions.push({
      id: "show",
      icon: FolderOpenIcon,
      label: S.downloads.showInFolder,
      onClick: () => downloads.reveal(item.id),
    });
  }
  if (FINISHED.has(item.state)) {
    actions.push({
      id: "remove",
      icon: Trash2Icon,
      label: S.downloads.remove,
      onClick: () => downloads.remove(item.id),
    });
  }
  return actions;
}

export function rowView(item: DownloadItem): DownloadRowView {
  return {
    id: item.id,
    name: item.name,
    phase: phaseOf(item),
    status: statusWords(item),
    amount: item.state === "running" ? amountWords(item) : null,
    ...(item.state === "running" && item.total !== null && item.total > 0
      ? { value: item.received, max: item.total }
      : {}),
    actions: actionsOf(item),
  };
}

const NO_ACTIONS: readonly PaletteAction[] = [];

/** Opens the panel again after it was closed (the account menu's row, the palette). */
export const showDownloads = (): void => downloadsStore.setState({ visible: true });

/** Whether the list has rows: the condition for every way back to a closed panel. */
export function useDownloadsListed(): boolean {
  return useDownloads((s) => s.items.length > 0);
}

/** Whether the panel is on screen: someone signed in, rows in the list, and the panel open. */
export function useDownloadsPanelShown(): boolean {
  const { user } = useAuth();
  const listed = useDownloadsListed();
  const visible = useDownloads((s) => s.visible);
  return user !== null && listed && visible;
}

/** The command palette's way back to a closed panel, offered while the list has rows. */
export function useDownloadsPalette(): void {
  const { user } = useAuth();
  const listed = useDownloadsListed();
  const palette = useMemo<readonly PaletteAction[]>(
    () =>
      listed
        ? [
            {
              id: "downloads.show",
              label: S.downloads.showPanel,
              keywords: ["downloads"],
              run: showDownloads,
            },
          ]
        : NO_ACTIONS,
    [listed],
  );
  usePaletteActions(user ? palette : NO_ACTIONS);
}

/** Each phase's leading mark: its icon and its tone (the row's words carry the state too). */
const MARK: Readonly<Record<DownloadPhase, { icon: LucideIcon; tone: string }>> = {
  running: { icon: ArrowDownToLineIcon, tone: "text-success" },
  waiting: { icon: HourglassIcon, tone: "text-warning" },
  done: { icon: FileIcon, tone: "text-muted-foreground" },
  failed: { icon: CircleAlertIcon, tone: "text-destructive" },
  stopped: { icon: FileIcon, tone: "text-muted-foreground" },
};

/** An icon-only button named by its tooltip. */
function IconAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick} />}
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function DownloadRow({ row }: { row: DownloadRowView }) {
  const mark = MARK[row.phase];
  const Mark = mark.icon;
  const determinate = row.value !== undefined && row.max !== undefined && row.max > 0;
  return (
    <Item
      size="xs"
      data-download={row.phase}
      data-download-id={row.id}
      className="flex-nowrap items-start px-3 py-2"
    >
      <ItemMedia variant="icon" className={cn("mt-0.5", mark.tone)} aria-hidden="true">
        <Mark />
      </ItemMedia>
      <ItemContent className="gap-1">
        <ItemTitle className="w-full font-normal">{row.name}</ItemTitle>
        {row.phase === "running" ? (
          <>
            <Progress
              aria-label={row.name}
              value={determinate ? row.value! : null}
              max={determinate ? row.max! : 100}
              className="gap-0"
            />
            <p className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
              <Truncate className="min-w-0 tabular-nums">{row.status}</Truncate>
              {row.amount !== null && (
                // Figure spaces pad the done figure; `whitespace-pre` keeps them.
                <span className="shrink-0 whitespace-pre tabular-nums">{row.amount}</span>
              )}
            </p>
          </>
        ) : (
          <p className="break-words text-xs text-muted-foreground">{row.status}</p>
        )}
      </ItemContent>
      {row.actions.length > 0 && (
        <ItemActions className="gap-1">
          {row.actions.map((action) => (
            <IconAction
              key={action.id}
              icon={action.icon}
              label={action.label}
              onClick={action.onClick}
            />
          ))}
        </ItemActions>
      )}
    </Item>
  );
}

/** Scrolls `scroller` so the row with this id is whole in view, moving the scroller alone. */
function revealRow(scroller: HTMLElement, id: string): void {
  const row = Array.from(scroller.querySelectorAll<HTMLElement>("[data-download-id]")).find(
    (child) => child.dataset.downloadId === id,
  );
  if (row === undefined) return;
  const view = scroller.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  if (box.top < view.top) scroller.scrollTop -= view.top - box.top;
  else if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom;
}

/** The panel itself, for the caller that decided it is shown (useDownloadsPanelShown). */
export function DownloadsPanel() {
  const items = useDownloads((s) => s.items);
  const latest = useDownloads((s) => s.latest);
  const running = items.filter((item) => item.state === "running").length;
  const waiting = items.filter((item) => item.state === "waiting").length;
  const anyFinished = items.some((item) => FINISHED.has(item.state));
  const counts = running + waiting > 0 ? S.downloads.counts(running, waiting) : null;
  const listRef = useRef<HTMLDivElement>(null);
  const headingId = useId();
  useLayoutEffect(() => {
    if (latest !== null && listRef.current !== null) revealRow(listRef.current, latest);
  }, [latest]);
  return (
    <Card
      size="sm"
      role="region"
      aria-labelledby={headingId}
      data-download-panel=""
      className={cn(
        "pointer-events-auto min-h-0 w-full gap-0 bg-popover py-0 text-popover-foreground shadow-8 sm:w-80",
        "max-h-[min(40dvh,14rem)] sm:max-h-[40dvh]",
        "transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) starting:opacity-0",
      )}
    >
      <CardHeader className="min-h-10 items-center border-b py-1.5 pe-1.5">
        <CardTitle>
          <h2
            id={headingId}
            className="flex min-w-0 items-baseline gap-1.5 text-sm font-medium whitespace-nowrap"
          >
            <span className="shrink-0">{S.downloads.title}</span>
            {counts !== null && (
              <>
                {" "}
                <Truncate className="min-w-0 text-xs font-normal text-muted-foreground tabular-nums">
                  {counts}
                </Truncate>
              </>
            )}
          </h2>
        </CardTitle>
        <CardAction className="gap-1">
          {anyFinished && (
            <IconAction
              icon={ListXIcon}
              label={S.downloads.clearFinished}
              onClick={downloads.clearFinished}
            />
          )}
          <IconAction
            icon={XIcon}
            label={S.downloads.close}
            onClick={() => downloadsStore.setState({ visible: false })}
          />
        </CardAction>
      </CardHeader>
      {items.length > 0 && (
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <ItemGroup aria-label={S.downloads.list} className="gap-0 divide-y">
            {items.map((item) => (
              <DownloadRow key={item.id} row={rowView(item)} />
            ))}
          </ItemGroup>
        </div>
      )}
    </Card>
  );
}
