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
 * occupies the most of it, and the files the file tools named; the ranking's own switch picks
 * which of the two it lists. Those figures come from a character heuristic, not a tokenizer (this
 * project bundles none), so only their **shares** are used: each part is drawn as its share of
 * `now`, the measured occupancy the ring itself shows. The parts therefore always add up to the
 * figure in the panel header, and the estimate's absolute error never reaches the display; the
 * header's hint says which figure is measured and which are estimated.
 *
 * **One scale for everything**: the room up to where compaction starts, the ring's basis. The
 * header's per cent, the bar and every per cent under it are shares of that room, so the parts
 * add up to the header and, with the free room, to 100. (Until 12-23 the bar ran to the model's
 * window and the list counted against what was used: a sliver of 4% under a header of 15%, beside
 * a row of 62%.) Each part has a hue of its own (context-parts.ts) and at least MIN_PIECE_PX of
 * the bar, so the smallest can still be found. While the panel is open the server's own reading of
 * the threshold wins over the client's: both come from the same derivation, so they differ only
 * when the Agent's config changed after this page loaded.
 *
 * Pointing at a piece or its row links the two: the row lights up and the other pieces fade.
 * Pressing either pins that link until it is pressed again or another part is picked — the pinned
 * row carries a ring as well as the wash, so it does not read as a hover that happened to stay.
 *
 * Two rows under the bar name what it cannot show: the threshold, and the model's window. The
 * threshold's row is also the control that moves it: a menu of round sizes, the most this model
 * allows, and "Other…". A pick opens a confirmation carrying an editable number — a menu must not
 * rewrite an Agent's configuration on its own, and the dialog is also where any other number, one
 * above the window included, is typed deliberately. Confirming writes the Agent's
 * `compaction.max_context_length` and it applies to this conversation at once, without waiting for
 * a compaction to rotate the context. While the dialog is open the panel's own dismissal stands
 * down: the dialog's overlay would otherwise read as a click outside the panel.
 *
 * The panel is as high as what it holds. It opens upwards, so a row that arrives late pushes all the
 * others up: opening waits OPEN_WAIT_MS for the answer, which is usually there by then, and a panel
 * that opens before it keeps room for as many ranked rows as the last answer had. The ranking keeps
 * the room of its longer list, so nothing moves from tools to files.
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
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { ChevronDownIcon } from "lucide-react";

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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  PromptInputDetailsHint,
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
  S,
  contextFillBasis,
  failureNode,
  getSessionContext,
  humanizeTokens,
  resolveContextWindow,
  thresholdCappedByWindow,
  thresholdChoices,
} from "@prismshadow/penguin-web/internal";

import {
  CONTEXT_PART_KEYS,
  contextComposition,
  contextFill,
  formatShare,
  type ContextPartKey,
  type ContextShare,
} from "./context-parts";

/**
 * The narrowest a part is drawn in the bar (px): a mark for what is under half a per cent. No
 * wider, or a few tokens would look like a few thousand.
 */
const MIN_PIECE_PX = 2;

/** How long opening waits for the figures (ms): under what a hand notices. */
const OPEN_WAIT_MS = 120;

/** A list row of the panel: it bleeds into the panel's padding, so its text stands on the title's x. */
const ROW = "-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-1 tabular-nums";

/** The fill of what no part has taken: the end of the bar, and its row's swatch. */
const FREE_FILL = "bg-foreground/12";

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

/** How many rows the longer ranking had last, for a panel that opens before its figures: at most five. */
let lastRankingRows = 5;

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
   * leaves the threshold's row a readout: a composer with no Agent config to write back to must
   * not offer to change one.
   */
  onChangeCompactionLimit?: (maxContextLength: number) => Promise<void>;
}) {
  const basis = contextFillBasis(compactionLimit, win);
  const pct = unknown ? 0 : now / basis;
  const { open, setOpen, state, reload } = useComposition(sessionId);
  // The threshold being confirmed, held here rather than inside the panel because the panel's own
  // dismissal has to stand down while the dialog above it is open.
  const [proposal, setProposal] = useState<{ from: number; to: number } | null>(null);
  const [savingThreshold, setSavingThreshold] = useState(false);
  const onOpenChange = (next: boolean): void => {
    if (!next && proposal !== null) return;
    setOpen(next);
  };
  const confirmThreshold = async (tokens: number): Promise<void> => {
    if (!onChangeCompactionLimit) return;
    setSavingThreshold(true);
    try {
      await onChangeCompactionLimit(tokens);
      setProposal(null);
      // The panel's data is a snapshot from when it opened, and its `compactionThreshold` would
      // otherwise keep overriding the fresher value the config refetch just produced.
      reload();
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

  if (sessionId === undefined) {
    return (
      <Context usedTokens={usedTokens} maxTokens={basis}>
        <Tooltip>
          <TooltipTrigger
            render={
              // The subagent composer's readout, which opens no panel.
              <span role="img" aria-label={usageText} className="tabular-nums" />
            }
          >
            <ContextRing className="size-4" />
            {/* Room for two digits, as in the kit's ContextTrigger. */}
            <span className="inline-grid after:invisible after:h-0 after:content-['00%']">
              {unknown ? "–" : `${Math.round(pct * 100)}%`}
            </span>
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
          <TooltipTrigger render={<ContextTrigger openOnHover={false} aria-label={usageText} />}>
            {null}
          </TooltipTrigger>
          <PromptInputDetailsHint>{usageText}</PromptInputDetailsHint>
        </Tooltip>
        <ContextContent
          align="start"
          aria-label={S.chat.contextComposition}
          className="max-h-(--available-height) w-68 overflow-y-auto p-3 text-xs"
        >
          <ContextPanel
            state={state}
            now={now}
            fallbackBasis={basis}
            contextWindow={win}
            unknown={unknown}
            compactionLimit={compactionLimit}
            onProposeThreshold={
              onChangeCompactionLimit !== undefined && compactionLimit !== undefined
                ? (from, to) => setProposal({ from, to })
                : undefined
            }
          />
        </ContextContent>
      </Context>
      {proposal !== null && (
        <ThresholdDialog
          agentName={agentName ?? ""}
          current={proposal.from}
          proposed={proposal.to}
          contextWindow={win}
          busy={savingThreshold}
          onClose={() => setProposal(null)}
          onConfirm={confirmThreshold}
        />
      )}
    </>
  );
}

/**
 * The panel's figures and whether it is open. A snapshot taken when it opens, not a live counter:
 * the endpoint re-reads a whole Trace shard, so polling it through a streaming run is not free,
 * and neither is reading it for a passing pointer. Opening asks first and shows the panel with the
 * answer, or after OPEN_WAIT_MS without it.
 */
function useComposition(sessionId: string | undefined) {
  const [open, setOpenNow] = useState(false);
  const [state, setState] = useState<PanelState>({ status: "loading" });
  /** The newest read; an older one that answers late is dropped. */
  const readRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const read = useCallback(
    (then?: () => void) => {
      if (sessionId === undefined) return;
      const mine = ++readRef.current;
      getSessionContext(sessionId)
        .then(
          (data): PanelState => ({ status: "ready", data }),
          (err: unknown): PanelState => ({
            status: "failed",
            failure: failureNode(err, {
              text: S.chat.contextBreakdownFailed,
              what: "the context composition could not be read",
            }),
          }),
        )
        .then((next) => {
          if (mine !== readRef.current) return;
          setState(next);
          then?.();
        });
    },
    [sessionId],
  );
  const setOpen = useCallback(
    (next: boolean) => {
      clearTimeout(timerRef.current);
      if (!next) {
        readRef.current += 1;
        setOpenNow(false);
        return;
      }
      setState({ status: "loading" });
      const show = () => {
        clearTimeout(timerRef.current);
        setOpenNow(true);
      };
      read(show);
      timerRef.current = setTimeout(show, OPEN_WAIT_MS);
    },
    [read],
  );
  // Another conversation's figures never show under this one's ring.
  useEffect(() => () => setOpen(false), [setOpen]);
  const reload = useCallback(() => read(), [read]);
  return { open, setOpen, state, reload };
}

function ContextPanel({
  state,
  now,
  fallbackBasis,
  contextWindow,
  unknown,
  compactionLimit,
  onProposeThreshold,
}: {
  state: PanelState;
  now: number;
  /** The ring's own basis, shown until the server's reading of the threshold arrives. */
  fallbackBasis: number;
  /** The model's context window as configured, if it is. */
  contextWindow: number | undefined;
  unknown: boolean;
  /** The Agent's configured threshold: zero or less is "off", undefined is "not known here". */
  compactionLimit: number | undefined;
  /** Opens the confirmation; left out where the threshold cannot be written. */
  onProposeThreshold: ((from: number, to: number) => void) | undefined;
}) {
  // Row id under the pointer — a part key, or `tool:<name>` / `file:<path>` for the ranking
  // below. One piece of state for both lists, so a hovered ranking row cannot also dim the bar
  // it has no piece in.
  const [hovered, setHovered] = useState<string | null>(null);
  // A click pins a part's highlight — the piece and its row together — until the same part is
  // clicked again or another one is picked, so a reader can hold a highlight while moving the
  // pointer elsewhere; a hover still wins while it lasts.
  const [pinned, setPinned] = useState<string | null>(null);
  const togglePinned = (key: string): void =>
    setPinned((current) => (current === key ? null : key));
  const lit = hovered ?? pinned;
  const [ranking, setRanking] = useState<RankingView>(lastRankingView);
  const pickRanking = (view: RankingView) => {
    lastRankingView = view;
    setRanking(view);
  };
  const data = state.status === "ready" ? state.data : null;
  // The server re-reads the Agent's config from disk when the panel opens, so its threshold is
  // the fresher of the two; the client's is the same derivation over the config this page
  // loaded with. Null means no threshold is in force (compaction off, or past the window), and
  // then the ring's own fallback is what everything is drawn against.
  const basis = data?.compactionThreshold ?? fallbackBasis;
  const off = compactionLimit !== undefined && compactionLimit <= 0 && !data?.compactionThreshold;
  const known = compactionLimit !== undefined || data?.compactionThreshold != null;
  // `contextClosed` is the server seeing what `unknown` reports from the stream: a completed
  // compaction, and no measurement of the new context yet. Both say the occupancy is unknown
  // rather than zero, so both render `—` instead of describing a context that no longer exists.
  const unmeasured = unknown || data?.contextClosed === true;
  const loading = state.status === "loading";
  const composition = data === null ? null : contextComposition(data, now, basis);
  const ranked = composition && Math.max(composition.tools.length, composition.files.length);
  useEffect(() => {
    if (ranked) lastRankingRows = ranked;
  }, [ranked]);

  // While the figures are on their way the list stands there with its names, and the bar shows
  // the one thing already known: how much is taken.
  const rows: { key: string; label: string; fill: string; share: ContextShare | null }[] = [
    ...CONTEXT_PART_KEYS.map((key) => {
      const part = composition?.parts.find((p) => p.key === key);
      return {
        key,
        label: PART_LABELS[key](),
        fill: part?.color ?? "bg-muted-foreground/40",
        share: part ?? null,
      };
    }),
    { key: "free", label: S.chat.contextFree, fill: FREE_FILL, share: composition?.free ?? null },
  ];
  // The bar stands there with no figures too, or an answer that fails would move every row.
  const taken = unmeasured ? 0 : now;
  const pieces =
    composition === null || unmeasured
      ? [
          { key: "used", fill: "bg-muted-foreground/40", tokens: taken },
          { key: "rest", fill: FREE_FILL, tokens: Math.max(0, basis - taken) },
        ]
      : rows.map((r) => ({ key: r.key, fill: r.fill, tokens: r.share?.tokens ?? 0 }));
  const litPiece = pieces.some((p) => p.key === lit && p.tokens > 0) ? lit : null;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Hint text={S.chat.contextEstimateHint}>
          <span className="flex items-baseline gap-1.5">
            <span className="text-muted-foreground">{S.chat.contextUsage}</span>
            <span className="text-sm font-semibold tabular-nums">
              {unmeasured ? "—" : formatShare({ tokens: now, percent: contextFill(now, basis) })}
            </span>
          </span>
        </Hint>
        <span className="whitespace-nowrap text-muted-foreground tabular-nums">
          {unmeasured ? "—" : humanizeTokens(now)} / {humanizeTokens(basis)}
        </span>
      </div>

      {/* Decorative: the list below carries every figure and is where the keyboard reaches a part,
          so the bar is hidden from assistive tech and stays mouse-only. */}
      <div aria-hidden className="mt-2 flex h-2 gap-px">
        {pieces.map((p) =>
          p.tokens > 0 ? (
            // ui-allow clickable-box: a shortcut for the mouse; the legend's row below is the button
            <span
              key={p.key}
              onMouseEnter={() => setHovered(p.key)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => togglePinned(p.key)}
              style={{ flex: `${p.tokens} 0 0px`, minWidth: MIN_PIECE_PX }}
              className={cn(
                "rounded-xs transition-opacity",
                p.fill,
                litPiece !== null && litPiece !== p.key && "opacity-25",
              )}
            />
          ) : null,
        )}
      </div>

      <dl className="mt-2">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <dt className="text-muted-foreground">{S.chat.contextThreshold}</dt>
          {/* The menu's arrow ends on the figures' edge; its wash hangs over by the padding. */}
          <dd className={cn("tabular-nums", !off && onProposeThreshold && "-me-2")}>
            {off ? (
              S.chat.contextThresholdOff
            ) : onProposeThreshold !== undefined ? (
              <ThresholdMenu
                inForce={basis}
                contextWindow={contextWindow}
                onPropose={(to) => onProposeThreshold(basis, to)}
              />
            ) : known ? (
              humanizeTokens(basis)
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div className="flex min-h-6 items-center justify-between gap-3">
          <dt className="text-muted-foreground">{S.chat.contextWindow}</dt>
          <dd className="tabular-nums">{humanizeTokens(resolveContextWindow(contextWindow))}</dd>
        </div>
      </dl>

      {unmeasured ? (
        <p className="mt-2 leading-relaxed text-muted-foreground">{S.chat.contextUnknownHint}</p>
      ) : state.status === "failed" ? (
        <p className="mt-2 text-muted-foreground">{state.failure}</p>
      ) : !loading && composition === null ? (
        <p className="mt-2 text-muted-foreground">{S.chat.contextBreakdownEmpty}</p>
      ) : (
        <>
          <ul aria-busy={loading || undefined} className="mt-1.5 flex flex-col border-t pt-1.5">
            {rows.map((r) => (
              <li key={r.key}>
                <Toggle
                  size="xs"
                  align="start"
                  pressed={pinned === r.key}
                  onPressedChange={() => togglePinned(r.key)}
                  onMouseEnter={() => setHovered(r.key)}
                  onMouseLeave={() => setHovered(null)}
                  // By keyboard only: opening the panel may hand its focus to a row.
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) setHovered(r.key);
                  }}
                  onBlur={() => setHovered(null)}
                  // Lit from the bar too: hovering a piece lights its row.
                  data-highlighted={lit === r.key ? "" : undefined}
                  className="-mx-1.5 w-[calc(100%+--spacing(3))] gap-2 tabular-nums"
                >
                  <span aria-hidden className={cn("size-3 shrink-0 rounded-xs", r.fill)} />
                  {/* Wraps where a narrow window and large text leave no room; never cut. */}
                  <span className="min-w-0 flex-1 text-start">{r.label}</span>
                  <ShareFigures share={r.share} />
                </Toggle>
              </li>
            ))}
          </ul>
          {(composition === null || composition.tools.length > 0) && (
            <Ranking
              view={ranking}
              onPick={pickRanking}
              rows={
                composition && {
                  tools: composition.tools.map((t) => ({
                    key: `tool:${t.name}`,
                    label: t.name,
                    path: undefined,
                    share: t,
                  })),
                  // Two files can share a name; the path settles which is which on hover rather
                  // than trailing after every row.
                  files: composition.files.map((f) => ({
                    key: `file:${f.path}`,
                    label: f.name,
                    path: f.path,
                    share: f,
                  })),
                }
              }
              hovered={hovered}
              onHover={setHovered}
            />
          )}
        </>
      )}
    </div>
  );
}

interface RankedRow {
  key: string;
  label: string;
  path: string | undefined;
  share: ContextShare;
}

/**
 * The Top 5 of what fills the context: tools or files. The heading names the ranking on show and
 * its tooltip says what it is ordered by; the segmented switch beside it swaps both. A context
 * with tool traffic but no file traffic keeps the switch, so the Files view can say so itself.
 * Both lists stand in one place and one of them shows, so the place is as high as the longer one.
 * The rows share the parts' grid, without a swatch (they have no piece) and without a pin.
 */
function Ranking({
  view,
  onPick,
  rows,
  hovered,
  onHover,
}: {
  view: RankingView;
  onPick: (view: RankingView) => void;
  /** Null while the figures are on their way. */
  rows: Record<RankingView, RankedRow[]> | null;
  hovered: string | null;
  onHover: (key: string | null) => void;
}) {
  return (
    <>
      <div className="mt-2 flex items-center justify-start gap-2 border-t pt-1.5">
        <Hint text={view === "tools" ? S.chat.contextTopToolsHint : S.chat.contextTopFilesHint}>
          <p className="min-w-0 truncate text-muted-foreground">
            {view === "tools" ? S.chat.contextTopTools : S.chat.contextTopFiles}
          </p>
        </Hint>
        {/* A switch, not column heads: it sits right after the title, clear of the
            figure columns, and the chosen view is a filled segment however it was reached. */}
        <Segmented
          size="sm"
          aria-label={S.chat.contextRankLabel}
          value={view}
          onValueChange={(next) => onPick(next as RankingView)}
          className="shrink-0"
        >
          {RANKING_VIEWS.map(({ view: v, label }) => (
            <SegmentedItem key={v} value={v}>
              {label()}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <div className="mt-1 grid">
        {rows === null ? (
          <ul>
            {Array.from({ length: lastRankingRows }, (_, i) => (
              <li key={i} className={ROW}>
                {i === 0 ? S.common.loading : "\u00a0"}
              </li>
            ))}
          </ul>
        ) : (
          RANKING_VIEWS.map(({ view: v }) => (
            <div
              key={v}
              inert={v !== view}
              className={cn("col-start-1 row-start-1 min-w-0", v !== view && "invisible")}
            >
              {rows[v].length === 0 ? (
                <p className="text-muted-foreground">
                  {v === "tools" ? S.chat.contextNoToolTraffic : S.chat.contextNoFileTraffic}
                </p>
              ) : (
                <ul>
                  {rows[v].map((row) => (
                    <RankedItem
                      key={row.key}
                      row={row}
                      lit={hovered === row.key}
                      onHover={onHover}
                    />
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
    </>
  );
}

function RankedItem({
  row,
  lit,
  onHover,
}: {
  row: RankedRow;
  lit: boolean;
  onHover: (key: string | null) => void;
}) {
  const item = (
    // ui-allow hand-box: a line of figures lit while it is read; it takes no click, so it is no row of a list
    <li
      onMouseEnter={() => onHover(row.key)}
      onMouseLeave={() => onHover(null)}
      className={cn(ROW, "transition-colors", lit && "bg-accent text-accent-foreground")}
    >
      <span className="min-w-0 flex-1 truncate">{row.label}</span>
      <ShareFigures share={row.share} />
    </li>
  );
  return row.path === undefined ? item : <Hint text={row.path}>{item}</Hint>;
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
 * The threshold in force, and the menu that moves it. A pick is a proposal: the confirmation
 * writes it, and there it can still be edited. "Other…" opens the same confirmation on the value
 * in force, for a number the menu does not have.
 */
function ThresholdMenu({
  inForce,
  contextWindow,
  onPropose,
}: {
  inForce: number;
  contextWindow: number | undefined;
  onPropose: (tokens: number) => void;
}) {
  const { values, max } = thresholdChoices(inForce, contextWindow);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="font-normal tabular-nums"
            aria-label={`${S.chat.contextThreshold} ${humanizeTokens(inForce)}`}
          />
        }
      >
        {humanizeTokens(inForce)}
        <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuRadioGroup
          value={inForce}
          onValueChange={(v) => {
            // The size in force again is no change to confirm.
            if (v !== inForce) onPropose(v as number);
          }}
        >
          {values.map((n) => (
            <DropdownMenuRadioItem key={n} value={n} closeOnClick className="tabular-nums">
              {humanizeTokens(n)}{" "}
              {n === max && (
                <span className="ms-2 text-xs text-muted-foreground">
                  {S.chat.contextThresholdMax}
                </span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onPropose(inForce)}>
          {S.chat.contextThresholdOther}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The confirmation a pick in the threshold's menu opens: what the threshold is now, what it would
 * become, and an editable number for a value the menu does not have.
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
  /** What the menu proposed; the field opens on it and stays editable. */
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

/** A row's figures after its label: the tokens, and their share of the room up to compaction. */
function ShareFigures({ share }: { share: ContextShare | null }) {
  return (
    <>
      <span className="shrink-0 font-medium">{share ? humanizeTokens(share.tokens) : ""}</span>
      <span className="w-10 shrink-0 text-right text-muted-foreground">
        {share ? formatShare(share) : ""}
      </span>
    </>
  );
}
