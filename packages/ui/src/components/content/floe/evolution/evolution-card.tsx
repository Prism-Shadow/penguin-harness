/**
 * A run of Self-Evolution Mode as one object: did the Agent get better, by how much, which
 * version is it on, and what did it learn — in that order, before anything else.
 *
 * The outcome is said the same way whatever it is: one quiet tag, one sentence, one size, one
 * place. "Rolled back" is as plain as "Upgraded", because a run that found nothing to keep is a
 * normal result and not a footnote. Only the colour and the words differ.
 *
 * Then the gain: the score before and after, and what is better in plain words. What the reader
 * needs to believe it follows: that every point is an opinion when nothing was measured, the
 * chart, and what the Agent learned. The evidence
 * (the points, the check, the reasons of earlier attempts, the causes) is one fold away. While the
 * run goes on the same card shows where it stands, and a fact it does not know yet is absent
 * rather than zero. The buttons a report ends with are the card's own foot (`actions`).
 *
 * The result and the version are two answers. A result can be better and with the reader while the
 * lesson was not kept; the headline then says both. A run may also give them one after the other,
 * in two reports: first the result, whose card says what the run does next in words that stay true
 * once it is over or if it never got there; then only what became of the version, without a score
 * or a chart, since the reader has them above. And the scores can be about a harder task than
 * the reader's own: each place that shows them says so.
 *
 * The report is a record: an upgrade that was taken back later (`undone`) is said beside it, and
 * nothing in it is rewritten.
 */
import { evolutionCheckResult, formatChange, judgedBlind } from "@prismshadow/floe";
import type { FloeEvolutionProps } from "@prismshadow/floe";
import type { ReactNode } from "react";
import { Badge } from "../../../feedback/badge/badge";
import { StagedProgress } from "../../../feedback/staged-progress/staged-progress";
import { Skeleton } from "../../../feedback/skeleton/skeleton";
import type { ToneName } from "../../../../tokens";
import { FloeDetails } from "../containers";
import { useFloeHost, useFloeStrings } from "../host";
import { Plate } from "../plate";
import { Change } from "../stat";
import type { FloeStrings } from "../strings";
import { Gains } from "./gains";
import { EVOLUTION_STAGES, evolutionView } from "./evolution-model";
import type { EvolutionState, EvolutionView } from "./evolution-model";
import { ScoreChart, figure, scoreSeries } from "./score-chart";
import { ScoreTable } from "./score-table";

type Outcome = Exclude<EvolutionState, "running" | "result"> | "better" | "corrected";
const OUTCOME: Readonly<Record<Outcome, ToneName>> = {
  better: "success",
  corrected: "success",
  improved: "success",
  rolled_back: "attention",
  kept: "neutral",
};

function sentenceOf(
  view: EvolutionView,
  t: FloeStrings["evolution"],
  version: string | undefined,
  { agent, better, check, task, situations }: FloeEvolutionProps,
): string {
  if (view.state === "running") return t.doing[view.stage ?? "baseline"];
  if (view.state === "result") return t.result.confirmed;
  if (view.versionOnly) {
    return view.state === "improved"
      ? t.result.upgraded(agent?.from, agent?.to)
      : t.result.stays(version);
  }
  if (view.betterOnly) return t.result.better(task !== undefined, version);
  if (view.state === "rolled_back") {
    if (view.reason === "check") return t.result.checkWorse(check?.kind ?? "sibling", version);
    return (view.reason === "not_higher" ? t.result.notHigher : t.result.notConfirmed)(version);
  }
  if (view.state === "improved") return t.result.improved(task !== undefined, version);
  // Full marks say what this review found, not that the answer is beyond question.
  const { total } = view;
  if (situations) return better.length > 0 ? t.situations.mended : t.result.kept;
  if (view.state === "kept" && total?.from !== undefined && total.from >= total.max) {
    return t.result.noPointsLost;
  }
  return t.result.kept;
}

/** The words of a report whose figures are situations handled, and not points. */
const inSituations = (words: FloeStrings["evolution"]): FloeStrings["evolution"] => {
  const { result, ...rest } = words.situations;
  return { ...words, ...rest, result: { ...words.result, ...result } };
};

export function EvolutionCard({
  actions,
  more,
  busy = false,
  undone = false,
  ...props
}: FloeEvolutionProps & {
  actions?: ReactNode;
  /** The reply's own account of how the run was checked, under the card's details. */
  more?: ReactNode;
  busy?: boolean;
  /** The upgrade this report tells of was taken back after it. */
  undone?: boolean;
}) {
  const t = useFloeStrings();
  const { lang } = useFloeHost();
  const e = props.situations ? inSituations(t.evolution) : t.evolution;
  const view = evolutionView(props, lang);
  const { state, versionOnly, total, shownIndex, trials, opinion, rounds, versions } = view;
  const series = scoreSeries(props.scores, e.score);
  const change =
    total?.from !== undefined && total.to !== undefined
      ? formatChange(total.from, total.to, {}, lang)
      : undefined;
  const { agent, better, task, lesson, check, causes, untested } = props;
  const harder = task !== undefined;
  // A result that was good already has no second version, and what was wrong in it is put right.
  const good = state === "kept" && props.situations === true;
  // The later score counts where its result is in use, whatever became of the version.
  const holds = state !== "rolled_back" || view.betterOnly;
  const found = evolutionCheckResult(props);
  // A lesson is something the Agent has: a version that was not adopted left nothing behind.
  const learned = state === "improved" ? lesson : undefined;
  const turnedDown = versions.filter(({ reason }) => reason !== undefined);
  // A run that adopted nothing is decided by the attempt it shows: its reason is part of the
  // outcome, or the check that failed where an older report gives no reason.
  const decisive = holds ? undefined : versions[shownIndex];
  const checkDecides = view.reason === "check" && decisive?.reason === undefined;
  const reasons = turnedDown.length === 1 && turnedDown[0] === decisive ? [] : turnedDown;
  // A result handed over early is followed by its version; on the version alone the reader has the result.
  const tag: Outcome | undefined =
    state === "running"
      ? undefined
      : versionOnly && view.betterOnly
        ? "kept"
        : state === "result" || view.betterOnly
          ? "better"
          : good && better.length > 0
            ? "corrected"
            : state;
  const checked = check !== undefined && (
    <Fact title={check.kind === "retest" ? e.retest : e.sibling}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {check.name !== undefined && <span>{check.name}</span>}
        {check.from !== undefined && check.to !== undefined && (
          <span className="font-medium whitespace-nowrap tabular-nums">
            <FromTo from={figure(check.from)} to={figure(check.to)} />{" "}
            <span className="font-normal text-fg-muted">
              {(props.situations ? e.situations.outOfPoints : e.outOf)(figure(check.max))}
            </span>
          </span>
        )}
        {found !== undefined && (
          <Badge
            tone={
              found === "higher"
                ? "success"
                : found === "same" && check.kind === "sibling"
                  ? "neutral"
                  : "attention"
            }
          >
            {e.checkResult[check.kind][found]}
          </Badge>
        )}
      </div>
    </Fact>
  );
  const scored = versions.length > 0 && series.length > 0;
  const stale = untested !== undefined && untested > 0;
  // The one row of such a report is the chart; a table would say the same once more.
  const tabled = scored && !props.situations;
  const reasoned = causes.length > 0 && (
    <Fact title={good ? e.situations.open : e.causes}>
      <ul className="floe-list">
        {causes.map((cause, i) => (
          <li key={i}>{cause}</li>
        ))}
      </ul>
    </Fact>
  );
  const detailed =
    tabled ||
    reasons.length > 0 ||
    (check !== undefined && !checkDecides && !versionOnly) ||
    (causes.length > 0 && !good) ||
    (stale && !versionOnly);

  return (
    <Plate
      kind="Evolution"
      label={e.name}
      title={e.name}
      aside={
        tag === undefined ? (
          <Badge size="md">{e.running}</Badge>
        ) : (
          <span className="flex gap-1.5">
            <Badge size="md" tone={OUTCOME[tag]}>
              {e.outcome[tag]}
            </Badge>
            {undone && <Badge size="md">{e.undoneTag}</Badge>}
          </span>
        )
      }
      busy={busy}
      {...(actions !== undefined ? { foot: actions } : {})}
    >
      <div data-outcome={state} className="floe-verdict">
        {sentenceOf(view, e, agent && `v${agent.to}`, props)}
      </div>
      {undone && <div>{e.undone}</div>}
      {view.betterOnly && (
        <div>
          {view.notSaved === "unfinished" ? e.notChecked : e.notSaved(view.notSaved && check?.kind)}
        </div>
      )}
      {harder && <div>{e.harder(task)}</div>}
      {decisive?.reason !== undefined && (
        <div>
          {reasons.length > 0 && <span className="mr-3 text-fg-muted">{decisive.name}</span>}
          {decisive.reason}
        </div>
      )}
      {checkDecides && !view.betterOnly && checked}

      {view.stage !== undefined && (
        <div className="flex flex-col gap-1.5">
          <StagedProgress
            stages={EVOLUTION_STAGES.map((key) => ({ key }))}
            current={EVOLUTION_STAGES.indexOf(view.stage)}
            label={e.name}
            valueText={e.phase[view.stage]}
          />
          <div aria-hidden="true" className="floe-stages">
            {EVOLUTION_STAGES.map((stage) => (
              <span key={stage} data-now={stage === view.stage || undefined}>
                {e.phase[stage]}
              </span>
            ))}
          </div>
        </div>
      )}

      {!versionOnly && (total !== undefined || agent !== undefined) && (
        <div data-report className="floe-stats">
          {total !== undefined && (
            <div className="floe-stat">
              <div className="floe-stat-label">{harder ? e.scoreHarder : e.score}</div>
              <div data-figure className="floe-figure text-fg-emphasis">
                <FromTo
                  {...(total.from !== undefined ? { from: figure(total.from) } : {})}
                  {...(total.to !== undefined ? { to: figure(total.to) } : {})}
                  stays={!holds}
                />
              </div>
              <div className="floe-stat-change">
                {change !== undefined && (
                  <Change
                    text={change.text}
                    direction={change.direction}
                    {...(holds || change.direction === "down"
                      ? { good: change.direction === "up" }
                      : {})}
                  />
                )}
                <span className="text-fg-muted">{e.outOf(figure(total.max))}</span>
              </div>
              {trials !== undefined && (
                <div className="floe-stat-change text-fg-muted">
                  {e.trials(trials.passed, trials.total, trials.before)}
                </div>
              )}
            </div>
          )}
          {agent !== undefined && state !== "result" && (
            <div className="floe-stat">
              <div className="floe-stat-label">{e.agent}</div>
              <div data-figure className="floe-figure text-fg-emphasis">
                {agent.from === agent.to ? (
                  `v${agent.to}`
                ) : (
                  <FromTo from={`v${agent.from}`} to={`v${agent.to}`} />
                )}
              </div>
              {agent.from === agent.to && state !== "running" && (
                <div className="floe-stat-change text-fg-muted">{e.unchanged}</div>
              )}
            </div>
          )}
        </div>
      )}

      {better.length > 0 && (
        <Gains
          title={good ? e.situations.corrected : harder ? e.gainsHarder : e.gains}
          gains={better}
        />
      )}
      {good && reasoned}

      {opinion !== undefined && total !== undefined && state !== "running" && (
        <div className="floe-note">{e.opinion(state === "kept", opinion.testPossible)}</div>
      )}

      {versions.length > 1 && series.length > 0 && (
        <ScoreChart
          versions={versions}
          series={series}
          inUse={view.inUse}
          title={e.axis(rounds, harder, figure(series[0]!.score.max))}
          counted={props.situations === true}
        />
      )}
      {checkDecides && view.betterOnly && !versionOnly && checked}
      {learned !== undefined && (
        <Fact title={e.lesson}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-fg-emphasis">
              {learned.name ?? (learned.kind === "skill" ? e.skill : e.agentsMd)}
            </span>
            {learned.name !== undefined && (
              <span className="text-fg-muted">
                {learned.kind === "skill" ? e.skill : e.agentsMd}
              </span>
            )}
          </div>
          {learned.summary !== undefined && <div className="mt-1">{learned.summary}</div>}
        </Fact>
      )}
      {versionOnly && checked}
      {state === "result" && <div className="floe-note">{e.next}</div>}
      {versionOnly && stale && <div className="floe-note">{e.untested(untested)}</div>}
      {detailed && (
        <FloeDetails title={e.details} open={false} busy={false}>
          {tabled && (
            <ScoreTable
              versions={versions}
              series={series}
              shownIndex={shownIndex}
              kept={state === "kept"}
              rounds={rounds}
              {...(props.trials !== undefined ? { trials: props.trials } : {})}
            />
          )}
          {tabled && more === undefined && judgedBlind(props) && (
            <div className="floe-note">{e.blind}</div>
          )}
          {reasons.length > 0 && (
            <Fact title={e.whyNot}>
              {reasons.map(({ name, reason }) => (
                <div key={name} className="flex flex-wrap gap-x-3">
                  <span className="text-fg-muted">{name}</span>
                  <span>{reason}</span>
                </div>
              ))}
            </Fact>
          )}
          {!checkDecides && checked}
          {!good && reasoned}
          {stale && <div className="floe-note">{e.untested(untested)}</div>}
        </FloeDetails>
      )}
      {more}
    </Plate>
  );
}

/** The report's plate while its one long tag is still being written. */
export function EvolutionPending() {
  const { name } = useFloeStrings().evolution;
  return (
    <Plate kind="Evolution" title={name} busy>
      <Skeleton className="h-6 w-3/4" />
    </Plate>
  );
}

const WAS = "font-normal text-fg-muted";

/**
 * Two values and the arrow between them. The value that holds now is the strong one: the later,
 * or the first when the later was not adopted (`stays`).
 */
function FromTo({ from, to, stays = false }: { from?: string; to?: string; stays?: boolean }) {
  if (from === undefined || to === undefined) return <>{to ?? from}</>;
  return (
    <span className="whitespace-nowrap">
      <span className={stays ? "" : WAS}>{from}</span>
      <span className="px-1.5 font-normal text-fg-subtle">→</span>
      <span className={stays ? WAS : ""}>{to}</span>
    </span>
  );
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="floe-fact">
      <div className="floe-stat-label">{title}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
