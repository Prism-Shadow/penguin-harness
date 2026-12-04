/**
 * Static software against a living system, the film's two panes. On the left, traditional
 * development: a released v1.0 whose prompt.md is edited by hand, one line at a time. On the
 * right, PenguinHarness: one sentence typed into the composer becomes the Contract Ledger app,
 * which builds under its install ring and joins the home screen of the reader's personal OS. In
 * view the sentence is typed, the app builds and lands, and the finished screen rests before the
 * next replay; reduced motion shows the app installed.
 */
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { Spinner } from "../../../ui/src/components/icons/spinner/spinner";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { AppMark, appName, type AppKey } from "../components/application-diagrams";
import { StoryApp, useStoryScene } from "../components/story-scene";

/** The prompt.md's tabs and version: file names and a version, the same in every language. */
const EDITOR_TABS = ["prompt.md", "agent.ts", "config.json"];
const RELEASE = "v1.0";

/** The personal OS's home screen before the new app joins it. */
const HOME: readonly AppKey[] = [
  "docs",
  "legal",
  "slides",
  "support",
  "data",
  "mail",
  "board",
  "review",
];
const NEW_APP: AppKey = "contracts";

/** 0 empty composer, 1 typed, 2 building, 3 landed, 4 the personal OS lit. */
const LAST_STEP = 4;
const TICK_MS = 900;
const REST_TICKS = 7;

/** The line being edited by hand on each step, and whether it is being added or taken out. */
const EDITS: ReadonlyArray<{ line: number; kind: "add" | "del" }> = [
  { line: 3, kind: "del" },
  { line: 4, kind: "add" },
  { line: 7, kind: "del" },
  { line: 8, kind: "add" },
  { line: 3, kind: "add" },
];

export function VibeCoding() {
  const c = S.vibeCoding;
  const w = S.cases.workspace;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  const edit = EDITS[step]!;
  const state = step >= 3 ? "landed" : step === 2 ? "building" : "empty";
  return (
    <Section id="vibe-coding" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-vibe"
        data-story-diagram=""
        data-active={running}
        role="group"
        aria-label={c.pill}
      >
        <div className="vibe-old">
          <p className="story-pane-label story-pane-label-muted">{c.old}</p>
          <div className="vibe-editor">
            <p className="vibe-tabs" aria-hidden="true">
              {EDITOR_TABS.map((tab, i) => (
                <span key={tab} data-on={i === 0 || undefined}>
                  {tab}
                </span>
              ))}
            </p>
            <ol className="vibe-code">
              {c.lines.map((line, i) => (
                <li key={i} data-edit={i === edit.line ? edit.kind : undefined}>
                  {line || " "}
                </li>
              ))}
            </ol>
            <p className="vibe-foot">
              <span>{RELEASE}</span>
              <span>{c.released}</span>
            </p>
          </div>
        </div>
        <div className="vibe-new">
          <p className="vibe-new-head">
            <span className="story-pane-label">PenguinHarness</span>
            <span className="story-chip story-chip-solid">{c.pill}</span>
          </p>
          <div className="product-scene vibe-card">
            <p className="vibe-bar">
              <img
                src={`${import.meta.env.BASE_URL}penguin-logo.svg`}
                alt=""
                width={22}
                height={22}
              />
              <strong>PenguinHarness</strong>
              <span className="story-chip story-chip-blue" data-on={step >= 4 || undefined}>
                <SiteGlyph name="house" width={13} height={13} aria-hidden="true" />
                {c.myOs}
              </span>
            </p>
            <ul className="vibe-home">
              {HOME.map((app) => (
                <li key={app}>
                  <StoryApp app={app} size={40} />
                </li>
              ))}
              <li data-app-state={state}>
                {state !== "empty" && (
                  <span className="story-app vibe-new-app">
                    <span className="vibe-new-slot">
                      <AppMark app={NEW_APP} size={40} />
                      {state === "building" && (
                        <svg className="vibe-ring" viewBox="0 0 52 52" aria-hidden="true">
                          <circle cx="26" cy="26" r="25" />
                          <circle cx="26" cy="26" r="25" pathLength={1} strokeDasharray="0.28 1" />
                        </svg>
                      )}
                    </span>
                    <span className="story-app-name">{appName(NEW_APP)}</span>
                  </span>
                )}
              </li>
            </ul>
            <p className="vibe-shortcuts" aria-hidden="true">
              <span data-on="">
                <SiteGlyph name="plus" width={13} height={13} />
                {c.build}
              </span>
              <span>
                <SiteGlyph name="sparkles" width={13} height={13} />
                {c.optimize}
              </span>
              <span>
                <SiteGlyph name="boxArrowOut" width={13} height={13} />
                {c.publish}
              </span>
            </p>
            <div className="vibe-composer">
              <p className="vibe-composer-text" key={step >= 1 ? "typed" : "empty"}>
                {step >= 1 ? w.prompts.contracts : " "}
              </p>
              <p className="vibe-composer-row">
                <span className="story-chip story-chip-blue">
                  <SiteGlyph name="robot" width={13} height={13} aria-hidden="true" />
                  {w.builderLabel}
                </span>
                <span className="vibe-status">
                  {state === "building" && (
                    <>
                      <Spinner className="vibe-spinner" label={w.generating} />
                      {w.generating}
                    </>
                  )}
                  {state === "landed" && (
                    <>
                      <SiteGlyph name="check" width={13} height={13} aria-hidden="true" />
                      {w.installing}
                    </>
                  )}
                </span>
                <span className="vibe-send" aria-hidden="true">
                  <SiteGlyph name="arrowUp" width={14} height={14} />
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
