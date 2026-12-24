/**
 * Settings › Storage & backup, the storage plugin's part: what the data takes, and making room. A
 * member sees the Projects they can open; an admin (the answer carries `server`) the whole data root.
 *
 * - The space used in a large figure, beside it when it was measured (the exact time in its tooltip)
 *   — or, while a measurement runs, a spinner and "Measuring…" with the numbers before it left in
 *   place — and Measure again; under them the kit's UsageBar, a colour of its own for each kind of
 *   data, with its legend of sizes. Why the last measurement failed, when it did, is one muted line.
 *   Until a first measurement has ended the card stands at the height it will have, with quiet bars
 *   where the numbers go, so nothing under it moves when the numbers arrive.
 * - Free up space: caches and temporary files, the chats, and the archived chats, with what the
 *   first two can give back in room kept for it. Each opens a page of its own: the reviews of
 *   settings-page.ts, and the app's own archived chats.
 *
 * What each Project and folder takes is the plugin's second part (StorageByProject below), which the
 * page puts further down.
 *
 * The usage and its polling live in storage-state.ts; this renders it. The last usage and what was
 * opened on the page are kept while the reader is elsewhere (storage-kept.ts).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  useSwapAnimation,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";
import { ArchiveIcon, BroomSparklesIcon, MessageSquareTextIcon } from "kubai-icons-react/line";
import {
  formatDateTime,
  formatRelativeLong,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import { useStore } from "zustand/react";
import type { StorageFreeable, StorageUsage } from "../types";
import { FolderBreakdown, ProjectBreakdown } from "./storage-breakdown";
import { categorySegments, formatSize, widestSegments } from "./storage-format";
import { useSharedUsageStore, useUsageStore } from "./storage-kept";
import type { StorageState } from "./storage-state";
import { S } from "./strings";
import { useSwapFade } from "./swap-fade";

/** The reviews: their pages' names in the address, and their rows' anchors. */
export type StorageReview = "temporary-files" | "old-chats" | "all-chats";

/** Why there is no number, when that can be said: a read or the measurement failed. */
function problemOf(state: StorageState): string | null {
  const { usage } = state;
  if (usage === null || usage.measuredAt !== null) return null;
  // A read that fails says so also while a measurement runs.
  if (state.loadError !== null) return S.storage.loadFailed(state.loadError);
  if (usage.measuring || state.refreshing) return null;
  return usage.error !== undefined ? S.storage.measureFailed(usage.error) : S.storage.unavailable;
}

export function StorageSection({ openPage, openSubPage, kept }: SettingsPageProps) {
  const store = useUsageStore(kept);
  const state = useStore(store);

  useEffect(() => {
    void store.getState().load();
    void store.getState().loadSessionKind();
    return () => store.getState().dispose();
  }, [store]);

  const usage = state.usage;
  const measured = usage !== null && usage.measuredAt !== null;
  const load = () => void store.getState().load();
  const refresh = () => void store.getState().refresh();

  // What can be freed is read off the same measurement, so it is asked for once there is one, and
  // again with each new answer.
  const settled = measured && !usage.measuring;
  useEffect(() => {
    if (settled) void store.getState().loadFreeable();
  }, [store, usage, settled]);

  // DESIGN.md §Motion, presence: the card fades in where the failure of its first read was. One box
  // holds both, so it stays.
  const view = useRef<HTMLDivElement>(null);
  const failed = usage === null && state.loadError !== null;
  useSwapFade([view], failed);
  const problem = problemOf(state);

  return (
    <>
      <div ref={view}>
        {failed ? (
          <LoadFailure reason={state.loadError ?? ""} onRetry={load} />
        ) : (
          <UsageOverview
            usage={usage}
            problem={problem}
            refreshing={state.refreshing}
            // A measurement that runs already is read again, not started again.
            onRefresh={usage === null || (!measured && usage.measuring) ? load : refresh}
          />
        )}
      </div>
      <FreeUp
        freeable={state.freeable}
        waiting={!failed && problem === null && !state.freeableFailed}
        openPage={openPage}
        openSubPage={openSubPage}
      />
    </>
  );
}

/** The second part: what each Project and each folder takes, largest first. */
export function StorageByProject({ kept }: SettingsPageProps) {
  const store = useSharedUsageStore();
  const state = useStore(store);
  const { usage } = state;
  if (usage === null) return null;
  const waiting = usage.measuredAt === null && problemOf(state) === null;
  return (
    <>
      <ProjectBreakdown usage={usage} waiting={waiting} kept={kept} />
      <FolderBreakdown
        usage={usage}
        waiting={waiting}
        kept={kept}
        canReveal={state.canReveal}
        onReveal={(body) => void store.getState().reveal(body)}
      />
    </>
  );
}

/** Free up space: a row per way, its name and consequence, what it gives back, and its page. */
function FreeUp({
  freeable,
  waiting,
  openPage,
  openSubPage,
}: {
  freeable: StorageFreeable | null;
  /** Amounts not known yet are on their way. */
  waiting: boolean;
  openPage: SettingsPageProps["openPage"];
  openSubPage: SettingsPageProps["openSubPage"];
}) {
  const f = S.storage.free;
  return (
    <InsetGroup>
      <InsetGroupLabel>{f.title}</InsetGroupLabel>
      <InsetGroupContent>
        <FreeRow
          anchor="temporary-files"
          icon={BroomSparklesIcon}
          title={S.storage.free.temp}
          hint={S.storage.cleanTempHint}
          amount={<Amount bytes={freeable?.temporary.bytes} waiting={waiting} />}
        >
          <Button size="sm" variant="outline" onClick={() => openSubPage("temporary-files")}>
            {f.review}
          </Button>
        </FreeRow>
        <FreeRow
          anchor="all-chats"
          icon={MessageSquareTextIcon}
          title={S.storage.manageSessions}
          hint={S.storage.manageSessionsHint}
          amount={<Amount bytes={freeable?.oldChats.bytes} waiting={waiting} />}
        >
          <Button size="sm" variant="outline" onClick={() => openSubPage("old-chats")}>
            {f.oldChats}
            <OldCount count={freeable?.oldChats.count} waiting={waiting} />
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-label={f.allChatsLabel}
            onClick={() => openSubPage("all-chats")}
          >
            {f.allChats}
          </Button>
        </FreeRow>
        <FreeRow anchor="archived" icon={ArchiveIcon} title={f.archived} hint={f.archivedHint}>
          <Button
            size="sm"
            variant="outline"
            aria-label={f.openArchived}
            onClick={() => openPage("archived")}
          >
            {f.open}
          </Button>
        </FreeRow>
      </InsetGroupContent>
    </InsetGroup>
  );
}

function FreeRow({
  anchor,
  icon: Icon,
  title,
  hint,
  amount,
  children,
}: {
  anchor: string;
  icon: KubaiIconComponent;
  title: string;
  hint: string;
  /** What the row can give back: beside the buttons, or over them where the card is narrower. */
  amount?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Item size="sm" data-settings-anchor={anchor} className="scroll-mt-6">
      <ItemMedia variant="icon">
        <Icon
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
      <ItemActions className="flex-col items-start gap-x-2 gap-y-1.5 @md:items-end @2xl:flex-row @2xl:items-center">
        {amount}
        <span className="flex flex-wrap gap-2">{children}</span>
      </ItemActions>
    </Item>
  );
}

/** As wide as a size is written: what an amount's room is kept for. */
const WIDEST = 888.8 * 1024 ** 2;

/**
 * What a row can give back. Its room is kept from the start, so the row's text stays where it is
 * when the amount arrives; where there is none to say it stays empty.
 */
function Amount({ bytes, waiting }: { bytes: number | undefined; waiting: boolean }) {
  const f = S.storage.free;
  return (
    <span className="grid items-center text-sm whitespace-nowrap text-muted-foreground tabular-nums *:[grid-area:1/1] @md:justify-items-end">
      <span aria-hidden className="invisible">
        {f.amount(formatSize(WIDEST))}
      </span>
      {bytes !== undefined ? (
        <span>{bytes > 0 ? f.amount(formatSize(bytes)) : f.nothing}</span>
      ) : (
        waiting && <Skeleton aria-hidden className="h-4 w-24" />
      )}
    </span>
  );
}

/** How many chats the button opens on, in the room of two digits from the start. */
function OldCount({ count, waiting }: { count: number | undefined; waiting: boolean }) {
  if (count === undefined && !waiting) return null;
  return (
    <span className="inline-flex min-w-[2ch] justify-center text-muted-foreground tabular-nums">
      {count ?? <Skeleton aria-hidden className="h-4 w-[2ch]" />}
    </span>
  );
}

/** The first read failed: nothing is known yet, so its reason and a retry stand in the card's place. */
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

/** Empty places that stood this long have been seen: what fills them moves nothing. */
const SEEN_MS = 300;

/**
 * The space used, when it was measured, Measure again, and the bar by category. The page's title is
 * its heading; the group is named for a screen reader.
 *
 * It keeps its height as the numbers come. The card's width alone says what shares a line: under
 * 36rem the status has its own, under 22rem the button too, however wide the figure is. Opened
 * while a measurement runs, or once the wait for the first answer was long enough to be read, the
 * legend keeps the room of every category at its widest size, whatever is found; opened with the
 * numbers there, it takes only what it needs.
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
  const [openedAt] = useState(() => performance.now());
  if (usage !== null && keepsRoom === null)
    setKeepsRoom(!measured || usage.measuring || performance.now() - openedAt > SEEN_MS);
  return (
    <InsetGroup role="group" aria-label={S.storage.usageLabel} aria-busy={waiting || undefined}>
      <InsetGroupContent>
        <div className="flex flex-col gap-3 px-4 py-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @xl:grid-cols-[auto_minmax(0,1fr)_auto]">
            {measured ? (
              <p className="text-2xl font-semibold tabular-nums">
                {formatSize(server?.bytes ?? usage.bytes)}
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
        {(usage.server !== undefined ? S.storage.measuredAt : S.storage.mineMeasuredAt)(
          formatRelativeLong(usage.measuredAt),
        )}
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
