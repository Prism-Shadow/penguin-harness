/** The transcript of a conversation: its messages, the way back to the latest, and what is said above. */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Marker,
  MarkerContent,
  MessageScrollerFloatingButton,
  MessageScrollerFrame,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ArrowDownIcon, MessageSquareDashedIcon } from "lucide-react";
import { useNavigate } from "react-router";
import {
  exceptionReport,
  isReportable,
  FIND_MORE_ATTR,
  FindRevealContext,
  S,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem, ComposerReference } from "@prismshadow/penguin-web/internal";
import { WorkspaceLinksProvider } from "@prismshadow/penguin-web/internal-hub";
import { riseIn } from "../lib/motion-token";
import { useOlderArriving } from "./arrival";
import {
  LineAction,
  NoticeLine,
  PaneState,
  ReportAction,
  TRANSCRIPT_COLUMN,
  TRANSCRIPT_SIDES,
} from "./body/transcript-parts";
import { ElidedBodiesContext } from "./elided-body";
import { useFlag, type Flag } from "./flag-store";
import { HistoryTransferLine } from "./history-loading";
import { openLinkByContributor } from "./link-actions";
import { PlainLinksProvider } from "./linked-text";
import { useOpenAtQuestion } from "./open-at-question";
import { OWN_SEND_EVENT } from "./own-send";
import { usePresence } from "./presence";
import { TranscriptFollowingContext, TranscriptPaintedContext } from "./reply-markdown";
import { ReplyTableRule } from "./reply-table-box";
import type { StreamRenderContext } from "./stream-context";
import { useStreamSelectionMenu } from "./stream-selection-menu";
import { MainRowsContext, MessageItems, NO_ROWS } from "./transcript-blocks";
import type { OlderHistoryControls } from "./transcript-scroll";
import { useTranscriptAnnouncement } from "./use-transcript-announcement";
import { useTranscriptScroll } from "./use-transcript-scroll";
import { AnswerRoom, WaitingRow, awaitedAnswer } from "./waiting-row";
import { WayToEndContext } from "./way-to-end";

export { MessageItems } from "./transcript-blocks";
export type { StreamRenderContext } from "./stream-context";
export type { OlderHistoryControls } from "./transcript-scroll";

/** The button back to the latest message. It reads its flags itself: the transcript doesn't render for it. */
function JumpToLatest({ flag, covers, onJump }: { flag: Flag; covers: Flag; onJump: () => void }) {
  const wanted = useFlag(flag);
  const shown = !useFlag(covers) && wanted;
  const ref = useRef<HTMLButtonElement | null>(null);
  if (!usePresence(ref, shown, false)) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        // The kit places the button by its slot, which the trigger's own would take.
        data-slot="message-scroller-floating-button"
        render={
          <MessageScrollerFloatingButton
            ref={ref}
            type="button"
            inert={!shown || undefined}
            aria-label={S.chat.jumpToLatest}
            onClick={onJump}
          />
        }
      >
        <ArrowDownIcon />
      </TooltipTrigger>
      <TooltipContent>{S.chat.jumpToLatest}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The line above the messages: older ones coming, not to be had, or offered; or the beginning. It
 * keeps its height for as long as there is history above, so the text does not move for it.
 */
function OlderLine({ older }: { older: OlderHistoryControls }) {
  const { transfer, errorCause } = older;
  let line: ReactNode = null;
  if (older.loading || (older.error === null && transfer?.fill)) {
    line = (
      <HistoryTransferLine
        loading={older.loading}
        older={transfer?.older ?? null}
        fill={transfer?.fill ?? null}
      />
    );
  } else if (older.error !== null) {
    line = (
      <NoticeLine
        actions={
          <>
            <LineAction onClick={older.onLoad}>{S.common.retry}</LineAction>
            {isReportable(errorCause) && (
              <ReportAction
                report={() =>
                  exceptionReport(errorCause, {
                    what: "earlier messages of the conversation could not be loaded",
                  })
                }
              />
            )}
          </>
        }
      >
        {S.chat.loadEarlierFailed(older.error)}
      </NoticeLine>
    );
  } else if (older.hasMore) {
    if (older.held === true)
      line = <LineAction onClick={older.onLoad}>{S.chat.loadEarlier}</LineAction>;
  } else if (older.beyondTail !== false) {
    line = (
      <Marker variant="separator" className="w-full py-1 text-xs">
        <MarkerContent>{S.chat.historyBeginning}</MarkerContent>
      </Marker>
    );
  }
  return <div className="flex min-h-7 items-center justify-center">{line}</div>;
}

/**
 * What the main transcript's rows rise in by. New is a message that was not there at the last commit
 * and joins at the end, or the footer of a turn that was: never one that is mounted later or again.
 */
function useEntrance(hasItems: boolean) {
  /** A frame with messages has been painted since the page came on screen. */
  const painted = useRef(false);
  useEffect(() => {
    if (!hasItems) return;
    const frame = requestAnimationFrame(() => {
      painted.current = true;
    });
    return () => {
      cancelAnimationFrame(frame);
      painted.current = false;
    };
  }, [hasItems]);
  const keys = useRef({ now: NO_ROWS, shown: NO_ROWS });
  const [enter] = useState(() => ({
    row: (el: HTMLElement | null) => {
      const key = el?.dataset.streamBlock;
      if (!el || key === undefined || !painted.current) return;
      const { now, shown } = keys.current;
      const end = shown.last === null ? undefined : now.rows.get(shown.last);
      if (end !== undefined && now.rows.get(key)! > end) riseIn(el);
    },
    foot: (el: HTMLElement | null) => {
      const turn = el?.closest<HTMLElement>("[data-stream-block]")?.dataset.streamBlock;
      if (!el || turn === undefined || !painted.current) return;
      const { shown } = keys.current;
      if (shown.rows.has(turn) && !shown.feet.has(turn)) riseIn(el);
    },
  }));
  return { painted, keys, enter };
}

export const MessageStream = memo(function MessageStream({
  items,
  version,
  ctx,
  scrollElRef,
  outline,
  older,
  onAddExcerpt,
  findRegion = "conversation",
  questionVisit = null,
}: {
  items: ChatItem[];
  /** Changes with every change of `items`, which are changed in place. */
  version: number;
  ctx: StreamRenderContext;
  /** Is given the element that scrolls. */
  scrollElRef?: RefObject<HTMLDivElement | null>;
  /** Stands beside the messages, over the room of the transcript alone. */
  outline?: ReactNode;
  /** Older history; left out when all of it is here. */
  older?: OlderHistoryControls;
  /** Takes a selection into the message box; without one it can only be copied. */
  onAddExcerpt?: (reference: ComposerReference) => void;
  /** The visit that asks to see the approval that waits (open-at-question.ts). */
  questionVisit?: string | null;
  /** The name the find bar knows this transcript by. */
  findRegion?: string;
}) {
  const navigate = useNavigate();
  const selectionMenu = useStreamSelectionMenu(onAddExcerpt, items, ctx);
  const awaited = awaitedAnswer(items, ctx.taskRunning);
  const { scroll, rowsView, searched } = useTranscriptScroll({
    findRegion,
    items,
    version,
    ctx,
    older,
    awaitedId: awaited?.id,
    menuOpen: selectionMenu.open,
  });
  const { painted, keys, enter } = useEntrance(items.length > 0);
  const mainRows = useMemo(() => ({ view: rowsView, enter, keys }), [rowsView, enter, keys]);
  const announcement = useTranscriptAnnouncement(
    items,
    ctx.pendingApprovals,
    ctx.origin.length === 0,
  );
  useOlderArriving(scroll.ref, older?.hasMore === true && older.loading && older.error === null);
  // A conversation opens on its newest messages, and those before them join above. Where the first
  // are shorter than the window they stand at its foot from the first frame on, and stay there.
  const [fromFoot, setFromFoot] = useState(false);
  if (!fromFoot && older?.hasMore === true) setFromFoot(true);

  const toLatest = () => {
    if (!scroll.follow.stick && !scroll.isGliding) scroll.toLatest();
  };
  // A message sent from the composer beside this (own-send.ts).
  const toLatestRef = useRef(toLatest);
  toLatestRef.current = toLatest;
  useEffect(() => {
    const el = scroll.ref.current;
    if (!el) return undefined;
    const onOwnSend = () => toLatestRef.current();
    el.addEventListener(OWN_SEND_EVENT, onOwnSend);
    return () => el.removeEventListener(OWN_SEND_EVENT, onOwnSend);
  }, [scroll.ref]);
  useOpenAtQuestion({
    visit: questionVisit,
    waits: ctx.pendingApprovals.size > 0,
    scrollRef: scroll.ref,
    resting: () => !scroll.isGliding,
    toLatest,
  });

  // One callback for good: with a new one React takes the element away and gives it back in every
  // commit, and the rows' layout effects run in between.
  const { hostRef } = selectionMenu;
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      scroll.ref.current = el;
      if (el) scroll.rowsRef.current = el;
      if (scrollElRef) scrollElRef.current = el;
      hostRef(el);
    },
    [scroll, scrollElRef, hostRef],
  );

  const links = {
    workspace: ctx.workspace ?? null,
    onOpenFile: ctx.onOpenFile,
    onOpenWeb: openLinkByContributor,
    navigate,
  };
  return (
    <MessageScrollerFrame
      aria-label={S.chat.transcriptLabel}
      ref={attach}
      data-find-region={findRegion}
      data-holds-place=""
      {...(older?.hasMore ? { [FIND_MORE_ATTR]: "true" } : {})}
      className={fromFoot ? `content-end-safe ${TRANSCRIPT_SIDES}` : TRANSCRIPT_SIDES}
      // The scrollport has no padding of its own: a group's head sticks to its very top. At the end the
      // last line stands clear of the message box, whose foot lies over the last 3 units.
      contentClassName={`${TRANSCRIPT_COLUMN} pb-(--transcript-end,--spacing(7))`}
      {...selectionMenu.hostProps}
      overlay={
        <>
          {outline}
          {selectionMenu.panel}
          <span role="status" aria-live="polite" className="sr-only">
            {announcement}
          </span>
          <JumpToLatest
            flag={scroll.jump}
            covers={scroll.covers}
            onJump={() => scroll.toLatest()}
          />
        </>
      }
    >
      {older && items.length > 0 && (older.hasMore || older.prependedCount > 0) && (
        <OlderLine older={older} />
      )}
      {items.length === 0 ? (
        <PaneState icon={<MessageSquareDashedIcon />} title={S.chat.emptyStream} />
      ) : (
        <WorkspaceLinksProvider {...links}>
          <PlainLinksProvider {...links}>
            <FindRevealContext.Provider value={searched}>
              <ElidedBodiesContext.Provider value={ctx.bodies ?? null}>
                <TranscriptPaintedContext.Provider value={painted}>
                  <TranscriptFollowingContext.Provider value={scroll}>
                    <MainRowsContext.Provider value={mainRows}>
                      <ReplyTableRule>
                        <WayToEndContext.Provider value={scroll.toEnd}>
                          <MessageItems items={items} ctx={ctx} />
                        </WayToEndContext.Provider>
                      </ReplyTableRule>
                      {awaited !== null && <WaitingRow key={awaited.id} awaited={awaited} />}
                      <AnswerRoom viewport={scroll.ref} waiting={awaited !== null} />
                    </MainRowsContext.Provider>
                  </TranscriptFollowingContext.Provider>
                </TranscriptPaintedContext.Provider>
              </ElidedBodiesContext.Provider>
            </FindRevealContext.Provider>
          </PlainLinksProvider>
        </WorkspaceLinksProvider>
      )}
    </MessageScrollerFrame>
  );
});
