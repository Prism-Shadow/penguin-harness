/**
 * How full the context is: a ring under the message box, and the panel it opens, which says what
 * the context is full of.
 *
 * Everything is a share of one amount, the room up to where compaction starts (contextFillBasis):
 * the ring, the header, the bar and every row, so the parts add up to the header and, with the
 * free room, to 100. What is used is measured; how it splits is the server's estimate, of which only
 * the shares are drawn. After a compaction nothing has been measured yet, which is not zero: the
 * ring is empty and the panel says so.
 *
 * The threshold can be moved from here (context-threshold.tsx). The panel stays open under that
 * dialog.
 *
 * The panel opens upwards, so a row that comes late pushes the others up: opening waits
 * OPEN_WAIT_MS for the answer, and then keeps room for as many ranked rows as the last one had.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
import {
  Context,
  ContextContent,
  ContextRing,
  ContextTrigger,
  PromptInputDetailsHint,
  Segmented,
  SegmentedItem,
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
} from "@prismshadow/penguin-web/internal";

import {
  CONTEXT_PART_KEYS,
  contextComposition,
  contextFill,
  formatShare,
  type ContextPartKey,
  type ContextShare,
} from "./context-parts";
import { ThresholdDialog, ThresholdMenu } from "./context-threshold";

/**
 * The narrowest a part is drawn in the bar (px): a mark for what is under half a per cent. No
 * wider, or a few tokens would look like a few thousand.
 */
const MIN_PIECE_PX = 2;

/** How long opening waits for the figures (ms): under what a hand notices. */
const OPEN_WAIT_MS = 120;

/** A ranked row: it reaches into the panel's padding, so its text stands under the title. */
const ROW = "-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-1 tabular-nums";

/** The fill of what no part has taken: the end of the bar, and its row's swatch. */
const FREE_FILL = "bg-foreground/12";

type PanelState =
  | { status: "loading" }
  | { status: "failed"; failure: ReactNode }
  | { status: "ready"; data: SessionContextResponse };

/** What the ranking lists. */
type RankingView = "tools" | "files";

/** The view picked last, for the next time the panel opens. */
let lastRankingView: RankingView = "tools";

/** How many rows the longer ranking had last, for a panel that opens before its figures: at most five. */
let lastRankingRows = 5;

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
  /** The Agent's threshold; without one the ring fills against the model's window. */
  compactionLimit?: number;
  unknown?: boolean;
  /** Without one (a subagent's box) there is no panel. */
  sessionId?: string;
  agentName?: string;
  /** Writes another threshold to the Agent; rejects when that failed, and has said so. */
  onChangeCompactionLimit?: (maxContextLength: number) => Promise<void>;
}) {
  const basis = contextFillBasis(compactionLimit, win);
  const pct = unknown ? 0 : now / basis;
  const { open, setOpen, state, reload } = useComposition(sessionId);
  /** The threshold being confirmed. The panel can't close meanwhile. */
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
      // The threshold the panel has read is the old one.
      reload();
    } catch {
      // Reported by the caller; the dialog stays open on its edited value.
    } finally {
      setSavingThreshold(false);
    }
  };

  const usageText = unknown
    ? S.chat.contextUnknown
    : `${S.chat.contextUsage} ${Math.round(pct * 100)}% · ${humanizeTokens(now)}/${humanizeTokens(basis)}`;
  const usedTokens = unknown ? undefined : now;

  if (sessionId === undefined) {
    return (
      <Context usedTokens={usedTokens} maxTokens={basis}>
        <Tooltip>
          <TooltipTrigger
            render={<span role="img" aria-label={usageText} className="tabular-nums" />}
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
 * Whether the panel is open, and its figures: read once as it opens, for the server reads a whole
 * Trace for them.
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
  // Another conversation's figures never show here.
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
  /** What the ring fills against, until the server has said the threshold. */
  fallbackBasis: number;
  contextWindow: number | undefined;
  unknown: boolean;
  /** Zero or less is off; undefined is not known. */
  compactionLimit: number | undefined;
  /** Absent where the threshold can't be changed. */
  onProposeThreshold: ((from: number, to: number) => void) | undefined;
}) {
  /** The row under the pointer: a part's key, `tool:<name>` or `file:<path>`. */
  const [hovered, setHovered] = useState<string | null>(null);
  /** A pressed part stays lit, with its piece of the bar, until it is pressed again. */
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
  // The server has just read the Agent's threshold; null means that none is in force.
  const basis = data?.compactionThreshold ?? fallbackBasis;
  const off = compactionLimit !== undefined && compactionLimit <= 0 && !data?.compactionThreshold;
  const known = compactionLimit !== undefined || data?.compactionThreshold != null;
  const unmeasured = unknown || data?.contextClosed === true;
  const loading = state.status === "loading";
  const composition = data === null ? null : contextComposition(data, now, basis);
  const ranked = composition && Math.max(composition.tools.length, composition.files.length);
  useEffect(() => {
    if (ranked) lastRankingRows = ranked;
  }, [ranked]);

  // Until the figures are in, the names stand there and the bar shows how much is taken.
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

      {/* The list below says the same, to the keyboard and a screen reader too. */}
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
 * The five tools or files that fill the most of it. Both lists stand in one place and one shows, so
 * the place is as high as the longer one.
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

function Hint({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="max-w-72">{text}</TooltipContent>
    </Tooltip>
  );
}

const PART_LABELS: Record<ContextPartKey, () => string> = {
  systemPrompt: () => S.chat.contextPartSystemPrompt,
  toolDefs: () => S.chat.contextPartToolDefs,
  userMessages: () => S.chat.contextPartUserMessages,
  assistantMessages: () => S.chat.contextPartAssistantMessages,
  toolRequests: () => S.chat.contextPartToolRequests,
  toolResults: () => S.chat.contextPartToolResults,
};

/** The tokens, and their share of the room up to compaction. */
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
