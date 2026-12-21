/**
 * Settings › Personal › Storage: what the data root holds, and the cleanup of what can be
 * regenerated. A member sees the Projects they can open; an admin (the answer carries `server`)
 * the whole data root. Inset groups, a heading over each card, top to bottom:
 *
 * - This server (My Projects for a member): the space used in a large figure and beside it when
 *   it was measured (the exact time in its tooltip) — or, while a measurement runs, a spinner and
 *   "Measuring…" with the numbers before it left in place — Refresh at the heading's end, and under
 *   the figure the kit's UsageBar by category with its legend of sizes. Why the last measurement failed, when it did, is one
 *   muted line.
 * - By Project and By folder (storage-breakdown.tsx).
 * - Clean up: an Item per action, its title, the line that says its scope or its consequence,
 *   and its button — Clean up
 *   temporary files (the review, storage-cleanup-dialog.tsx), Clean up old chats and
 *   Manage chats (the chats list, storage-sessions-dialog.tsx, opened archived, idle for a month
 *   and all chosen, or with no filter and nothing chosen), and Archived chats, which switches the
 *   Settings dialog to that page (`openPage`, which the dialog hands its contributed pages).
 *
 * A review takes the page's place in the pane and its trail leads back: the page comes back
 * scrolled where it was left, with focus on the button that opened the review.
 *
 * The usage and its polling live in storage-state.ts; this renders it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UsageBar,
  UsageBarLegend,
  UsageBarTrack,
  useSwapAnimation,
} from "@prismshadow/penguin-kit";
import { RefreshCwIcon } from "lucide-react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  ArchiveIcon,
  BroomSparklesIcon,
  HistoryIcon,
  MessageSquareTextIcon,
} from "kubai-icons-react/line";
import {
  formatDateTime,
  formatRelativeLong,
  toastApiError,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import { useStore } from "zustand/react";
import type { StorageUsage } from "../types";
import { FolderBreakdown, ProjectBreakdown } from "./storage-breakdown";
import { StorageCleanupFlow } from "./storage-cleanup-dialog";
import { categorySegments, formatSize } from "./storage-format";
import { StorageSessionsFlow } from "./storage-sessions-dialog";
import { createStorageStore, type StorageStore } from "./storage-state";
import { S } from "./strings";
import { useSwapFade } from "./swap-fade";

/** The review that has the pane: the cleanup review, or the chats list in one of its two presets. */
type StorageFlow = "temp" | "old" | "all";

/** The nearest box that scrolls an element: the Settings dialog's pane, where the page is in one. */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node !== null; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

export function StorageSection({ openPage }: SettingsPageProps) {
  const [store] = useState<StorageStore>(() =>
    createStorageStore((reason, err) =>
      toastApiError(err, { text: S.storage.actionFailed(reason) }),
    ),
  );
  const state = useStore(store);
  const [flow, setFlow] = useState<StorageFlow | null>(null);
  /** The page's root, hidden while a review has the pane. */
  const root = useRef<HTMLDivElement>(null);
  /** Where the page was left for a review: its scroll offset, and the review it opened. */
  const left = useRef<{ top: number; flow: StorageFlow } | null>(null);

  /** Opens a review; the page's offset is read now, while the page is still what is laid out. */
  const openFlow = (next: StorageFlow) => {
    left.current = { top: scrollerOf(root.current)?.scrollTop ?? 0, flow: next };
    setFlow(next);
  };

  // A review starts at its top; the page comes back where it was, focus on the button that left it.
  useLayoutEffect(() => {
    const scroller = scrollerOf(root.current);
    if (flow !== null) {
      if (scroller !== null) scroller.scrollTop = 0;
      return;
    }
    const from = left.current;
    left.current = null;
    if (from === null) return;
    if (scroller !== null) scroller.scrollTop = from.top;
    root.current
      ?.querySelector<HTMLElement>(`[data-storage-action="${from.flow}"]`)
      ?.focus({ preventScroll: true });
  }, [flow]);

  useEffect(() => {
    void store.getState().load();
    void store.getState().loadSessionKind();
    return () => store.getState().dispose();
  }, [store]);

  const usage = state.usage;
  const load = () => void store.getState().load();
  const refresh = () => void store.getState().refresh();

  // DESIGN.md §Motion, presence: what replaces the first measurement, and a review taking the pane
  // or giving it back, fades in where the old view was. One box holds every view, so it stays.
  const view = useRef<HTMLDivElement>(null);
  useSwapFade(
    [view],
    usage === null
      ? state.loadError
        ? "load-failed"
        : "loading"
      : (flow ?? (usage.measuredAt === null ? "measuring" : "page")),
  );
  if (usage === null) {
    return (
      <div ref={view}>
        <FirstMeasurement
          error={state.loadError && S.storage.loadFailed(state.loadError)}
          onRetry={load}
        />
      </div>
    );
  }

  const actions: ReadonlyArray<{
    key: string;
    icon: KubaiIconComponent;
    title: string;
    hint?: string;
    label: string;
    run: () => void;
  }> = [
    {
      key: "temp",
      icon: BroomSparklesIcon,
      title: S.storage.cleanTemp,
      hint: S.storage.cleanTempHint,
      label: S.storage.review,
      run: () => openFlow("temp"),
    },
    {
      key: "old",
      icon: HistoryIcon,
      title: S.storage.cleanOld,
      hint: S.storage.cleanOldHint,
      label: S.storage.review,
      run: () => openFlow("old"),
    },
    {
      key: "all",
      icon: MessageSquareTextIcon,
      title: S.storage.manageSessions,
      hint: S.storage.manageSessionsHint,
      label: S.storage.review,
      run: () => openFlow("all"),
    },
    {
      key: "archived",
      icon: ArchiveIcon,
      title: S.storage.archived,
      label: S.storage.open,
      run: () => openPage("archived"),
    },
  ];

  return (
    // While a review has the pane it fills the pane's height; the page itself runs its own length.
    <div ref={view} className={flow !== null ? "h-full min-h-0" : undefined}>
      {flow !== null && (
        <div className="h-full min-h-0">
          {flow === "temp" ? (
            <StorageCleanupFlow
              onClose={() => setFlow(null)}
              // The server measures again what the cleanup touched: read it, and follow the measuring.
              onDone={() => void store.getState().load()}
            />
          ) : (
            <StorageSessionsFlow
              preset={flow}
              usage={usage}
              onClose={() => setFlow(null)}
              // Deleting a chat does not move the measurement by itself: ask for a new one.
              onDeleted={() => void store.getState().refresh()}
            />
          )}
        </div>
      )}
      {/* The page stays mounted under a review, hidden, so what was opened on it is still open. */}
      <div ref={root} hidden={flow !== null} className="flex flex-col gap-6">
        {usage.measuredAt === null ? (
          <FirstMeasurement
            error={
              state.loadError
                ? S.storage.loadFailed(state.loadError)
                : usage.measuring || state.refreshing
                  ? null
                  : usage.error
                    ? S.storage.measureFailed(usage.error)
                    : S.storage.unavailable
            }
            onRetry={usage.measuring ? load : refresh}
          />
        ) : (
          <>
            <UsageOverview usage={usage} refreshing={state.refreshing} onRefresh={refresh} />
            <ProjectBreakdown usage={usage} />
            <FolderBreakdown
              usage={usage}
              canReveal={state.canReveal}
              onReveal={(body) => void store.getState().reveal(body)}
            />
          </>
        )}
        <InsetGroup>
          <InsetGroupLabel>{S.storage.cleanup}</InsetGroupLabel>
          <InsetGroupContent>
            {actions.map((action) => (
              <Item key={action.key} size="sm">
                <ItemMedia variant="icon">
                  <action.icon
                    aria-hidden
                    size={18}
                    strokeWidth={1.75 / (18 / 16)}
                    style={{ margin: -1 }}
                    trigger="none"
                  />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="font-normal">{action.title}</ItemTitle>
                  {action.hint !== undefined && <ItemDescription>{action.hint}</ItemDescription>}
                </ItemContent>
                <ItemActions>
                  <Button
                    size="sm"
                    variant="outline"
                    data-storage-action={action.key}
                    onClick={action.run}
                  >
                    {action.label}
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </InsetGroupContent>
        </InsetGroup>
      </div>
    </div>
  );
}

/** Keep unmeasured totals, folders and charts out of both the screen and its accessibility tree. */
function FirstMeasurement({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <Empty className="min-h-40 border">
      {error === null ? (
        <EmptyHeader>
          <EmptyTitle className="flex items-center gap-2">
            <Spinner aria-label={S.storage.firstMeasurement} />
            <span aria-hidden>{S.storage.firstMeasurement}</span>
          </EmptyTitle>
        </EmptyHeader>
      ) : (
        <>
          <EmptyHeader>
            <EmptyDescription role="alert">{error}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" onClick={onRetry}>
              {S.storage.refresh}
            </Button>
          </EmptyContent>
        </>
      )}
    </Empty>
  );
}

/** The first section: the space used, when it was measured, Refresh, and the bar by category. */
function UsageOverview({
  usage,
  refreshing,
  onRefresh,
}: {
  usage: StorageUsage;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const server = usage.server;
  const bytes = server?.bytes ?? usage.bytes;
  const categories = server?.categories ?? usage.categories;
  return (
    <InsetGroup>
      <InsetGroupLabel>
        {server !== undefined ? S.storage.thisServer : S.storage.myProjects}
      </InsetGroupLabel>
      <InsetGroupContent>
        <div className="flex flex-col gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-2xl font-semibold tabular-nums">
              {S.storage.used(formatSize(bytes))}
            </p>
            <MeasureStatus usage={usage} />
            <Button
              size="sm"
              variant="outline"
              className="ms-auto"
              disabled={refreshing || usage.measuring}
              onClick={onRefresh}
            >
              <RefreshCwIcon data-icon="inline-start" />
              {S.storage.refresh}
            </Button>
          </div>
          <UsageBar items={categorySegments(categories)} label={S.storage.usageLabel}>
            <UsageBarTrack />
            <UsageBarLegend />
          </UsageBar>
          {usage.error !== undefined && (
            <p className="text-sm text-muted-foreground">{S.storage.measureFailed(usage.error)}</p>
          )}
        </div>
      </InsetGroupContent>
    </InsetGroup>
  );
}

/**
 * When the numbers were measured, or that a measurement is running: one cell, where the spinner
 * and the time cross-fade as a measurement starts and ends.
 */
function MeasureStatus({ usage }: { usage: StorageUsage }) {
  const cell = useRef<HTMLSpanElement>(null);
  useSwapAnimation(cell, usage.measuring);
  return (
    <span ref={cell} className="inline-flex items-baseline">
      <MeasureStatusBody usage={usage} />
    </span>
  );
}

function MeasureStatusBody({ usage }: { usage: StorageUsage }) {
  if (usage.measuring) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <Spinner aria-label={S.storage.measuring} />
        <span aria-hidden>{S.storage.measuring}</span>
      </span>
    );
  }
  if (usage.measuredAt === null) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="text-sm whitespace-nowrap text-muted-foreground" />}>
        {S.storage.measuredAt(formatRelativeLong(usage.measuredAt))}
      </TooltipTrigger>
      <TooltipContent>{formatDateTime(usage.measuredAt)}</TooltipContent>
    </Tooltip>
  );
}
