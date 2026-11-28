/**
 * The Harness OS scheduler, as the film draws it: the apps on top, and the scheduler card under
 * them. The card first sets what a classic OS schedules (CPU, memory) against what a Harness OS
 * schedules (those, system resources and model Tokens), then runs the task queue by priority, two
 * apps at a time, under one budget: each app's Token use fills its share of the daily cap, and
 * local compute stays under its cap. In view the queue runs and the budget fills, then the
 * finished run rests before the next; reduced motion shows the finished run.
 */
import type { CSSProperties } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { AppMark, appName, type AppKey } from "../components/application-diagrams";
import { StoryApp, useStoryScene } from "../components/story-scene";

/** The apps the kernel runs, in the film's order. */
const APPS: readonly AppKey[] = [
  "competitor",
  "monitor",
  "data",
  "weekly",
  "mail",
  "sales",
  "support",
  "slides",
];

/** The daily model Token cap the budget bar fills towards. */
const TOKEN_CAP = 2_000_000;

/**
 * The task queue in priority order: each task's priority, the Tokens it uses in a run, and its
 * share's tint (the app's own hue). Their sum is the film's figure for a finished run.
 */
const QUEUE: ReadonlyArray<{ app: AppKey; priority: string; tokens: number; tint: string }> = [
  { app: "competitor", priority: "P0", tokens: 480_000, tint: "violet" },
  { app: "monitor", priority: "P0", tokens: 360_000, tint: "pink" },
  { app: "data", priority: "P1", tokens: 400_000, tint: "teal" },
  { app: "weekly", priority: "P1", tokens: 240_000, tint: "green" },
  { app: "mail", priority: "P2", tokens: 162_300, tint: "blue" },
];

/** Local compute once the queue is running, and its cap, in percent. */
const CPU_PCT = 62;
const MEMORY_PCT = 48;
const CPU_CAP_PCT = 85;

/** Task `i` starts on step `i` and finishes two steps later, so two run side by side. */
const RUN_STEPS = 2;
const LAST_STEP = QUEUE.length - 1 + RUN_STEPS;
const TICK_MS = 650;
const REST_TICKS = 8;

const progress = (step: number, index: number) =>
  Math.min(1, Math.max(0, (step - index) / RUN_STEPS));

const count = (n: number) => n.toLocaleString("en-US");

export function Scheduler() {
  const c = S.scheduler;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  const used = Math.round(QUEUE.reduce((sum, task, i) => sum + task.tokens * progress(step, i), 0));
  const busy = step > 0;
  let offset = 0;
  return (
    <Section id="scheduler" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-scheduler"
        data-story-diagram=""
        data-active={running}
        role="group"
        aria-label={c.card}
      >
        <ul className="sched-apps">
          {APPS.map((app) => (
            <li key={app}>
              <StoryApp app={app} size={44} />
            </li>
          ))}
        </ul>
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
                <span className="story-chip">CPU</span>
                <span className="story-chip">{c.memory}</span>
                <span className="story-chip">{c.resources}</span>
                <span className="story-chip story-chip-solid">{`+ ${c.tokens}`}</span>
              </dd>
            </div>
          </dl>
          <div className="sched-body">
            <div className="sched-queue">
              <p className="sched-label">{c.queue}</p>
              <ol>
                {QUEUE.map((task, i) => {
                  const p = progress(step, i);
                  const state = p >= 1 ? "done" : step >= i ? "running" : "queued";
                  return (
                    <li key={task.app} data-state={state}>
                      <AppMark app={task.app} size={28} />
                      <span className="sched-task">{appName(task.app)}</span>
                      <span className="sched-priority">{task.priority}</span>
                      <span className="sched-state">{c[state]}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <div className="sched-budget">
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
              <div className="sched-meter">
                <p className="sched-meter-head">
                  <span>{c.compute}</span>
                  <span className="sched-figure">
                    <span>{`CPU ${busy ? CPU_PCT : 0}%`}</span>
                    <span>{`${c.memory} ${busy ? MEMORY_PCT : 0}%`}</span>
                  </span>
                </p>
                <div className="sched-bar">
                  <span
                    className="sched-share sched-tint-brand"
                    style={
                      {
                        "--share-left": 0,
                        "--share-width": CPU_PCT / 100,
                        "--share-fill": busy ? 1 : 0,
                      } as CSSProperties
                    }
                  />
                  <span
                    className="sched-cap"
                    style={{ "--cap-at": CPU_CAP_PCT / 100 } as CSSProperties}
                  >
                    {`${c.cap} ${CPU_CAP_PCT}%`}
                  </span>
                </div>
              </div>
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
      </div>
    </Section>
  );
}
