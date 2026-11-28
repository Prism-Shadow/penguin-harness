/**
 * Hero 3-scenario live protocol loop player for `/rsi-api`, mirroring `StreamPlayer`:
 * tabs pick `verified_push`, `partial_gaps`, or `conflict_rollback`; the left pane lists wire
 * calls (`GET`/`POST`/gate) as they arrive, while the right pane folds live source capability,
 * 5-domain visibility, gaps vs sync state, `v0 -> v1` score bars, 8-step proof count, conflict
 * detection, and write/rollback receipts.
 *
 * Every finished scenario renders invisibly in the same grid cell so switching tabs or stepping
 * through playback never shifts layout height below the hero.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { SitePill, SitePlaybackButton } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { ALL_DOMAINS, RSI_SCENARIOS } from "../lib/rsi-api-demo";
import {
  foldRsiScenario,
  rsiStepDelays,
  rsiStepLine,
  type RsiReplayState,
  type RsiStepLine,
} from "../lib/rsi-api-replay";
import {
  RSI_ERROR_TONE,
  RSI_FAMILY_TONES,
  toneForFamily,
  VISIBILITY_TONES,
} from "../lib/rsi-api-tones";
import { usePrefersReducedMotion } from "../lib/reduced-motion";

const REST_MS = 3000;

const LINES = RSI_SCENARIOS.map((scenario) => scenario.steps.map(rsiStepLine));
const FINISHED = RSI_SCENARIOS.map((scenario) =>
  foldRsiScenario(scenario.steps, scenario.steps.length, scenario.id),
);
const DELAYS = RSI_SCENARIOS.map((scenario) => rsiStepDelays(scenario.steps));

const PANE_LABEL = "text-xs font-semibold text-gray-500 dark:text-gray-400";

const LEGEND_ITEMS = [
  { key: "discovery", tone: RSI_FAMILY_TONES.discovery, dot: "bg-gray-500 dark:bg-gray-400" },
  { key: "traces", tone: RSI_FAMILY_TONES.traces, dot: "bg-brand-500" },
  { key: "hooks", tone: RSI_FAMILY_TONES.hooks, dot: "bg-amber-500" },
  { key: "skills", tone: RSI_FAMILY_TONES.skills, dot: "bg-emerald-500" },
  { key: "error", tone: RSI_ERROR_TONE, dot: "bg-red-500" },
] as const;

export function RsiLoopPlayer() {
  const still = usePrefersReducedMotion();
  const [index, setIndex] = useState(0);
  const scenario = RSI_SCENARIOS[index]!;
  const total = scenario.steps.length;
  const [count, setCount] = useState(total);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabsId = useId();

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.4 },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (visible && !playing && !still) {
      setPlaying(true);
      setCount(0);
    }
  }, [visible, playing, still]);

  useEffect(() => {
    if (!playing || still || paused || !visible) return;
    const timer = window.setTimeout(
      () => setCount((shown) => (shown < total ? shown + 1 : 0)),
      count < total ? DELAYS[index]![count]! : REST_MS,
    );
    return () => window.clearTimeout(timer);
  }, [playing, still, paused, visible, count, total, index]);

  const choose = (next: number) => {
    setIndex(next);
    setCount(still || paused ? RSI_SCENARIOS[next]!.steps.length : 0);
    setPlaying(!still);
  };

  const onTabKey = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + RSI_SCENARIOS.length) % RSI_SCENARIOS.length;
    choose(next);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };

  const lines = LINES[index]!.slice(0, count);
  const state = useMemo(
    () => foldRsiScenario(scenario.steps, count, scenario.id),
    [scenario, count],
  );
  const P = S.rsiApi.player;

  return (
    <div ref={rootRef}>
      <div className="overflow-hidden rounded-lg border border-gray-200 bg-gray-50 text-left dark:border-gray-800 dark:bg-gray-900">
        <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 px-2 pt-1.5 dark:border-gray-800">
          <div
            ref={tabsRef}
            role="tablist"
            aria-label={P.label}
            className="flex flex-wrap gap-1"
            onKeyDown={onTabKey}
          >
            {RSI_SCENARIOS.map((candidate, i) => (
              <button
                key={candidate.id}
                type="button"
                role="tab"
                id={`${tabsId}-tab-${candidate.id}`}
                aria-controls={`${tabsId}-panel`}
                aria-selected={i === index}
                tabIndex={i === index ? 0 : -1}
                onClick={() => choose(i)}
                className="rounded-t-md border-b-2 border-transparent px-2.5 py-1 text-sm text-gray-500 transition-colors hover:text-gray-900 aria-selected:border-brand-600 aria-selected:font-medium aria-selected:text-brand-700 dark:text-gray-400 dark:hover:text-gray-100 dark:aria-selected:border-brand-400 dark:aria-selected:text-brand-300"
              >
                {P.scenarios[candidate.id]}
              </button>
            ))}
          </div>
          {!still && (
            <SitePlaybackButton
              paused={paused}
              onPausedChange={setPaused}
              labels={P}
              className="mb-1 ml-auto"
            />
          )}
        </div>

        <div
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={`${tabsId}-tab-${scenario.id}`}
          className="grid"
        >
          {RSI_SCENARIOS.map((_, i) => (
            <div key={i} aria-hidden="true" className="invisible col-start-1 row-start-1">
              <PlayerPanel index={i} lines={LINES[i]!} state={FINISHED[i]!} />
            </div>
          ))}
          <div className="col-start-1 row-start-1">
            <PlayerPanel index={index} lines={lines} state={state} live />
          </div>
        </div>
      </div>
    </div>
  );
}

function PlayerPanel({
  index,
  lines,
  state,
  live = false,
}: {
  index: number;
  lines: readonly RsiStepLine[];
  state: RsiReplayState;
  live?: boolean;
}) {
  const P = S.rsiApi.player;
  const contextLines = RSI_SCENARIOS[index]!.contextLines;
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-gray-200 bg-white/70 px-3 py-2 font-mono text-xs leading-5 text-gray-700 dark:border-gray-800 dark:bg-gray-950/60 dark:text-gray-300">
        {contextLines.map((line) => (
          <p key={line} className="truncate">
            {line}
          </p>
        ))}
      </div>

      <div className="grid flex-1 gap-px bg-gray-200 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] dark:bg-gray-800">
        <section className="min-w-0 bg-gray-50 px-3 pt-2 pb-2 dark:bg-gray-900">
          <h3 className={PANE_LABEL}>{P.wireLabel}</h3>
          <ol aria-live="off" className="mt-1.5 space-y-1 font-mono text-xs">
            {lines.map((line, i) => (
              <WireStepRow key={live ? line.id : `${index}-${i}`} line={line} />
            ))}
          </ol>
        </section>

        <section className="min-w-0 bg-gray-50 px-3 pt-2 pb-2 dark:bg-gray-900">
          <h3 className={PANE_LABEL}>{P.stateLabel}</h3>
          <div className="mt-1.5 space-y-2 text-xs">
            <AssembledState state={state} />
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-200 bg-gray-50 px-3 py-1.5 text-xs dark:border-gray-800 dark:bg-gray-900">
        {LEGEND_ITEMS.map((item) => (
          <span key={item.key} className={`inline-flex items-center gap-1.5 ${item.tone.soft}`}>
            <span aria-hidden="true" className={`h-2 w-2 rounded-sm ${item.dot}`} />
            {P.legend[item.key]}
          </span>
        ))}
      </div>
    </div>
  );
}

function WireStepRow({ line }: { line: RsiStepLine }) {
  const tone = toneForFamily(line.family);
  return (
    <li className={`rounded-sm px-2 py-1 leading-5 ${tone.ground}`}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-gray-400 tabular-nums dark:text-gray-500">{line.index + 1}.</span>
        <span className={`font-semibold ${tone.ink}`}>{line.methodLabel}</span>
        <span className="min-w-0 flex-1 truncate text-gray-900 dark:text-gray-100">
          {line.route}
        </span>
        <span className={`font-semibold tabular-nums ${tone.ink}`}>{line.statusLabel}</span>
      </div>
      <p className="pl-4 text-xs break-words text-gray-600 dark:text-gray-300">{line.summary}</p>
    </li>
  );
}

function AssembledState({ state }: { state: RsiReplayState }) {
  const P = S.rsiApi.player;
  return (
    <>
      {state.source && (
        <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-800 dark:bg-gray-950">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-gray-500 dark:text-gray-400">{P.sourceLabel}</span>
            <SitePill tone="brand-outline">{P.accessLevels[state.source.accessLevel]}</SitePill>
          </div>
          <p className="mt-1 font-mono text-gray-900 dark:text-gray-100">
            {state.source.sourceId} ({state.source.harnessType})
          </p>
        </div>
      )}

      {state.visibility && (
        <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-800 dark:bg-gray-950">
          <p className="text-gray-500 dark:text-gray-400">{P.domainsLabel}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {ALL_DOMAINS.map((domain) => {
              const vis = state.visibility![domain];
              const tone = VISIBILITY_TONES[vis];
              return (
                <span
                  key={domain}
                  className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono text-xs ${tone.ground} ${tone.ink}`}
                >
                  <span>{P.domains[domain]}</span>
                  <span>{P.visibility[vis]}</span>
                </span>
              );
            })}
          </div>
          {state.visibility.raw_log === "unknown" && (
            <p className="mt-1.5 text-xs text-gray-600 dark:text-gray-300">{P.unknownRule}</p>
          )}
        </div>
      )}

      {(state.omittedFields.length > 0 || state.gaps.length > 0) && (
        <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-800 dark:bg-gray-950">
          {state.omittedFields.length > 0 && (
            <p className="text-gray-700 dark:text-gray-200">
              <span className="text-gray-500 dark:text-gray-400">{P.omittedLabel}: </span>
              <span className="font-mono">{state.omittedFields.join(", ")}</span>
            </p>
          )}
          {state.gaps.length > 0 && (
            <div className="mt-1 space-y-0.5">
              <p className="text-gray-500 dark:text-gray-400">{P.gapsLabel}</p>
              {state.gaps.map((gap) => (
                <p key={gap.domain} className="font-mono text-gray-800 dark:text-gray-200">
                  {gap.domain}: {gap.reason}
                  {gap.detail?.note ? ` (${gap.detail.note})` : ""}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {state.sync && (
        <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-800 dark:bg-gray-950">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-gray-500 dark:text-gray-400">{P.syncLabel}</span>
            <span className="font-medium text-gray-900 tabular-nums dark:text-gray-100">
              {P.syncStates[state.sync.state]}
              {state.sync.storedRevision !== null ? ` (rev ${state.sync.storedRevision})` : ""}
            </span>
          </div>
          {state.sync.pendingCount !== null && state.sync.pendingCount > 0 && (
            <p className="mt-1 font-mono text-amber-700 tabular-nums dark:text-amber-300">
              {P.pendingLabel(state.sync.pendingCount)}
              {state.sync.hookStatus ? ` / ${state.sync.hookStatus}` : ""}
            </p>
          )}
        </div>
      )}

      {state.proof && (
        <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-800 dark:bg-gray-950">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-gray-500 dark:text-gray-400">{P.proofLabel}</span>
            <SitePill tone="teal">{state.proof.gateDecision}</SitePill>
          </div>
          <p className="mt-1 font-medium text-emerald-700 tabular-nums dark:text-emerald-300">
            {P.proofStepsCount(state.proof.stepsPassed, state.proof.stepsTotal)}
          </p>
          <p className="mt-0.5 font-mono text-gray-700 tabular-nums dark:text-gray-300">
            {P.scoreCompare(
              state.proof.baselineScore,
              state.proof.candidateScore,
              state.proof.deltaScore,
            )}
          </p>
          <div className="mt-1.5 space-y-1 font-mono text-xs tabular-nums">
            <ScoreBar
              label="v0"
              value={state.proof.baselineScore}
              tone="bg-gray-400 dark:bg-gray-500"
            />
            <ScoreBar label="v1" value={state.proof.candidateScore} tone="bg-brand-500" />
          </div>
        </div>
      )}

      {state.conflict && (
        <div className={`rounded-md px-2.5 py-1.5 ${RSI_ERROR_TONE.ground}`}>
          <p className={`font-semibold ${RSI_ERROR_TONE.ink}`}>
            {P.conflictLabel}: <span className="font-mono">{state.conflict.code}</span>
          </p>
          <p className="mt-0.5 font-mono text-gray-700 dark:text-gray-200">
            {P.conflictDetail(state.conflict.expectedBaseHash, state.conflict.actualCurrentHash)}
          </p>
          {state.conflict.resolvedByPullHash && (
            <p className="mt-0.5 font-mono text-emerald-700 dark:text-emerald-300">
              {P.refreshedLabel(state.conflict.resolvedByPullHash)}
            </p>
          )}
        </div>
      )}

      {state.receipt && (state.receipt.backupId || state.receipt.restored.length > 0) && (
        <div className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 dark:border-gray-800 dark:bg-gray-950">
          <p className="text-gray-500 dark:text-gray-400">{P.receiptLabel}</p>
          <p className="mt-0.5 font-mono text-gray-900 dark:text-gray-100">
            {state.receipt.backupId ? `${P.backupLabel}: ${state.receipt.backupId}` : ""}
            {state.receipt.trustState ? ` (${state.receipt.trustState})` : ""}
          </p>
          {state.receipt.restored.length > 0 && (
            <p className="mt-0.5 font-mono text-emerald-700 dark:text-emerald-300">
              {P.restoredLabel}: {state.receipt.restored.join(", ")}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function ScoreBar({ label, value, tone }: { label: string; value: number; tone: string }) {
  const width = Math.max(2, Math.min(100, value));
  return (
    <div className="grid grid-cols-[2.5ch_minmax(0,1fr)_5ch] items-center gap-x-2">
      <span className="text-gray-500 dark:text-gray-400">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-sm bg-gray-100 dark:bg-gray-800">
        <span
          className={`amsp-bar block h-full rounded-sm ${tone}`}
          style={{ width: `${width}%` }}
        />
      </span>
      <span className="text-right text-gray-700 dark:text-gray-200">{value.toFixed(1)}</span>
    </div>
  );
}
