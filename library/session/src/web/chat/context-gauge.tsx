/**
 * Context usage gauge in the composer toolbar, and the composition panel behind it. The ring is
 * the UI package's `ContextRing`; this module decides what it fills against, names it, and opens
 * the panel from it.
 *
 * The resting state is the ring, the word "Context" where the row has room for it and the share:
 * a **single-colour** indicator of total occupancy (no bucketing), turning amber past 80% and red
 * past 95%. The exact `used/basis` figures are not printed beside it — the panel a click away leads with them, and hovering the ring names them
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
 * The ring and the panel are the kit's Context: a Popover, portaled so the composer's own
 * overflow cannot clip it, opening upward (the composer sits at the bottom of the page) and
 * closing on outside click and Esc. It opens on click only — hovering the ring names its figures
 * through the trigger's accessible name, and a panel that re-reads a Trace shard should not
 * open on a passing pointer.
 *
 * The panel stays open under the threshold confirmation it opens, and must never cover it: the
 * kit's popover and dialog share one layer, and the dialog, portaled after the panel, paints
 * over it, its scrim covering the panel like the rest of the page (a narrow window, a phone's
 * bottom sheet) so the dialog's field and its Save button stay reachable.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";

import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
import {
  Button,
  Context,
  ContextContent,
  ContextRing,
  ContextTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Segmented,
  SegmentedItem,
  Spinner,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  MIN_COMPACTION_THRESHOLD,
  S,
  THRESHOLD_STEP,
  contextFillBasis,
  failureNode,
  formatPercent,
  getSessionContext,
  humanizeTokens,
  resolveContextWindow,
  snapThreshold,
  thresholdCappedByWindow,
  thresholdFraction,
  thresholdFromPointer,
} from "@prismshadow/penguin-web/internal";

import { contextComposition, type ContextPartKey } from "./context-parts";

/** Smallest painted width (px) of the filled run, so a context with a few hundred tokens in it still shows a mark rather than nothing. */
const MIN_FILL_PX = 2;

/** How far (px) the compaction cutter runs past the bar top and bottom: a 9px dash inside the bar reads as a dot, an 18px one reads as dashed. */
const MARK_OVERHANG_PX = 4;

/** Width (px) of the cutter's pointer target, centred on its 1px line: a line is not something a pointer can be asked to hit. */
const CUTTER_HIT_PX = 14;

/** Pointer travel (px) before a press on the cutter counts as a drag. */
const DRAG_SLOP_PX = 3;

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

/** The switch's two segments. The labels are thunks: `S` is a live binding swapped on locale change. */
const RANKING_VIEWS: readonly { view: RankingView; label: () => string }[] = [
  { view: "tools", label: () => S.chat.contextRankTools },
  { view: "files", label: () => S.chat.contextRankFiles },
];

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
   * The Agent's configured `compaction.max_context_length` (its seeded default when the config
   * carries none). Omitting it makes the ring fill against the model window instead — which is
   * what the subagent composer does: it has no Session-level Agent config at hand, and a ring
   * measured against a threshold nobody supplied would be a made-up number.
   */
  compactionLimit?: number;
  unknown?: boolean;
  /** Enables the composition panel. Omitted where no Session-level endpoint can serve it (the subagent composer), leaving the ring a plain readout. */
  sessionId?: string;
  /** Names the Agent whose threshold the confirmation is about to change; only needed alongside `onChangeCompactionLimit`. */
  agentName?: string;
  /**
   * Writes a new `compaction.max_context_length` to the Agent and re-reads the config this
   * gauge was given, rejecting when the write failed (the caller reports it). Its absence
   * leaves the cutter a readout: a composer with no Agent config to write back to must not
   * offer to change one.
   */
  onChangeCompactionLimit?: (maxContextLength: number) => Promise<void>;
}) {
  const basis = contextFillBasis(compactionLimit, win);
  const windowTokens = resolveContextWindow(win);
  const pct = unknown ? 0 : Math.min(1, now / basis);
  const [open, setOpen] = useState(false);
  // The threshold gesture, held here rather than inside the panel because the panel's own
  // dismissal has to stand down while one is in flight: an Esc meant for the adjustment (or for
  // the dialog above it) would otherwise close the panel too, and the dialog's overlay is an
  // outside press as far as the panel is concerned.
  const [pendingThreshold, setPendingThreshold] = useState<number | null>(null);
  const [proposal, setProposal] = useState<number | null>(null);
  const [savingThreshold, setSavingThreshold] = useState(false);
  // Bumped after a successful write: the panel's data is a snapshot from when it opened, and
  // its `compactionThreshold` would otherwise keep overriding the fresher value the config
  // refetch just produced.
  const [reloadTick, setReloadTick] = useState(0);
  const gesture = pendingThreshold !== null || proposal !== null;
  // A gesture must not outlive the panel it was made in: an adjustment left pending would keep
  // the panel's own dismissal suspended for as long as this composer is mounted. The cutter's
  // blur cannot do this — closing the panel unmounts it rather than blurring it.
  const onOpenChange = (next: boolean): void => {
    if (!next && gesture) return;
    setOpen(next);
    if (!next) setPendingThreshold(null);
  };
  // What the cutter stands on: the effective threshold, and nothing at all when compaction is
  // off (no trigger point to draw) or no Agent config reached this composer. A threshold the
  // window cannot reach still draws — pinned to the right edge by `thresholdFraction` — because
  // the cutter is how such a threshold gets lowered.
  const cutAt = compactionLimit !== undefined && compactionLimit > 0 ? basis : null;
  const confirmThreshold = async (tokens: number): Promise<void> => {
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
  const usedTokens = unknown ? undefined : now;
  // What the percentage is of, wherever the row has room for the word.
  const word = <span className="@max-[30rem]/tray:hidden">{S.chat.contextShort}</span>;

  if (sessionId === undefined) {
    return (
      <Context usedTokens={usedTokens} maxTokens={basis}>
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                role="img"
                aria-label={usageText}
                // The capsule at the end of the composer's pills row (the subagent composer's
                // readout, which opens no panel).
                className="ms-auto tabular-nums"
              />
            }
          >
            <ContextRing className="size-4" />
            {word}
            <span>{unknown ? "–" : `${Math.round(pct * 100)}%`}</span>
          </TooltipTrigger>
          <TooltipContent>{usageText}</TooltipContent>
        </Tooltip>
      </Context>
    );
  }
  return (
    <>
      <Context usedTokens={usedTokens} maxTokens={basis} open={open} onOpenChange={onOpenChange}>
        <Tooltip>
          <TooltipTrigger
            render={
              <ContextTrigger
                openOnHover={false}
                aria-label={usageText}
                label={word}
                // The smallest row (a small phone at a large text size) keeps the ring, so the
                // folder beside it can still be read.
                className="@max-[16rem]/tray:**:data-[slot=context-percent]:hidden"
              />
            }
          >
            {null}
          </TooltipTrigger>
          <TooltipContent>{usageText}</TooltipContent>
        </Tooltip>
        <ContextContent
          align="start"
          aria-label={S.chat.contextComposition}
          className="max-h-[70vh] w-[300px] max-w-[calc(100vw-2rem)] overflow-y-auto p-3 text-xs"
        >
          <ContextPanel
            sessionId={sessionId}
            now={now}
            fallbackBasis={basis}
            windowTokens={windowTokens}
            unknown={unknown}
            cutAt={cutAt}
            reloadTick={reloadTick}
            editable={onChangeCompactionLimit !== undefined}
            pendingThreshold={pendingThreshold}
            onPendingThreshold={setPendingThreshold}
            onProposeThreshold={(tokens) => setProposal(tokens)}
          />
        </ContextContent>
      </Context>
      {proposal !== null && (
        <ThresholdDialog
          agentName={agentName ?? ""}
          current={cutAt ?? basis}
          proposed={proposal}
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
  now,
  fallbackBasis,
  windowTokens,
  unknown,
  cutAt,
  reloadTick,
  editable,
  pendingThreshold,
  onPendingThreshold,
  onProposeThreshold,
}: {
  sessionId: string;
  now: number;
  /** The ring's own basis, shown until the server's reading of the threshold arrives. */
  fallbackBasis: number;
  /** The model's resolved context window: the bar's scale, and named beside the ratio when it is larger than the basis. */
  windowTokens: number;
  unknown: boolean;
  /** The client's reading of the effective compaction threshold, or null when there is no cutter to draw. */
  cutAt: number | null;
  /** Changes when a threshold write lands, re-running the fetch so the snapshot below stops being older than the config. */
  reloadTick: number;
  /** Whether the cutter accepts a gesture at all. */
  editable: boolean;
  /** The value the cutter is being dragged (or arrowed) to, held by the gauge above. */
  pendingThreshold: number | null;
  onPendingThreshold: (tokens: number | null) => void;
  onProposeThreshold: (tokens: number) => void;
}) {
  // A snapshot taken when the panel opens (it only mounts while open), not a live counter: the
  // endpoint re-reads a whole Trace shard, so polling it through a streaming run is not free.
  // The figures in the header above stay live — they come from the ring's own props — so what
  // holds still is the composition breakdown, for as long as the panel is left open.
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
        if (!cancelled) setState({ status: "ready", data });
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
  }, [sessionId, reloadTick]);

  const data = state.status === "ready" ? state.data : null;
  // The server re-reads the Agent's config from disk when the panel opens, so its threshold is
  // the fresher of the two; the client's is the same derivation over the config this page
  // loaded with. Null means no threshold is in force (compaction off), and then the ring's own
  // fallback — the window — is what both the header and the bar are drawn against.
  const basis = data?.compactionThreshold ?? fallbackBasis;
  const pct = Math.min(1, now / basis);
  // The bar's own scale is the window, so its filled run is a different ratio from the header's.
  const fill = Math.min(1, now / windowTokens);
  // The server re-read the config when the panel opened, so its threshold is the fresher of the
  // two — but it reports null both for "compaction off" and for "at or past the window", and the
  // second of those still needs a cutter (pinned to the right edge) to lower it with. The
  // client's value settles that case, and a write bumps `reloadTick` so this can never be the
  // stale one.
  const threshold = data?.compactionThreshold ?? cutAt;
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

  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex items-baseline gap-1.5">
          <span className="text-muted-foreground">{S.chat.contextUsage}</span>
          <span className="text-sm font-semibold">{unmeasured ? "—" : formatPercent(pct)}</span>
        </span>
        <span className="text-muted-foreground tabular-nums">
          {unmeasured ? "—" : humanizeTokens(now)} / {humanizeTokens(basis)}
        </span>
      </div>

      {unmeasured ? (
        <p className="mt-2 leading-relaxed text-muted-foreground">{S.chat.contextUnknownHint}</p>
      ) : state.status === "loading" ? (
        <p className="mt-2 text-muted-foreground">{S.common.loading}</p>
      ) : state.status === "failed" ? (
        <p className="mt-2 text-muted-foreground">{state.failure}</p>
      ) : composition === null ? (
        <p className="mt-2 text-muted-foreground">{S.chat.contextBreakdownEmpty}</p>
      ) : (
        <>
          {/* The bar's scale is the model window: the filled run is the occupancy, the rest is
              the room the model still has, and the dashed cutter is where compaction fires.
              Squared off, and with no gaps between the fills — the bar carries an absolute
              position scale, so a surface gap would push every fill after it off the coordinate
              the cutter is drawn on. The track is decorative (the legend below carries every
              figure, which is why it is hidden from assistive tech and offers hover rather than
              focus); the cutter beside it is not, and it is a focusable control, which is why
              `aria-hidden` sits on the track alone and never on the box that holds both. */}
          <div
            ref={barRef}
            className="relative mt-2 h-2"
            style={{ marginBottom: MARK_OVERHANG_PX }}
          >
            <div aria-hidden className="absolute inset-0 bg-muted">
              {beyondFraction !== null && beyondFraction < 1 && (
                <Hint text={S.chat.contextBeyondThreshold}>
                  <div
                    className="context-hatch absolute inset-y-0 right-0"
                    style={{ left: `${beyondFraction * 100}%` }}
                  />
                </Hint>
              )}
              <div
                className="absolute inset-y-0 left-0 flex overflow-hidden"
                style={{ width: `${fill * 100}%`, minWidth: now > 0 ? MIN_FILL_PX : 0 }}
              >
                {composition.parts.map((p) =>
                  p.tokens > 0 ? (
                    <Hint
                      key={p.key}
                      text={`${PART_LABELS[p.key]()} ~${humanizeTokens(p.tokens)} · ${p.percent}%`}
                    >
                      <span
                        onMouseEnter={() => setHovered(p.key)}
                        onMouseLeave={() => setHovered(null)}
                        onClick={() => togglePinned(p.key)}
                        style={{ flexGrow: p.tokens, flexBasis: 0 }}
                        className={cn(
                          "h-full cursor-default transition-opacity",
                          p.color,
                          litPart !== null && litPart !== p.key && "opacity-25",
                        )}
                      />
                    </Hint>
                  ) : null,
                )}
              </div>
            </div>
            {threshold !== null && (
              <ThresholdCutter
                barRef={barRef}
                threshold={threshold}
                windowTokens={windowTokens}
                editable={editable}
                pending={pendingThreshold}
                onPending={onPendingThreshold}
                onPropose={onProposeThreshold}
              />
            )}
          </div>
          {/* The bar's scale, spelled out: the header's ratio is measured against the compaction
              threshold, so without this the number the bar actually runs to appears nowhere. It
              fades out — not away, so nothing shifts — while a threshold gesture is running,
              because the cutter's pending value hangs into exactly this row. */}
          <p
            className={cn(
              "mt-1 text-right text-muted-foreground tabular-nums transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
              pendingThreshold !== null && "opacity-0",
            )}
          >
            {S.chat.contextWindowIs(humanizeTokens(windowTokens))}
          </p>

          {/* The bar's segments sit inside its aria-hidden track and stay mouse-only, so this
              legend is the only surface pinning can be reached from at all: each row is a
              toggle button carrying the pin's state. */}
          {/* On the ranking's grid: the rows bleed into the panel's padding as the ranking's do,
              so the swatch starts on the title's x and the figures end on the header's edge, in
              the panel's 12px face with the ranking's row pitch. */}
          <ul className="-mx-1.5 mt-1.5 flex flex-col">
            {composition.parts.map((p) => (
              <li key={p.key}>
                <Toggle
                  size="sm"
                  pressed={pinned === p.key}
                  onPressedChange={() => togglePinned(p.key)}
                  onMouseEnter={() => setHovered(p.key)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(p.key)}
                  onBlur={() => setHovered(null)}
                  // Lit from the bar too: hovering a segment lights its row.
                  className={cn(
                    "h-auto min-h-0 w-full justify-start gap-2 px-1.5 py-1 text-xs font-normal tabular-nums",
                    lit === p.key && "bg-muted",
                  )}
                >
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-xs", p.color)} />
                  <span className="min-w-0 flex-1 truncate text-start">{PART_LABELS[p.key]()}</span>
                  <ShareFigures tokens={p.tokens} percent={p.percent} />
                </Toggle>
              </li>
            ))}
          </ul>

          {composition.tools.length > 0 && (
            <>
              {/* The heading names the ranking on show and its tooltip says what it is ordered
                  by; the segmented switch beside it swaps both. A context with tool traffic but no
                  file traffic keeps the switch, so the Files view can say so itself. */}
              <div className="mt-2 flex items-center justify-start gap-2 border-t pt-1.5">
                <Hint
                  text={
                    ranking === "tools" ? S.chat.contextTopToolsHint : S.chat.contextTopFilesHint
                  }
                >
                  <p className="min-w-0 truncate text-muted-foreground">
                    {ranking === "tools" ? S.chat.contextTopTools : S.chat.contextTopFiles}
                  </p>
                </Hint>
                {/* A switch, not column heads: it sits right after the title, clear of the
                    figure columns, and the chosen view is a filled segment however it was reached. */}
                <Segmented
                  size="sm"
                  aria-label={S.chat.contextRankLabel}
                  value={ranking}
                  onValueChange={(next) => pickRanking(next as RankingView)}
                  className="shrink-0"
                >
                  {RANKING_VIEWS.map(({ view, label }) => (
                    <SegmentedItem key={view} value={view}>
                      {label()}
                    </SegmentedItem>
                  ))}
                </Segmented>
              </div>
              {/* The rankings share the parts' rows, without a swatch (they have no segment)
                  and without a pin: hovering one only lights its own row. */}
              {ranking === "files" && composition.files.length === 0 ? (
                <p className="mt-1 text-muted-foreground">{S.chat.contextNoFileTraffic}</p>
              ) : (
                <ul className="mt-1 flex flex-col">
                  {(ranking === "tools"
                    ? composition.tools.map((t) => ({
                        key: `tool:${t.name}`,
                        label: t.name,
                        path: undefined,
                        share: t,
                      }))
                    : composition.files.map((f) => ({
                        key: `file:${f.path}`,
                        label: f.name,
                        // Two files can share a name; the path settles which is which on hover
                        // rather than trailing after every row.
                        path: f.path,
                        share: f,
                      }))
                  ).map((row) => {
                    const item = (
                      <li
                        key={row.key}
                        onMouseEnter={() => setHovered(row.key)}
                        onMouseLeave={() => setHovered(null)}
                        className={cn(
                          "-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-1 tabular-nums transition-colors",
                          hovered === row.key && "bg-accent text-accent-foreground",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{row.label}</span>
                        <ShareFigures tokens={row.share.tokens} percent={row.share.percent} />
                      </li>
                    );
                    return row.path === undefined ? (
                      item
                    ) : (
                      <Hint key={row.key} text={row.path}>
                        {item}
                      </Hint>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/** A hover hint on a non-interactive element: the element itself is the tooltip's trigger. */
function Hint({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="max-w-72">{text}</TooltipContent>
    </Tooltip>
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
 * gets to stop here rather than closing the panel because the gauge refuses the panel's close
 * while a proposal is pending. The pending value also lives up there, so the refusal and the
 * mark can never disagree about whether a gesture is running.
 */
function ThresholdCutter({
  barRef,
  threshold,
  windowTokens,
  editable,
  pending,
  onPending,
  onPropose,
}: {
  barRef: RefObject<HTMLDivElement | null>;
  threshold: number;
  windowTokens: number;
  editable: boolean;
  pending: number | null;
  onPending: (tokens: number | null) => void;
  onPropose: (tokens: number) => void;
}) {
  const [focused, setFocused] = useState(false);
  const shown = pending ?? threshold;
  // The release can land in the same tick as the last move, before React has re-rendered with
  // the new pending value, so it reads the value from a ref rather than from a closure that is
  // one value behind.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  /** The press in flight: where it started, the bar it measures against, and whether it moved far enough to be a drag. */
  const dragRef = useRef<{
    id: number;
    x: number;
    y: number;
    rect: DOMRect;
    dragged: boolean;
  } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Take focus on the press, so the arrow keys continue where the pointer left off.
    event.currentTarget.focus();
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture is unavailable (jsdom, a released pointer): the moves still arrive while over the target.
    }
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rect,
      dragged: false,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || drag.id !== event.pointerId) return;
    if (!drag.dragged) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_SLOP_PX) return;
      drag.dragged = true;
    }
    const next = thresholdFromPointer(event.clientX, drag.rect.left, drag.rect.width, windowTokens);
    pendingRef.current = next;
    onPending(next);
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || drag.id !== event.pointerId) return;
    dragRef.current = null;
    const proposed = pendingRef.current;
    if (!drag.dragged || proposed === null) return;
    onPending(null);
    onPropose(proposed);
  };
  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (dragRef.current?.id !== event.pointerId) return;
    dragRef.current = null;
    onPending(null);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const step = THRESHOLD_STEP * (event.shiftKey ? ARROW_MULTIPLIER : 1);
      const from = pendingRef.current ?? threshold;
      onPending(snapThreshold(from + (event.key === "ArrowRight" ? step : -step), windowTokens));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const proposed = pendingRef.current;
      if (proposed === null) return;
      onPending(null);
      onPropose(proposed);
    } else if (event.key === "Escape" && pendingRef.current !== null) {
      event.preventDefault();
      onPending(null);
    }
  };

  const fraction = thresholdFraction(shown, windowTokens);
  const active = pending !== null;
  const box = {
    left: `${fraction * 100}%`,
    marginLeft: -CUTTER_HIT_PX / 2,
    width: CUTTER_HIT_PX,
    top: -MARK_OVERHANG_PX,
    bottom: -MARK_OVERHANG_PX,
  };
  const line = (
    <span
      aria-hidden
      className={cn(
        "h-full border-l border-dashed transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
        active || focused ? "border-foreground" : "border-muted-foreground",
      )}
    />
  );
  const hint = S.chat.contextThresholdHover(humanizeTokens(shown));
  return (
    <>
      {editable ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                role="slider"
                tabIndex={0}
                aria-label={S.chat.contextThresholdCutter}
                aria-valuemin={MIN_COMPACTION_THRESHOLD}
                // A bogus `context_window` — small enough that core reads it as unconfigured and
                // derives the threshold from the assumed default instead — can leave the
                // threshold above the bar's own scale. The mark pins to the right edge; the
                // announced range has to hold the announced value all the same.
                aria-valuemax={Math.max(windowTokens, shown)}
                aria-valuenow={shown}
                aria-valuetext={humanizeTokens(shown)}
                onFocus={() => setFocused(true)}
                onBlur={() => {
                  setFocused(false);
                  onPending(null);
                }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onKeyDown={onKeyDown}
                style={box}
                className="absolute flex cursor-ew-resize touch-none justify-center outline-none"
              />
            }
          >
            {line}
          </TooltipTrigger>
          <TooltipContent>{hint}</TooltipContent>
        </Tooltip>
      ) : (
        // No config to write back to (the subagent composer): the mark is what it always was —
        // decorative, naming the threshold on hover, and nothing to focus.
        <Hint text={hint}>
          <div aria-hidden style={box} className="absolute flex justify-center">
            {line}
          </div>
        </Hint>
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
          className="absolute -bottom-6 rounded-sm bg-foreground px-1.5 py-0.5 text-xs whitespace-nowrap tabular-nums text-background"
        >
          {humanizeTokens(shown)}
        </span>
      )}
    </>
  );
}

/**
 * The confirmation a released cutter opens: what the threshold is now, what it would become,
 * and an editable number in case the drag landed near the intended value rather than on it.
 *
 * The field validates only what a threshold has to be — a whole number above zero. A value
 * above the model window is accepted on purpose (the Agent may move to a roomier model later),
 * and the hint says what the window will do to it in the meantime, naming the number rather
 * than only warning that one exists.
 */
function ThresholdDialog({
  agentName,
  current,
  proposed,
  contextWindow,
  busy,
  onClose,
  onConfirm,
}: {
  agentName: string;
  /** The threshold being replaced, as it stands right now. */
  current: number;
  /** What the gesture proposed; the field opens on it and stays editable. */
  proposed: number;
  contextWindow: number | undefined;
  busy: boolean;
  onClose: () => void;
  onConfirm: (tokens: number) => void;
}) {
  const [text, setText] = useState(String(proposed));
  const trimmed = text.trim();
  const valid = /^\d+$/.test(trimmed) && Number(trimmed) > 0;
  const tokens = valid ? Number(trimmed) : 0;
  const capped = valid ? thresholdCappedByWindow(tokens, contextWindow) : null;
  // Checked on Save (the kit's Forms pattern); after the first press, as the number changes.
  const [submitted, setSubmitted] = useState(false);
  const invalid = submitted && !valid;
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        // A write in flight finishes before the dialog can go: its result lands here.
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <form
          noValidate
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            setSubmitted(true);
            if (!valid) return inputRef.current?.focus();
            onConfirm(tokens);
          }}
        >
          <DialogHeader>
            <DialogTitle>{S.chat.contextThresholdTitle}</DialogTitle>
            <DialogDescription>
              {S.chat.contextThresholdBody(agentName, humanizeTokens(current))}
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={invalid || undefined}>
            <FieldLabel htmlFor={fieldId}>{S.chat.contextThresholdField}</FieldLabel>
            <Input
              ref={inputRef}
              id={fieldId}
              type="text"
              inputMode="numeric"
              autoFocus
              required
              aria-invalid={invalid || undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {invalid ? (
              <FieldError>{S.chat.contextThresholdInvalid}</FieldError>
            ) : capped !== null ? (
              <FieldDescription>
                {S.chat.contextThresholdCapped(humanizeTokens(capped))}
              </FieldDescription>
            ) : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
      <span className="shrink-0 font-medium tabular-nums">~{humanizeTokens(tokens)}</span>
      <span className="w-8 shrink-0 text-right text-muted-foreground tabular-nums">{percent}%</span>
    </>
  );
}
