/**
 * A run of Self-Evolution Mode as one object: did the Agent get better, by how much, which
 * version is it on, and what did it learn — in that order, before anything else.
 *
 * The outcome is said the same way whatever it is: one solid mark, one sentence, one size, one
 * place. "Rolled back" is as plain as "improved", because a run that found nothing to keep is a
 * normal result and not a footnote. Only the mark, the colour and the words differ.
 *
 * Under it stand the evidence (the chart and its points), the check, the causes and the lesson.
 * While the run goes on the same card shows where it stands, and a fact it does not know yet is
 * absent rather than zero. The buttons a report ends with are the card's own foot (`actions`).
 */
import { formatChange } from "@prismshadow/floe";
import type { FloeEvolutionProps } from "@prismshadow/floe";
import type { ReactNode } from "react";
import { ICON_SIZE } from "../../../../icon-scale";
import { Badge } from "../../../feedback/badge/badge";
import { StagedProgress } from "../../../feedback/staged-progress/staged-progress";
import { Skeleton } from "../../../feedback/skeleton/skeleton";
import { GlyphIcon } from "../../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../../icons/icons";
import type { ToneName } from "../../../../tokens";
import { useFloeHost, useFloeStrings } from "../host";
import { Plate } from "../plate";
import { Change } from "../stat";
import type { FloeStrings } from "../strings";
import { EVOLUTION_STAGES, checkHeld, evolutionView } from "./evolution-model";
import type { EvolutionState, EvolutionView } from "./evolution-model";
import { ScoreChart, figure, scoreSeries } from "./score-chart";
import { ScoreTable } from "./score-table";

const OUTCOME: Readonly<
  Record<Exclude<EvolutionState, "running">, { tone: ToneName; glyph: string }>
> = {
  improved: { tone: "success", glyph: ICONS.arrowUp },
  rolled_back: { tone: "attention", glyph: ICONS.undo },
  kept: { tone: "neutral", glyph: ICONS.check },
};

function sentenceOf(
  view: EvolutionView,
  t: FloeStrings["evolution"],
  version: string | undefined,
): string {
  if (view.state === "running") return t.doing[view.stage ?? "baseline"];
  if (view.state === "rolled_back") {
    const say =
      view.reason === "not_higher"
        ? t.result.notHigher
        : view.reason === "check"
          ? t.result.checkWorse
          : t.result.notConfirmed;
    return say(version);
  }
  if (view.state === "improved") return t.result.improved(version);
  // Full marks say what this review found, not that the answer is beyond question.
  const { total } = view;
  if (view.state === "kept" && total?.from !== undefined && total.from >= total.max) {
    return t.result.noPointsLost;
  }
  return t.result.kept;
}

export function EvolutionCard({
  actions,
  busy = false,
  ...props
}: FloeEvolutionProps & { actions?: ReactNode; busy?: boolean }) {
  const t = useFloeStrings();
  const { lang } = useFloeHost();
  const e = t.evolution;
  const view = evolutionView(props, lang);
  const { state, total, shownIndex, trials, opinion, versions } = view;
  const series = scoreSeries(props.scores, e.score);
  const change =
    total?.from !== undefined && total.to !== undefined
      ? formatChange(total.from, total.to, {}, lang)
      : undefined;
  const { agent, lesson, check, causes, untested } = props;
  // One judge may have turned the new version down on this check while the mean of both rose, and
  // the report does not say so: a run that adopted nothing shows the scores and claims no pass.
  const held = checkHeld(check);
  const verdict = held === true && state === "rolled_back" ? undefined : held;
  // A lesson is something the Agent has: a version that was not adopted left nothing behind.
  const learned = state === "improved" ? lesson : undefined;
  const turnedDown = versions.filter(({ reason }) => reason !== undefined);

  return (
    <Plate
      kind="Evolution"
      label={e.name}
      title={e.name}
      aside={
        state === "running" ? (
          <Badge size="md">{e.running}</Badge>
        ) : (
          <Badge size="md" variant="solid" tone={OUTCOME[state].tone}>
            <GlyphIcon d={OUTCOME[state].glyph} size={ICON_SIZE.rowMark} />
            {e.outcome[state]}
          </Badge>
        )
      }
      busy={busy}
      {...(actions !== undefined ? { foot: actions } : {})}
    >
      <div data-outcome={state} className="floe-verdict">
        {sentenceOf(view, e, agent && `v${agent.to}`)}
      </div>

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

      {(total !== undefined || agent !== undefined || learned !== undefined) && (
        <div data-report className="floe-stats">
          {total !== undefined && (
            <div className="floe-stat">
              <div className="floe-stat-label">{e.score}</div>
              <div data-figure className="floe-figure text-fg-emphasis">
                <FromTo
                  {...(total.from !== undefined ? { from: figure(total.from) } : {})}
                  {...(total.to !== undefined ? { to: figure(total.to) } : {})}
                  stays={state === "rolled_back"}
                />
              </div>
              <div className="floe-stat-change">
                {change !== undefined && (
                  <Change
                    text={change.text}
                    direction={change.direction}
                    {...(state !== "rolled_back" || change.direction === "down"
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
              {opinion !== undefined && state !== "running" && (
                <div className="floe-stat-change text-fg-muted">
                  {e.noTest(opinion.testPossible)}
                </div>
              )}
            </div>
          )}
          {agent !== undefined && (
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
          {learned !== undefined && (
            <div data-wide className="floe-stat">
              <div className="floe-stat-label">{e.learned}</div>
              <div className="floe-figure-text text-fg-emphasis">
                {learned.name ?? (learned.kind === "skill" ? e.skill : e.agentsMd)}
              </div>
              {learned.name !== undefined && (
                <div className="floe-stat-change text-fg-muted">
                  {learned.kind === "skill" ? e.skill : e.agentsMd}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {versions.length > 1 && series.length > 0 && (
        <ScoreChart versions={versions} series={series} />
      )}
      {versions.length > 0 && series.length > 0 && (
        <ScoreTable
          versions={versions}
          series={series}
          shownIndex={shownIndex}
          kept={state === "kept"}
          {...(props.trials !== undefined ? { trials: props.trials } : {})}
        />
      )}
      {turnedDown.length > 0 && (
        <Fact title={e.whyNot}>
          {turnedDown.map(({ name, reason }) => (
            <div key={name} className="flex flex-wrap gap-x-3">
              <span className="text-fg-muted">{name}</span>
              <span>{reason}</span>
            </div>
          ))}
        </Fact>
      )}

      {check !== undefined && (
        <Fact title={check.kind === "retest" ? e.retest : e.sibling}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {check.name !== undefined && <span>{check.name}</span>}
            {check.from !== undefined && check.to !== undefined && (
              <span className="font-medium whitespace-nowrap tabular-nums">
                <FromTo from={figure(check.from)} to={figure(check.to)} />{" "}
                <span className="font-normal text-fg-muted">{e.outOf(figure(check.max))}</span>
              </span>
            )}
            {verdict !== undefined && (
              <Badge tone={verdict ? "success" : "attention"}>
                {verdict ? e.checkPassed : e.checkFailed}
              </Badge>
            )}
          </div>
        </Fact>
      )}
      {causes.length > 0 && (
        <Fact title={e.causes}>
          <ul className="floe-list">
            {causes.map((cause, i) => (
              <li key={i}>{cause}</li>
            ))}
          </ul>
        </Fact>
      )}
      {untested !== undefined && untested > 0 && (
        <div className="floe-note">{e.untested(untested)}</div>
      )}
      {learned?.summary !== undefined && <Fact title={e.lesson}>{learned.summary}</Fact>}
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
