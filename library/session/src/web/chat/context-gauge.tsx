/**
 * Context usage gauge in the composer toolbar, and the composition panel behind it. The ring is
 * the UI package's `ContextRing`; this module decides what it fills against, names it, and opens
 * the panel from it.
 *
 * The resting state is the ring alone: a **single-colour** indicator of total occupancy (no
 * bucketing), turning amber past 80% and red past 95%. The exact `used/basis` figures are not
 * printed beside it — the panel a click away leads with them, and hovering the ring names them
 * too.
 *
 * What it fills against is the **effective compaction threshold**, not the model window: the
 * question a reader brings to this ring is how much room is left before the context is
 * summarized away, and against a window that dwarfs the threshold every answer looks like
 * "plenty" (64k used at a 128k threshold on a 1M window would draw 6% instead of 50%). The
 * basis therefore comes from contextFillBasis, which caps the Agent's configured threshold by
 * what the window leaves room for — exactly the derivation the Agent itself compacts at. Where
 * no threshold applies it falls back to the window: compaction switched off, and a caller with
 * no Agent config to give (the subagent composer).
 *
 * `unknown` (a compaction succeeded and the next regular Request has not reported usage yet)
 * draws an empty ring. **Never a full-looking 0**: that would claim the context had been cleared
 * while the summary itself occupies tokens. Nothing has been measured yet, which is not the same
 * as having measured zero — and the panel says exactly that rather than describing the context
 * that was just compacted away.
 *
 * Given a `sessionId` the ring becomes a button that discloses the panel, which answers what the
 * ring cannot: what the context is full of. The server splits the Session's newest Trace shard —
 * one shard is one complete model context — into six parts and ranks the tools whose traffic
 * occupies the most of it, and the files the file tools named; a switch above the ranking picks
 * which of the two it lists. Those figures come from a character heuristic, not a tokenizer (this
 * project bundles none), so only their **shares** are used: each part is drawn as its share of
 * `now`, the measured occupancy the ring itself shows. The parts therefore always add up to the
 * figure in the panel header, and the estimate's absolute error never reaches the display; the
 * `~` on every derived value marks what is still an approximation.
 *
 * The bar runs to the **model window**, not to the threshold the ring uses. The two answer
 * different questions and each keeps its own scale: the ring says how close compaction is, the
 * bar says how much model there is and where inside it the trigger sits — drawn as a dashed
 * cutter at the effective threshold. Making both read the threshold cost the bar its only
 * answer, since a bar that ends on the trigger point can no longer show the room past it. The
 * header carries the ring's figures (`used / threshold`) and the bar names its own scale
 * underneath itself, so neither number has to be inferred from the other. While the panel is open
 * the server's own reading of the threshold wins over the client's: both come from the same
 * derivation, so they differ only when the Agent's config changed after this page loaded. The
 * parts subdivide the filled run; their exact shares are the legend's job, since at low
 * occupancy the run is only a few pixels wide. Hovering a segment or its legend row links the
 * two: the row lights up and the other segments fade, and clicking either pins that link until
 * it is clicked again or another part is picked — the pinned legend row carries a ring as well
 * as the wash, so it does not read as a hover that happened to stay. The stretch past the
 * cutter is hatched rather than plain: it is room the model has but compaction fires before the
 * Session can use, and it follows the pending value while the cutter is dragged.
 *
 * The cutter is also the control that moves the threshold. Dragging it (or focusing it and
 * using the arrow keys) proposes a value on a 1,000-token lattice, and the release opens a
 * confirmation carrying an editable number — a gesture this coarse must not write a
 * configuration value on its own, and the dialog is also where a threshold above the window can
 * be typed deliberately. Confirming writes the Agent's `compaction.max_context_length` and it
 * applies to this conversation at once, without waiting for a compaction to rotate the context.
 * While a proposal is in flight the panel's own dismissal stands down (see `gesture` below):
 * Esc has to cancel the adjustment and then the dialog, and the dialog's overlay would
 * otherwise read as a click outside the panel.
 *
 * The panel is portaled to document.body and positioned against viewport coordinates by
 * usePortalPanel, so the composer's own overflow cannot clip it, and it closes on outside click /
 * Esc / a scroll that moves the ring itself / resize — the message list scrolling under a
 * streaming reply leaves it open. It opens upward on its own: the composer sits at the bottom of
 * the page, so there is never room below.
 *
 * It sits on the `menu` layer, not `popover`, because it stays open under the confirmation it
 * opens: a popover paints over every dialog, so on that layer the panel covered the dialog's
 * field and its Save button wherever the two met (a narrow window, a phone's bottom sheet). On
 * `menu` the dialog's scrim covers it like the rest of the page; nothing it opens is a menu or a
 * picker that has to clear a dialog.
 */
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import { createPortal } from "react-dom";
import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
import {
  ConfirmModal,
  ContextRing,
  Input,
  Legend,
  usePointerDrag,
  usePortalPanel,
} from "@prismshadow/penguin-ui";
import {
  MIN_COMPACTION_THRESHOLD,
  S,
  THRESHOLD_STEP,
  failureNode,
  formatPercent,
  getSessionContext,
  humanizeTokens,
  resolveContextWindow,
  resolveGaugeCompaction,
  snapThreshold,
  thresholdCappedByWindow,
  thresholdFraction,
  thresholdFromPointer,
  type CompactionThresholdMode,
  type ConfiguredCompactionLimit,
} from "@prismshadow/penguin-web/internal";

import { contextComposition, type ContextPartKey } from "./context-parts";

/**
 * Panel geometry. The width is applied inline rather than as a `w-*` class because the same
 * number has to reach usePortalPanel, which clamps the left edge with it — a rem-based class
 * would resolve against the app's root font size and drift from the pixel the clamp assumed,
 * letting the panel hang off the right edge on a narrow viewport. The max-width matches the
 * hook's own 16px viewport margin on both sides. The height only decides up or down.
 */
const PANEL_WIDTH = 300;
const PANEL_MAX_WIDTH = "calc(100vw - 32px)";
const PANEL_HEIGHT = 370;
/**
 * The cap usePortalPanel already assumes when it chooses a direction, made real: without it a
 * panel taller than the space it was flipped into is simply cut off by the viewport, and its
 * own scroll is exempt from the hook's close-on-scroll.
 */
const PANEL_MAX_HEIGHT = "70vh";

/** Smallest painted width (px) of the filled run, so a context with a few hundred tokens in it still shows a mark rather than nothing. */
const MIN_FILL_PX = 2;

/** How far (px) the compaction cutter runs past the bar top and bottom: a 9px dash inside the bar reads as a dot, an 18px one reads as dashed. */
const MARK_OVERHANG_PX = 4;

/** Width (px) of the cutter's pointer target, centred on its 1px line: a line is not something a pointer can be asked to hit. */
const CUTTER_HIT_PX = 14;

/** What Shift multiplies the arrow-key step by, so a 1M window is crossable without holding a key down. */
const ARROW_MULTIPLIER = 10;

type PanelState =
  | { status: "loading" }
  | { status: "failed"; failure: ReactNode }
  | { status: "ready"; data: SessionContextResponse };

/** Which Top 5 the panel's ranking lists. */
type RankingView = "tools" | "files";

/**
 * The ranking view picked last, kept for the tab session: the panel unmounts on every close, and
 * a reader comparing contexts should not have to flip back to Files each time it opens.
 */
let lastRankingView: RankingView = "tools";

/** The switch's two buttons. The labels are thunks: `S` is a live binding swapped on locale change. */
const RANKING_VIEWS: readonly { view: RankingView; label: () => string }[] = [
  { view: "tools", label: () => S.chat.contextRankTools },
  { view: "files", label: () => S.chat.contextRankFiles },
];

interface ThresholdProposal {
  proposed: string;
  current: number | null;
  mode: CompactionThresholdMode | null;
}

interface ReportedCompaction {
  key: string;
  threshold: number | null;
  mode: CompactionThresholdMode | null;
}

function thresholdModeLabel(
  mode: CompactionThresholdMode | null,
  threshold: number | null,
): string | null {
  if (mode === "automatic" && threshold !== null) {
    return S.chat.contextThresholdAutoIs(humanizeTokens(threshold));
  }
  if (mode === "manual" && threshold !== null) {
    return S.chat.contextThresholdManualIs(humanizeTokens(threshold));
  }
  if (mode === "disabled") {
    return S.chat.contextThresholdDisabled;
  }
  return null;
}

export function ContextGauge({
  now,
  window: win,
  compactionLimit,
  unknown = false,
  sessionId,
  agentName,
  onChangeCompactionLimit,
}: {
  now: number;
  window?: number;
  /**
   * The Agent's configured `compaction.max_context_length` (`null` when unset so the threshold is
   * derived automatically from the model's window). Omitting it makes the ring
   * fill against the model window instead — which is what the subagent composer does: it has no
   * Session-level Agent config at hand.
   */
  compactionLimit?: ConfiguredCompactionLimit;
  unknown?: boolean;
  /** Enables the composition panel. Omitted where no Session-level endpoint can serve it (the subagent composer), leaving the ring a plain readout. */
  sessionId?: string;
  /** Names the Agent whose threshold the confirmation is about to change; only needed alongside `onChangeCompactionLimit`. */
  agentName?: string;
  /**
   * Writes a new `compaction.max_context_length` (`null` returns to automatic) to the Agent and
   * re-reads the config this gauge was given, rejecting when the write failed (the caller reports
   * it). Its absence leaves the cutter a readout.
   */
  onChangeCompactionLimit?: (maxContextLength: number | null) => Promise<void>;
}) {
  const windowTokens = resolveContextWindow(win);
  const localResolved = resolveGaugeCompaction(compactionLimit, windowTokens);
  const [open, setOpen] = useState(false);
  // The threshold gesture, held here rather than inside the panel because the panel's own
  // dismissal has to stand down while one is in flight: `usePortalPanel` takes Esc on the
  // capture phase, so an Esc meant for the adjustment (or for the dialog above it) would
  // otherwise close the panel first, and the dialog's overlay is an outside click as far as
  // the panel is concerned.
  const [pendingThreshold, setPendingThreshold] = useState<number | null>(null);
  const [proposal, setProposal] = useState<ThresholdProposal | null>(null);
  const [savingThreshold, setSavingThreshold] = useState(false);
  // Bumped after a successful write: the panel's data is a snapshot from when it opened, and
  // its `compactionThreshold` would otherwise keep overriding the fresher value the config
  // refetch just produced.
  const [reloadTick, setReloadTick] = useState(0);
  const [reported, setReported] = useState<ReportedCompaction | null>(null);
  const limitKey =
    compactionLimit === undefined
      ? "loading"
      : compactionLimit === null
        ? "auto"
        : String(compactionLimit);
  const contextKey = `${sessionId ?? ""}|${windowTokens}|${limitKey}|${reloadTick}`;
  const activeReport = reported !== null && reported.key === contextKey ? reported : null;
  const cutAt = activeReport ? activeReport.threshold : (localResolved?.threshold ?? null);
  const localMode = activeReport ? activeReport.mode : (localResolved?.mode ?? null);
  const basis = cutAt ?? windowTokens;
  const pct = unknown ? 0 : Math.min(1, now / basis);
  const gesture = pendingThreshold !== null || proposal !== null;
  const panelId = useId();
  // A gesture must not outlive the panel it was made in: an adjustment left pending would keep
  // the panel's own dismissal suspended for as long as this composer is mounted. The cutter's
  // blur cannot do this — closing the panel unmounts it rather than blurring it.
  const closePanel = (): void => {
    setOpen(false);
    setPendingThreshold(null);
  };
  const { triggerRef, panelRef, position } = usePortalPanel({
    open: open && !gesture,
    onClose: closePanel,
    estimatedHeight: PANEL_HEIGHT,
    panelWidth: PANEL_WIDTH,
  });
  const confirmThreshold = async (tokens: number | null): Promise<void> => {
    if (!onChangeCompactionLimit) return;
    setSavingThreshold(true);
    try {
      await onChangeCompactionLimit(tokens);
      setProposal(null);
      setReloadTick((n) => n + 1);
    } catch {
      // Reported by the caller; the dialog stays open on its edited value.
    } finally {
      setSavingThreshold(false);
    }
  };

  // The ring draws no numbers, so its accessible name carries them: the ratio AND the figures it
  // was computed from, which is all the subagent composer's panel-less ring can offer.
  const usageText = unknown
    ? S.chat.contextUnknown
    : `${S.chat.contextUsage} ${Math.round(pct * 100)}% · ${humanizeTokens(now)}/${humanizeTokens(basis)}`;

  if (sessionId === undefined) {
    return <ContextRing ratio={pct} unknown={unknown} label={usageText} />;
  }
  return (
    <>
      <ContextRing
        ref={triggerRef}
        ratio={pct}
        unknown={unknown}
        label={usageText}
        expanded={open}
        controls={panelId}
        onClick={() => (open ? closePanel() : setOpen(true))}
      />
      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="group"
            aria-label={S.chat.contextComposition}
            style={{
              position: "fixed",
              top: position.topPx,
              bottom: position.bottomPx,
              left: position.left,
              width: PANEL_WIDTH,
              maxWidth: PANEL_MAX_WIDTH,
              maxHeight: PANEL_MAX_HEIGHT,
            }}
            className="anim-pop z-menu overflow-y-auto rounded-md border border-gray-200 bg-white p-3 text-xs shadow-lg dark:border-gray-700 dark:bg-gray-900"
          >
            <ContextPanel
              sessionId={sessionId}
              contextKey={contextKey}
              now={now}
              fallbackBasis={basis}
              windowTokens={windowTokens}
              compactionLimit={compactionLimit}
              unknown={unknown}
              cutAt={cutAt}
              fallbackMode={localMode}
              editable={onChangeCompactionLimit !== undefined}
              pendingThreshold={pendingThreshold}
              onPendingThreshold={setPendingThreshold}
              onProposeThreshold={setProposal}
              onReportCompaction={setReported}
            />
          </div>,
          document.body,
        )}
      {proposal !== null && (
        <ThresholdDialog
          agentName={agentName ?? ""}
          current={proposal.current}
          currentMode={proposal.mode}
          proposed={proposal.proposed}
          contextWindow={win}
          busy={savingThreshold}
          onClose={() => setProposal(null)}
          onConfirm={confirmThreshold}
        />
      )}
    </>
  );
}

function ContextPanel({
  sessionId,
  contextKey,
  now,
  fallbackBasis,
  windowTokens,
  compactionLimit,
  unknown,
  cutAt,
  fallbackMode,
  editable,
  pendingThreshold,
  onPendingThreshold,
  onProposeThreshold,
  onReportCompaction,
}: {
  sessionId: string;
  /** Changes on Session, model window, Agent config refresh, or threshold save, triggering a fresh snapshot. */
  contextKey: string;
  now: number;
  /** The ring's own basis, shown until the server's reading of the threshold arrives. */
  fallbackBasis: number;
  /** The model's resolved context window: the bar's scale, and named beside the ratio when it is larger than the basis. */
  windowTokens: number;
  compactionLimit: ConfiguredCompactionLimit | undefined;
  unknown: boolean;
  /** The client's reading of the effective compaction threshold, or null when there is no cutter to draw. */
  cutAt: number | null;
  /** The client's reading of the threshold mode until the server's context report arrives. */
  fallbackMode: CompactionThresholdMode | null;
  /** Whether the cutter accepts a gesture at all. */
  editable: boolean;
  /** The value the cutter is being dragged (or arrowed) to, held by the gauge above. */
  pendingThreshold: number | null;
  onPendingThreshold: (tokens: number | null) => void;
  onProposeThreshold: (proposal: ThresholdProposal) => void;
  onReportCompaction: (report: ReportedCompaction) => void;
}) {
  // A snapshot taken when the panel opens (and refreshed when model/config inputs change), not a
  // live per-token counter: the endpoint re-reads a whole Trace shard, so polling it through a
  // streaming run is not free. The figures in the header stay live from the ring's props.
  const [state, setState] = useState<PanelState>({ status: "loading" });
  // Row id under the pointer — a part key, or `tool:<name>` / `file:<path>` for the ranking
  // below. One piece of state for both lists, so a hovered ranking row cannot also dim the bar
  // it has no segment in.
  const [hovered, setHovered] = useState<string | null>(null);
  // A click pins a part's highlight — the segment and its legend row together — until the
  // same part is clicked again or another one is picked, so a reader can hold a highlight
  // while moving the pointer elsewhere; a hover still wins while it lasts.
  const [pinned, setPinned] = useState<string | null>(null);
  const togglePinned = (key: string): void =>
    setPinned((current) => (current === key ? null : key));
  const lit = hovered ?? pinned;
  const [ranking, setRanking] = useState<RankingView>(lastRankingView);
  const pickRanking = (view: RankingView) => {
    lastRankingView = view;
    setRanking(view);
  };
  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    getSessionContext(sessionId).then(
      (data) => {
        if (cancelled) return;
        setState({ status: "ready", data });
        onReportCompaction({
          key: contextKey,
          threshold: data.compactionThreshold,
          mode: data.compactionThresholdMode ?? null,
        });
      },
      (err: unknown) => {
        if (!cancelled) {
          setState({
            status: "failed",
            failure: failureNode(err, {
              text: S.chat.contextBreakdownFailed,
              what: "the context composition could not be read",
            }),
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId, contextKey, onReportCompaction]);

  const data = state.status === "ready" ? state.data : null;
  // Once the server's context report arrives, its reading of both `compactionThreshold` and
  // `compactionThresholdMode` is authoritative: when compaction is disabled or the config is
  // unavailable (`compactionThreshold === null`), we never substitute a stale local `cutAt` or
  // `fallbackBasis`. Before the report settles, the gauge's own local derivation stands in.
  const threshold = data === null ? cutAt : data.compactionThreshold;
  const basis = data === null ? fallbackBasis : (data.compactionThreshold ?? windowTokens);
  const mode: CompactionThresholdMode | null =
    data === null ? fallbackMode : (data.compactionThresholdMode ?? null);
  const modeLabel = thresholdModeLabel(mode, threshold);
  const pct = Math.min(1, now / basis);
  // The bar's own scale is the window, so its filled run is a different ratio from the header's.
  const fill = Math.min(1, now / windowTokens);
  const barRef = useRef<HTMLDivElement>(null);
  // `contextClosed` is the server seeing what `unknown` reports from the stream: a completed
  // compaction, and no measurement of the new context yet. Both say the occupancy is unknown
  // rather than zero, so both render `—` instead of describing a context that no longer exists.
  const unmeasured = unknown || data?.contextClosed === true;
  const composition = data === null ? null : contextComposition(data, now);
  const litPart = composition?.parts.some((p) => p.key === lit) ? lit : null;
  // The room past the compaction threshold, as a fraction of the bar: hatched below the fills
  // so it reads as room the model has but compaction fires before the Session can use —
  // distinct from the plain free run left of the cutter — and it follows the pending value
  // while the cutter is dragged.
  const shownThreshold = pendingThreshold ?? threshold;
  const beyondFraction =
    shownThreshold === null ? null : thresholdFraction(shownThreshold, windowTokens);
  const openThresholdDialog = (proposed: number, fromGesture: boolean): void => {
    if (threshold === null) return;
    const initialText =
      !fromGesture &&
      mode === "manual" &&
      typeof compactionLimit === "number" &&
      compactionLimit > 0
        ? String(compactionLimit)
        : String(proposed);
    onProposeThreshold({ proposed: initialText, current: threshold, mode });
  };
  const openFromReadout = (): void => {
    if (mode === "disabled") {
      onProposeThreshold({ proposed: "", current: null, mode: "disabled" });
      return;
    }
    if (threshold !== null) {
      openThresholdDialog(threshold, false);
    }
  };
  const scaleRow = (hideWhileDragging: boolean) => (
    <div
      className={`mt-1 flex items-baseline justify-between gap-2 font-mono text-gray-400 dark:text-gray-500 ${
        hideWhileDragging && pendingThreshold !== null ? "invisible" : ""
      }`}
    >
      {modeLabel !== null ? (
        editable && (threshold !== null || mode === "disabled") ? (
          <button
            type="button"
            onClick={openFromReadout}
            className="rounded px-0.5 text-left font-mono text-xs leading-4 text-gray-400 transition-colors duration-150 outline-none hover:text-gray-600 focus-visible:ring-2 focus-visible:ring-gray-400/60 dark:text-gray-500 dark:hover:text-gray-300"
          >
            {modeLabel}
          </button>
        ) : (
          <span>{modeLabel}</span>
        )
      ) : (
        <span />
      )}
      <span>{S.chat.contextWindowIs(humanizeTokens(windowTokens))}</span>
    </div>
  );

  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex items-baseline gap-1.5">
          <span className="text-gray-500 dark:text-gray-400">{S.chat.contextUsage}</span>
          <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {unmeasured ? "—" : formatPercent(pct)}
          </span>
        </span>
        <span className="font-mono text-gray-500 dark:text-gray-400">
          {unmeasured ? "—" : humanizeTokens(now)} / {humanizeTokens(basis)}
        </span>
      </div>

      {unmeasured ? (
        <>
          <p className="mt-2 leading-relaxed text-gray-400 dark:text-gray-500">
            {S.chat.contextUnknownHint}
          </p>
          {state.status === "ready" && modeLabel !== null && scaleRow(false)}
        </>
      ) : state.status === "loading" ? (
        <p className="mt-2 text-gray-400 dark:text-gray-500">{S.common.loading}</p>
      ) : state.status === "failed" ? (
        <p className="mt-2 text-gray-400 dark:text-gray-500">{state.failure}</p>
      ) : composition === null ? (
        <>
          <p className="mt-2 text-gray-400 dark:text-gray-500">{S.chat.contextBreakdownEmpty}</p>
          {modeLabel !== null && scaleRow(false)}
        </>
      ) : (
        <>
          {/* The bar's scale is the model window: the filled run is the occupancy, the rest is
              the room the model still has, and the dashed cutter is where compaction fires.
              Squared off, and with no gaps between the fills — the bar carries an absolute
              position scale, so a surface gap would push every fill after it off the coordinate
              the cutter is drawn on. What keeps neighbouring hues apart is the palette's own
              adjacent-pair separation. The track is decorative (the legend below carries every
              figure, which is why it is hidden from assistive tech and offers hover rather than
              focus); the cutter beside it is not, and it is a focusable control, which is why
              `aria-hidden` sits on the track alone and never on the box that holds both. */}
          <div
            ref={barRef}
            className="relative mt-2 h-2"
            style={{ marginBottom: MARK_OVERHANG_PX }}
          >
            <div aria-hidden className="absolute inset-0 bg-gray-200 dark:bg-gray-800">
              {beyondFraction !== null && beyondFraction < 1 && (
                <div
                  data-tooltip={S.chat.contextBeyondThreshold}
                  className="context-hatch absolute inset-y-0 right-0"
                  style={{ left: `${beyondFraction * 100}%` }}
                />
              )}
              <div
                className="absolute inset-y-0 left-0 flex overflow-hidden"
                style={{ width: `${fill * 100}%`, minWidth: now > 0 ? MIN_FILL_PX : 0 }}
              >
                {composition.parts.map((p) =>
                  p.tokens > 0 ? (
                    <span
                      key={p.key}
                      data-tooltip={`${PART_LABELS[p.key]()} ~${humanizeTokens(p.tokens)} · ${p.percent}%`}
                      onMouseEnter={() => setHovered(p.key)}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => togglePinned(p.key)}
                      style={{ flexGrow: p.tokens, flexBasis: 0 }}
                      className={`h-full cursor-default transition-opacity duration-150 ${p.color} ${
                        litPart !== null && litPart !== p.key ? "opacity-25" : ""
                      }`}
                    />
                  ) : null,
                )}
              </div>
            </div>
            {threshold !== null && (
              <ThresholdCutter
                barRef={barRef}
                threshold={threshold}
                mode={mode}
                windowTokens={windowTokens}
                editable={editable}
                pending={pendingThreshold}
                onPending={onPendingThreshold}
                onPropose={openThresholdDialog}
              />
            )}
          </div>
          {scaleRow(true)}

          {/* The bar's segments sit inside its aria-hidden track and stay mouse-only, so this
              legend is the only surface pinning can be reached from at all: each row is a
              toggle button carrying the pin's state. */}
          <Legend
            layout="list"
            className="mt-1.5"
            items={composition.parts.map((p) => ({
              key: p.key,
              label: PART_LABELS[p.key](),
              paint: { ink: "", swatch: p.color },
              value: <ShareFigures tokens={p.tokens} percent={p.percent} />,
            }))}
            active={lit}
            pinned={pinned}
            onHover={setHovered}
            onSelect={togglePinned}
          />

          {composition.tools.length > 0 && (
            <>
              {/* The heading names the ranking on show and its tooltip says what it is ordered
                  by; the two text buttons beside it swap both, sized to the heading's own line so
                  the switch reads as part of it. A context with tool traffic but no file traffic
                  keeps the switch, so the Files view can say so itself. */}
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-gray-100 pt-1.5 dark:border-gray-800">
                <p
                  data-tooltip={
                    ranking === "tools" ? S.chat.contextTopToolsHint : S.chat.contextTopFilesHint
                  }
                  data-tooltip-content="text"
                  data-tooltip-extra
                  className="min-w-0 truncate text-gray-400 dark:text-gray-500"
                >
                  {ranking === "tools" ? S.chat.contextTopTools : S.chat.contextTopFiles}
                </p>
                <div
                  role="group"
                  aria-label={S.chat.contextRankLabel}
                  className="flex shrink-0 items-center gap-1"
                >
                  {RANKING_VIEWS.map(({ view, label }) => (
                    <button
                      key={view}
                      type="button"
                      aria-pressed={ranking === view}
                      onClick={() => pickRanking(view)}
                      className={`whitespace-nowrap rounded px-1 text-xs leading-4 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-gray-400/60 ${
                        ranking === view
                          ? "font-medium text-gray-700 dark:text-gray-200"
                          : "text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                      }`}
                    >
                      {label()}
                    </button>
                  ))}
                </div>
              </div>
              {/* The rankings share the parts' rows, without a swatch (they have no segment)
                  and without a pin: hovering one only lights its own row. */}
              {ranking === "tools" ? (
                <Legend
                  layout="list"
                  mono
                  className="mt-1"
                  items={composition.tools.map((t) => ({
                    key: `tool:${t.name}`,
                    label: t.name,
                    value: <ShareFigures tokens={t.tokens} percent={t.percent} />,
                  }))}
                  active={hovered}
                  onHover={setHovered}
                />
              ) : composition.files.length === 0 ? (
                <p className="mt-1 text-gray-400 dark:text-gray-500">
                  {S.chat.contextNoFileTraffic}
                </p>
              ) : (
                <Legend
                  layout="list"
                  mono
                  className="mt-1"
                  items={composition.files.map((f) => ({
                    key: `file:${f.path}`,
                    label: f.name,
                    // Two files can share a name; the path settles which is which on hover
                    // rather than trailing after every row.
                    title: f.path,
                    value: <ShareFigures tokens={f.tokens} percent={f.percent} />,
                  }))}
                  active={hovered}
                  onHover={setHovered}
                />
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/**
 * The dashed mark on the bar at the effective compaction threshold — and the control that moves
 * it. Two absolutely positioned children of the bar box: the line itself inside a comfortable
 * pointer target, and the value being proposed while a gesture is running.
 *
 * The gesture is deliberately coarse and deliberately does not commit. It snaps to
 * `THRESHOLD_STEP` because nobody means 127,431 tokens, it stops at the bar's own ends, and its
 * release hands the value to a confirmation rather than writing it: a stray drag across a panel
 * must not silently re-configure an Agent, and the dialog is where a threshold above the window
 * can still be typed on purpose.
 *
 * Keyboard reaches the same place: `role="slider"` with the arrow keys on the same lattice
 * (Shift takes ten steps), Enter for the release and Escape to abandon the adjustment. Escape
 * gets to stop here rather than closing the panel because the gauge suspends the panel's own
 * key handling while a proposal is pending. The pending value also lives up there, so the
 * suspension and the mark can never disagree about whether a gesture is running.
 */
function ThresholdCutter({
  barRef,
  threshold,
  mode,
  windowTokens,
  editable,
  pending,
  onPending,
  onPropose,
}: {
  barRef: RefObject<HTMLDivElement | null>;
  threshold: number;
  mode: CompactionThresholdMode | null;
  windowTokens: number;
  editable: boolean;
  pending: number | null;
  onPending: (tokens: number | null) => void;
  onPropose: (tokens: number, fromGesture: boolean) => void;
}) {
  const [focused, setFocused] = useState(false);
  const shown = pending ?? threshold;
  // `usePointerDrag`'s onEnd fires in the same tick as the last onMove, before React has
  // re-rendered with the new pending value, so the release reads it from a ref rather than from
  // a closure that is one value behind.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const drag = usePointerDrag<DOMRect>({
    threshold: 3,
    begin: (event) => {
      const rect = barRef.current?.getBoundingClientRect() ?? null;
      // Take focus on the press, so the arrow keys continue where the pointer left off.
      if (rect) event.currentTarget.focus();
      return rect;
    },
    onMove: (event, rect) => {
      onPending(thresholdFromPointer(event.clientX, rect.left, rect.width, windowTokens));
    },
    onEnd: (_rect, dragged) => {
      const proposed = pendingRef.current;
      if (!dragged || proposed === null) return;
      onPending(null);
      onPropose(proposed, true);
    },
    onCancel: () => onPending(null),
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const step = THRESHOLD_STEP * (event.shiftKey ? ARROW_MULTIPLIER : 1);
      const from = pendingRef.current ?? threshold;
      onPending(snapThreshold(from + (event.key === "ArrowRight" ? step : -step), windowTokens));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const fromGesture = pendingRef.current !== null;
      const proposed = pendingRef.current ?? threshold;
      onPending(null);
      onPropose(proposed, fromGesture);
    } else if (event.key === "Escape" && pendingRef.current !== null) {
      event.preventDefault();
      onPending(null);
    }
  };

  const fraction = thresholdFraction(shown, windowTokens);
  const active = pending !== null;
  const hoverText =
    mode === "automatic" && pending === null
      ? S.chat.contextThresholdHoverAuto(humanizeTokens(shown))
      : S.chat.contextThresholdHover(humanizeTokens(shown));
  const lineColor =
    active || focused
      ? "border-gray-900 dark:border-gray-100"
      : "border-gray-500 dark:border-gray-400";
  const box = {
    left: `${fraction * 100}%`,
    marginLeft: -CUTTER_HIT_PX / 2,
    width: CUTTER_HIT_PX,
    top: -MARK_OVERHANG_PX,
    bottom: -MARK_OVERHANG_PX,
  };
  const line = <span aria-hidden className={`h-full border-l border-dashed ${lineColor}`} />;
  return (
    <>
      {editable ? (
        <div
          role="slider"
          tabIndex={0}
          aria-label={S.chat.contextThresholdCutter}
          aria-valuemin={Math.min(MIN_COMPACTION_THRESHOLD, shown)}
          aria-valuemax={Math.max(windowTokens, shown)}
          aria-valuenow={shown}
          aria-valuetext={humanizeTokens(shown)}
          data-tooltip={hoverText}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onPending(null);
          }}
          {...drag}
          onKeyDown={onKeyDown}
          style={box}
          className="absolute flex cursor-ew-resize touch-none justify-center outline-none"
        >
          {line}
        </div>
      ) : (
        // No config to write back to (the subagent composer): the mark is what it always was —
        // decorative, naming the threshold on hover, and nothing to focus.
        <div
          aria-hidden
          data-tooltip={hoverText}
          style={box}
          className="absolute flex justify-center"
        >
          {line}
        </div>
      )}
      {/* The proposed value, anchored to whichever side keeps it inside the bar's box: a chip
          centred on the cutter would hang past the panel's edge at either end, and the panel's
          vertical scroll forces the horizontal axis to `auto`, so hanging past it means a
          scrollbar under the whole panel rather than a chip that merely overlaps. */}
      {active && (
        <span
          style={
            fraction > 0.5 ? { right: `${(1 - fraction) * 100}%` } : { left: `${fraction * 100}%` }
          }
          className="absolute -bottom-6 rounded bg-gray-900 px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-white dark:bg-gray-100 dark:text-gray-900"
        >
          {humanizeTokens(shown)}
        </span>
      )}
    </>
  );
}

/**
 * The confirmation a released cutter opens: what the threshold is now, what it would become,
 * an editable number in case the drag landed near the intended value rather than on it, and a
 * one-click return to automatic per-model derivation when a manual override is currently stored.
 *
 * Clearing the field or clicking "Use automatic" submits `null`, deleting `max_context_length`
 * from `system_config.yaml`. Otherwise the field validates a safe whole number above zero. A
 * value above the model window is accepted on purpose (the Agent may move to a roomier model
 * later), and the hint says what the window will do to it in the meantime.
 */
function ThresholdDialog({
  agentName,
  current,
  currentMode,
  proposed,
  contextWindow,
  busy,
  onClose,
  onConfirm,
}: {
  agentName: string;
  /** The threshold being replaced, as it stands right now (`null` when size compaction is off). */
  current: number | null;
  currentMode: CompactionThresholdMode | null;
  /** Initial text for the field; blank stands for automatic derivation. */
  proposed: string;
  contextWindow: number | undefined;
  busy: boolean;
  onClose: () => void;
  onConfirm: (tokens: number | null) => void;
}) {
  const [text, setText] = useState(proposed);
  const trimmed = text.trim();
  const blank = trimmed === "";
  const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  const validNumber = Number.isSafeInteger(numeric) && numeric > 0;
  const valid = blank || validNumber;
  const capped = validNumber ? thresholdCappedByWindow(numeric, contextWindow) : null;
  return (
    <ConfirmModal
      open
      title={S.chat.contextThresholdTitle}
      tone="primary"
      confirmLabel={S.common.save}
      cancelLabel={S.common.cancel}
      {...(currentMode === "manual" || currentMode === "disabled"
        ? {
            secondaryLabel: S.chat.contextThresholdUseAutomatic,
            onSecondary: () => onConfirm(null),
          }
        : {})}
      confirmDisabled={!valid}
      busy={busy}
      onClose={onClose}
      onConfirm={() => {
        if (blank) onConfirm(null);
        else if (validNumber) onConfirm(numeric);
      }}
    >
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {currentMode === "automatic" && current !== null
          ? S.chat.contextThresholdBodyAuto(agentName, humanizeTokens(current))
          : S.chat.contextThresholdBody(
              agentName,
              current !== null ? humanizeTokens(current) : S.chat.contextThresholdDisabled,
            )}
      </p>
      <div className="mt-3">
        <Input
          size="sm"
          label={S.chat.contextThresholdField}
          placeholder={S.agent.maxContextLengthPlaceholder}
          type="text"
          inputMode="numeric"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          {...(valid
            ? capped !== null
              ? { hint: S.chat.contextThresholdCapped(humanizeTokens(capped)) }
              : {}
            : { error: S.chat.contextThresholdInvalid })}
        />
      </div>
    </ConfirmModal>
  );
}

/** Part label lookups, read at render time: `S` is a live binding swapped on locale change. */
const PART_LABELS: Record<ContextPartKey, () => string> = {
  systemPrompt: () => S.chat.contextPartSystemPrompt,
  toolDefs: () => S.chat.contextPartToolDefs,
  userMessages: () => S.chat.contextPartUserMessages,
  assistantMessages: () => S.chat.contextPartAssistantMessages,
  toolRequests: () => S.chat.contextPartToolRequests,
  toolResults: () => S.chat.contextPartToolResults,
};

/**
 * A share's figures after its label in the legend rows (the six parts and both rankings): the
 * estimate, and the whole percent — apportioned for the parts, rounded for the rankings, and not
 * re-rounded here.
 */
function ShareFigures({ tokens, percent }: { tokens: number; percent: number }) {
  return (
    <>
      <span className="shrink-0 font-mono font-medium text-gray-900 dark:text-gray-100">
        ~{humanizeTokens(tokens)}
      </span>
      <span className="w-8 shrink-0 text-right font-mono text-gray-400 dark:text-gray-500">
        {percent}%
      </span>
    </>
  );
}
