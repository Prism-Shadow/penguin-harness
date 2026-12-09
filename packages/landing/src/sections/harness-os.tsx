/**
 * One Harness OS for every Harness, as the film's before and after. Before: four standalone
 * Harnesses side by side, each stopped by its own failure (the rate limit, the Token quota, the
 * CPU, a port another one holds). After: the Harness OS scheduler. It sets what a classic OS
 * schedules (CPU, memory) against what a Harness OS schedules (model Tokens, Agent Memory), then
 * runs coding and operations agents from one task queue by priority, two at a time, under one
 * daily Token cap, over one memory every app shares. In view the queue runs and the budget fills,
 * then the finished run rests before the next; reduced motion shows the finished run.
 */
import type { CSSProperties } from "react";
import { SiteGlyph, type SiteGlyphName } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { AppMark, appName, type AppKey } from "../components/application-diagrams";
import { useStoryScene } from "../components/story-scene";

/** What a Harness OS schedules beside model Tokens: a product term, the same in every language. */
const AGENT_MEMORY = "Agent Memory";

/** The daily model Token cap the budget bar fills towards. */
const TOKEN_CAP = 2_000_000;

/**
 * The task queue in priority order, coding and operations agents mixed: each task's kind, its
 * priority, the Tokens it uses in a run, and its share's tint (the app's own hue). Their sum is
 * the film's figure for a finished run.
 */
const QUEUE: ReadonlyArray<{
  app: AppKey;
  kind: "coding" | "operations";
  priority: string;
  tokens: number;
  tint: string;
}> = [
  { app: "review", kind: "coding", priority: "P0", tokens: 480_000, tint: "slate" },
  { app: "competitor", kind: "operations", priority: "P0", tokens: 360_000, tint: "violet" },
  { app: "audit", kind: "coding", priority: "P1", tokens: 400_000, tint: "blue" },
  { app: "monitor", kind: "operations", priority: "P1", tokens: 240_000, tint: "pink" },
  { app: "weekly", kind: "operations", priority: "P2", tokens: 162_300, tint: "green" },
];

/** Task `i` starts on step `i` and finishes two steps later, so two run side by side. */
const RUN_STEPS = 2;
const LAST_STEP = QUEUE.length - 1 + RUN_STEPS;
const TICK_MS = 650;
const REST_TICKS = 8;

const progress = (step: number, index: number) =>
  Math.min(1, Math.max(0, (step - index) / RUN_STEPS));

const count = (n: number) => n.toLocaleString("en-US");

/** One standalone Harness, stopped by its failure: the window's title bar and the alert in it. */
function FailingHarness({
  index,
  glyph,
  title,
  detail,
  meter = false,
}: {
  index: number;
  glyph: SiteGlyphName;
  title: string;
  detail?: string;
  meter?: boolean;
}) {
  return (
    <li className="why-window-card">
      <span className="why-window-bar" aria-hidden="true">
        <i />
        <i />
        <i />
        <span>{`harness-0${index + 1}`}</span>
      </span>
      <span className="why-alert">
        <SiteGlyph name={glyph} width={16} height={16} aria-hidden="true" />
        <span className="why-alert-text">
          <strong>{title}</strong>
          {detail && <small>{detail}</small>}
          {meter && <span className="why-meter" aria-hidden="true" />}
        </span>
      </span>
    </li>
  );
}

export function HarnessOs() {
  const c = S.harnessOs;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  const used = Math.round(QUEUE.reduce((sum, task, i) => sum + task.tokens * progress(step, i), 0));
  let offset = 0;
  return (
    <Section id="harness-os" eyebrow={c.eyebrow} title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-why"
        data-story-diagram=""
        data-active={running}
        role="group"
        aria-label={c.card}
      >
        <div className="why-before">
          <p className="story-pane-label story-pane-label-danger">{c.before}</p>
          <p className="why-before-note">{c.beforeNote}</p>
          <ul className="why-pile">
            <FailingHarness
              index={0}
              glyph="triangleAlert"
              title="429 Too Many Requests"
              detail={c.rateDetail}
            />
            <FailingHarness index={1} glyph="coin" title={c.quota} detail={c.quotaDetail} />
            <FailingHarness index={2} glyph="chip" title="CPU 100%" meter />
            <FailingHarness index={3} glyph="alertCircle" title={c.env} detail={c.envDetail} />
          </ul>
        </div>
        <span className="story-arrow" aria-hidden="true">
          <SiteGlyph name="arrowRightCentered" className="story-arrow-wide" />
          <SiteGlyph name="arrowDown" className="story-arrow-narrow" />
        </span>
        <div className="why-after">
          <p className="story-pane-label">PenguinHarness</p>
          <div className="product-scene sched-card">
            <div className="sched-head">
              <SiteGlyph name="gauge" width={20} height={20} aria-hidden="true" />
              <strong>{c.card}</strong>
              <span>{c.cardNote}</span>
            </div>
            <dl className="sched-compare">
              <div>
                <dt>{c.classic}</dt>
                <dd>
                  <span className="story-chip">CPU</span>
                  <span className="story-chip">{c.memory}</span>
                </dd>
              </div>
              <div data-harness="">
                <dt>{c.harness}</dt>
                <dd>
                  <span className="story-chip story-chip-solid">{c.tokens}</span>
                  <span className="story-chip story-chip-solid">{AGENT_MEMORY}</span>
                </dd>
              </div>
            </dl>
            <div className="sched-queue">
              <p className="sched-label">{c.queue}</p>
              <ol>
                {QUEUE.map((task, i) => {
                  const p = progress(step, i);
                  const state = p >= 1 ? "done" : step >= i ? "running" : "queued";
                  return (
                    <li key={task.app} data-state={state}>
                      <AppMark app={task.app} size={28} />
                      <span className="sched-task">
                        {appName(task.app)}
                        <span className="story-chip sched-kind">{c.kinds[task.kind]}</span>
                      </span>
                      <span className="sched-priority">{task.priority}</span>
                      <span className="sched-state">{c[state]}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <div className="sched-meter">
              <p className="sched-meter-head">
                <span>{c.tokens}</span>
                <span className="sched-figure">{`${count(used)} / ${count(TOKEN_CAP)}`}</span>
              </p>
              <div className="sched-bar">
                {QUEUE.map((task, i) => {
                  const left = offset / TOKEN_CAP;
                  offset += task.tokens;
                  return (
                    <span
                      key={task.app}
                      className={`sched-share sched-tint-${task.tint}`}
                      style={
                        {
                          "--share-left": left,
                          "--share-width": task.tokens / TOKEN_CAP,
                          "--share-fill": progress(step, i),
                        } as CSSProperties
                      }
                    />
                  );
                })}
                <span className="sched-cap" style={{ "--cap-at": 1 } as CSSProperties}>
                  {c.dailyCap}
                </span>
              </div>
            </div>
            <p className="sched-memory">
              <SiteGlyph name="brain" width={16} height={16} aria-hidden="true" />
              <strong>{AGENT_MEMORY}</strong>
              <span>{c.shared}</span>
            </p>
            <p className="sched-checks">
              <span>
                <SiteGlyph name="checkCircle" width={16} height={16} aria-hidden="true" />
                {c.noFights}
              </span>
              <span>
                <SiteGlyph name="checkCircle" width={16} height={16} aria-hidden="true" />
                {c.withinBudget}
              </span>
            </p>
          </div>
        </div>
      </div>
    </Section>
  );
}
