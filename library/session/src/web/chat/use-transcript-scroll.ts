import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FIND_LOAD_OLDER_EVENT, useRegionRevealed } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { readingPlace } from "./reading-place";
import {
  ensureSessionUiSnapshot,
  getSessionReleaseGen,
  readSessionUiSnapshot,
  useSessionUiContext,
} from "./session-ui-state";
import type { StreamRenderContext } from "./stream-context";
import type { RowsView } from "./transcript-rows";
import { TranscriptScroll, type OlderHistoryControls } from "./transcript-scroll";
import { useFarText } from "./use-far-text";

/** How long the row the page was left at is waited for before it opens at the latest message. */
const RESTORE_WAIT_MS = 800;

/** The view on one transcript (transcript-scroll.ts), told of what React knows, when it has to be. */
export function useTranscriptScroll({
  findRegion,
  items,
  version,
  ctx,
  older,
  awaitedId,
  menuOpen,
}: {
  findRegion: string;
  items: ChatItem[];
  version: number;
  ctx: StreamRenderContext;
  older: OlderHistoryControls | undefined;
  /** The message whose answer is waited for. */
  awaitedId: number | undefined;
  /** A menu is open that hangs off a point in the text. */
  menuOpen: boolean;
}): { scroll: TranscriptScroll; rowsView: RowsView; searched: boolean } {
  const inSession = useSessionUiContext();
  // A subagent's transcript in its panel is not come back to.
  const ui = ctx.origin.length === 0 ? inSession : null;
  const [restores, setRestores] = useState(0);
  const [scroll] = useState(() => {
    const saved = ui && readSessionUiSnapshot(ui.scopeKey, ui.sessionId)?.scroll;
    return new TranscriptScroll(saved ?? null, () => setRestores((n) => n + 1));
  });
  const revealed = useRegionRevealed(scroll.ref, findRegion, scroll.holdForSearch);
  scroll.shown = {
    items,
    older,
    approvals: ctx.pendingApprovals.size,
    taskRunning: ctx.taskRunning,
    searched: revealed !== null,
  };
  const joined = useRef({ prepended: older?.prependedCount ?? 0, rereads: older?.rereads });
  // Read before the commit that puts other messages above: the old ones are still on screen.
  const isJoining =
    (older?.prependedCount ?? 0) > joined.current.prepended ||
    older?.rereads !== joined.current.rereads;
  if (isJoining && scroll.ref.current !== null) scroll.before = readingPlace(scroll.ref.current);

  const savedHeights = useMemo(
    () => (ui && ensureSessionUiSnapshot(ui.scopeKey, ui.sessionId)?.blockHeights) ?? null,
    [ui],
  );
  const { anchorBlockKey = null, anchorOffsetPx = 0 } = scroll.anchor ?? {};
  const rowsView = useMemo<RowsView>(
    () => ({
      scrollRef: scroll.rowsRef,
      showAll: revealed === "all",
      isFollowing: scroll.isFollowing,
      savedHeights,
      initialAnchorKey: anchorBlockKey,
      initialAnchorOffsetPx: anchorOffsetPx,
      hasPendingAnchorRestore: scroll.hasPendingAnchorRestore,
      restoreEpoch: restores,
      preparePrependAnchor: scroll.preparePrependAnchor,
      filledAbove: scroll.filledAbove,
      evenOutRef: scroll.evenOutRef,
    }),
    [scroll, revealed, savedHeights, anchorBlockKey, anchorOffsetPx, restores],
  );

  const hasItems = items.length > 0;
  const isLost = hasItems && anchorBlockKey === null;
  useLayoutEffect(() => {
    if (isLost) scroll.dropRestore(true);
  }, [scroll, isLost]);
  // Every row is there for a search: a place that has not been taken by then is in none of them.
  useLayoutEffect(() => {
    if (revealed === "all") scroll.dropRestore(false);
  }, [scroll, revealed]);
  useEffect(() => {
    if (!hasItems) return;
    const timer = setTimeout(() => scroll.dropRestore(true), RESTORE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [scroll, hasItems]);

  useLayoutEffect(() => {
    // While the transcript follows its end, a change of the browser's to keep the text in place would
    // look like the reader scrolling up. The message box takes one that follows along as it grows.
    // Under a hand that drags the scrollbar it would put the view back where the drag began, as rows
    // above it come and go.
    const apply = () => {
      const el = scroll.ref.current;
      const stays = scroll.jump.get() || menuOpen;
      if (el === null) return;
      el.style.overflowAnchor = stays && !scroll.bar.get() ? "auto" : "none";
      el.toggleAttribute("data-following", !stays);
    };
    apply();
    const stops = [scroll.jump.subscribe(apply), scroll.bar.subscribe(apply)];
    return () => stops.forEach((stop) => stop());
  }, [scroll, menuOpen]);

  // Each time the page comes on screen, and until it goes.
  const uiId = ui?.sessionId ?? null;
  useLayoutEffect(() => {
    const released = getSessionReleaseGen(uiId);
    return scroll.mount(ui, () => getSessionReleaseGen(uiId) !== released);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroll, uiId]);
  useLayoutEffect(() => scroll.hold(menuOpen), [scroll, menuOpen]);
  useLayoutEffect(() => scroll.comesIn(), [scroll, awaitedId]);
  useLayoutEffect(() => {
    joined.current = { prepended: older?.prependedCount ?? 0, rereads: older?.rereads };
    scroll.committed();
  }, [scroll, version, older?.prependedCount, older?.rereads]);
  // After the observer in `mount`, which puts the view where it belongs at each width.
  useFarText(scroll.ref);

  useEffect(() => {
    const el = scroll.ref.current;
    el?.addEventListener(FIND_LOAD_OLDER_EVENT, scroll.loadOlderForSearch);
    return () => el?.removeEventListener(FIND_LOAD_OLDER_EVENT, scroll.loadOlderForSearch);
  }, [scroll]);

  return { scroll, rowsView, searched: revealed !== null };
}
