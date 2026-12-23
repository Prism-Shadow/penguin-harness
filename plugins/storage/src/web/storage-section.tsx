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
 *   Until a first measurement has ended the cards stand at the height they will have, with quiet
 *   bars where the numbers go, so nothing under them moves when the numbers arrive.
 * - By Project and By folder (storage-breakdown.tsx).
 * - Clean up: a row per review, its name and the line that says its scope or its consequence, each
 *   opening a page of its own (settings-page.ts): Clean up temporary files
 *   (storage-cleanup-dialog.tsx), Clean up old chats and Manage chats (the chats list,
 *   storage-sessions-dialog.tsx, opened archived, idle for a month and all chosen, or with no
 *   filter and nothing chosen).
 *
 * The usage and its polling live in storage-state.ts; this renders it. The last usage and what was
 * opened on the page are kept while the reader is elsewhere (storage-kept.ts).
 */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Skeleton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UsageBar,
  UsageBarLegend,
  UsageBarTrack,
  buttonVariants,
  useSwapAnimation,
} from "@prismshadow/penguin-kit";
import { RefreshCwIcon } from "lucide-react";
import type { KubaiIconComponent } from "kubai-icons-react";
import { BroomSparklesIcon, HistoryIcon, MessageSquareTextIcon } from "kubai-icons-react/line";
import {
  formatDateTime,
  formatRelativeLong,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import { useStore } from "zustand/react";
import type { StorageUsage } from "../types";
import { FolderBreakdown, ProjectBreakdown } from "./storage-breakdown";
import { categorySegments, formatSize, widestSegments } from "./storage-format";
import { useUsageStore } from "./storage-kept";
import { S } from "./strings";
import { useSwapFade } from "./swap-fade";

/** The reviews: their pages' names in the address, and their rows' anchors. */
export type StorageReview = "temporary-files" | "old-chats" | "all-chats";

export function StorageSection({ openSubPage, kept }: SettingsPageProps) {
  const store = useUsageStore(kept);
  const state = useStore(store);

  useEffect(() => {
    void store.getState().load();
    void store.getState().loadSessionKind();
    return () => store.getState().dispose();
  }, [store]);

  const usage = state.usage;
  const load = () => void store.getState().load();
  const refresh = () => void store.getState().refresh();

  // DESIGN.md §Motion, presence: the page fades in where the failure of its first read was. One box
  // holds both, so it stays.
  const view = useRef<HTMLDivElement>(null);
  const failed = usage === null && state.loadError !== null;
  useSwapFade([view], failed);
  if (usage === null) {
    return (
      <div ref={view}>
        {state.loadError !== null ? (
          <LoadFailure reason={state.loadError} onRetry={load} />
        ) : (
          <UsageOverview usage={null} problem={null} refreshing={false} onRefresh={load} />
        )}
      </div>
    );
  }

  const measured = usage.measuredAt !== null;
  // Why there is no number yet. A read that fails says so also while a measurement runs.
  const problem = measured
    ? null
    : state.loadError !== null
      ? S.storage.loadFailed(state.loadError)
      : usage.measuring || state.refreshing
        ? null
        : usage.error !== undefined
          ? S.storage.measureFailed(usage.error)
          : S.storage.unavailable;
  const waiting = !measured && problem === null;

  const reviews: ReadonlyArray<{
    page: StorageReview;
    icon: KubaiIconComponent;
    title: string;
    hint: string;
  }> = [
    {
      page: "temporary-files",
      icon: BroomSparklesIcon,
      title: S.storage.cleanTemp,
      hint: S.storage.cleanTempHint,
    },
    {
      page: "old-chats",
      icon: HistoryIcon,
      title: S.storage.cleanOld,
      hint: S.storage.cleanOldHint,
    },
    {
      page: "all-chats",
      icon: MessageSquareTextIcon,
      title: S.storage.manageSessions,
      hint: S.storage.manageSessionsHint,
    },
  ];

  return (
    <div ref={view} className="flex flex-col gap-6">
      <UsageOverview
        usage={usage}
        problem={problem}
        refreshing={state.refreshing}
        // A measurement that runs already is read again, not started again.
        onRefresh={!measured && usage.measuring ? load : refresh}
      />
      <ProjectBreakdown usage={usage} waiting={waiting} kept={kept} />
      <FolderBreakdown
        usage={usage}
        waiting={waiting}
        kept={kept}
        canReveal={state.canReveal}
        onReveal={(body) => void store.getState().reveal(body)}
      />
      <InsetGroup>
        <InsetGroupLabel>{S.storage.cleanup}</InsetGroupLabel>
        <InsetGroupContent>
          {reviews.map(({ page, title, hint, ...row }) => (
            <Item
              key={page}
              size="sm"
              data-settings-anchor={page}
              className="w-full scroll-mt-6 text-start"
              // The kit's Item as a button, the way the kit's own examples render one
              render={<button type="button" onClick={() => openSubPage(page)} />}
            >
              <ItemMedia variant="icon">
                <row.icon
                  aria-hidden
                  size={18}
                  strokeWidth={1.75 / (18 / 16)}
                  style={{ margin: -1 }}
                  trigger="none"
                />
              </ItemMedia>
              <ItemContent>
                <ItemTitle className="font-normal">{title}</ItemTitle>
                <ItemDescription>{hint}</ItemDescription>
              </ItemContent>
              <ItemActions>
                {/* The whole row is the button; this is where it says so. */}
                <span aria-hidden className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  {S.storage.review}
                </span>
              </ItemActions>
            </Item>
          ))}
        </InsetGroupContent>
      </InsetGroup>
    </div>
  );
}

/** The first read failed: nothing is known of the page, so its reason and a retry stand alone. */
function LoadFailure({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  return (
    <Empty className="min-h-40 border">
      <EmptyHeader>
        <EmptyDescription role="alert">{S.storage.loadFailed(reason)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={onRetry}>
          {S.storage.refresh}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/**
 * The first section: the space used, when it was measured, Refresh, and the bar by category.
 *
 * It keeps its height as the numbers come. The card's width alone says what shares a line: under
 * 36rem the status has its own, under 22rem Refresh too, however wide the figure is. Opened while a measurement runs, the legend keeps the
 * room of every category at its widest size, whatever is found; opened with the numbers there, it
 * takes only what it needs.
 */
function UsageOverview({
  usage,
  problem,
  refreshing,
  onRefresh,
}: {
  /** The last answer; null until the first one, when not even whose numbers they are is known. */
  usage: StorageUsage | null;
  /** Why there is no number, when that can be said. */
  problem: string | null;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const server = usage?.server;
  const measured = usage !== null && usage.measuredAt !== null;
  const waiting = !measured && problem === null;
  // Decided once, by the first answer: null until then.
  const [keepsRoom, setKeepsRoom] = useState<boolean | null>(null);
  if (usage !== null && keepsRoom === null) setKeepsRoom(!measured || usage.measuring);
  return (
    <InsetGroup aria-busy={waiting || undefined}>
      <InsetGroupLabel>
        {usage === null ? (
          <Skeleton aria-hidden className="inline-block h-4 w-20 align-middle" />
        ) : server !== undefined ? (
          S.storage.thisServer
        ) : (
          S.storage.myProjects
        )}
      </InsetGroupLabel>
      <InsetGroupContent>
        <div className="flex flex-col gap-3 px-4 py-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @xl:grid-cols-[auto_minmax(0,1fr)_auto]">
            {measured ? (
              <p className="text-2xl font-semibold tabular-nums">
                {S.storage.used(formatSize(server?.bytes ?? usage.bytes))}
              </p>
            ) : (
              <div aria-hidden className="flex h-[1lh] items-center text-2xl">
                {waiting && <Skeleton className="h-6 w-32" />}
              </div>
            )}
            <div className="flex min-h-5 items-center text-sm @max-xl:order-last @max-xl:col-span-2">
              {waiting ? (
                <Measuring label={S.storage.firstMeasurement} />
              ) : (
                measured && <MeasureStatus usage={usage} />
              )}
            </div>
            <Button
              size="sm"
              variant="outline"
              className="@max-[22rem]:order-last @max-[22rem]:col-span-2 @max-[22rem]:justify-self-start"
              disabled={waiting || refreshing || (measured && usage.measuring)}
              onClick={onRefresh}
            >
              <RefreshCwIcon data-icon="inline-start" />
              {S.storage.refresh}
            </Button>
          </div>
          <div className="grid grid-cols-1 *:[grid-area:1/1]">
            {keepsRoom !== false && (
              <UsageBar
                aria-hidden
                inert
                className="invisible"
                items={widestSegments()}
                label={S.storage.usageLabel}
              >
                <UsageBarTrack />
                <UsageBarLegend />
              </UsageBar>
            )}
            {measured ? (
              <UsageBar
                items={categorySegments(server?.categories ?? usage.categories)}
                label={S.storage.usageLabel}
              >
                <UsageBarTrack />
                <UsageBarLegend />
              </UsageBar>
            ) : problem !== null ? (
              <p role="alert" className="min-w-0 text-sm wrap-anywhere text-muted-foreground">
                {problem}
              </p>
            ) : (
              <div aria-hidden className="flex flex-col gap-3">
                <Skeleton className="h-2.5 w-full rounded-full" />
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {["w-24", "w-28", "w-20", "w-24", "w-16"].map((width, i) => (
                    <Skeleton key={i} className={`h-4 ${width}`} />
                  ))}
                </div>
              </div>
            )}
          </div>
          {measured && usage.error !== undefined && (
            <p className="text-sm wrap-anywhere text-muted-foreground">
              {S.storage.measureFailed(usage.error)}
            </p>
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
  if (usage.measuring) return <Measuring label={S.storage.measuring} />;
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

/** A measurement is running: the spinner that says so and its words. */
function Measuring({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <Spinner aria-label={label} />
      <span aria-hidden>{label}</span>
    </span>
  );
}
