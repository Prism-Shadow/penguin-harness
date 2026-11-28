/**
 * Every person's Harness OS, the film's four desktops: a researcher's, a designer's, a founder's
 * and a student's, each with its own apps and a folder, each in one of the built-in theme packs
 * (its canvas, ink and accent, its icon corner and name come from the pack's manifest). Under them
 * a long task the OS carries end to end, four apps one after another, and four things made with
 * it. In view the task's steps finish one by one and the finished task rests before the next
 * replay; reduced motion shows it finished.
 */
import type { CSSProperties } from "react";
import { SiteGlyph, useSiteLocale } from "@prismshadow/penguin-ui/site";
import modern from "../../../ui/src/themes/modern/pack.json";
import doodle from "../../../ui/src/themes/doodle/pack.json";
import geek from "../../../ui/src/themes/geek/pack.json";
import github from "../../../ui/src/themes/github/pack.json";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { AppMark, appName, type AppKey } from "../components/application-diagrams";
import { useStoryScene } from "../components/story-scene";

/** What a desktop reads from its theme pack's manifest. */
interface Pack {
  id: string;
  names: { zh: string; en: string };
  swatches: Record<"light" | "dark", { canvas: string; ink: string; accent: string }>;
}

/**
 * The four desktops, index-aligned with S.personalOs.desks: the pack each wears and in which
 * mode, the corner its icons take in that pack, its apps, and the tints of the apps in its folder.
 */
const DESKS: ReadonlyArray<{
  pack: Pack;
  mode: "light" | "dark";
  corner: number;
  apps: readonly AppKey[];
  folder: readonly string[];
}> = [
  {
    pack: modern,
    mode: "light",
    corner: 14,
    apps: ["docs", "data", "reading", "investment", "browser"],
    folder: ["slate", "teal", "blue", "violet"],
  },
  {
    pack: doodle,
    mode: "light",
    corner: 16,
    apps: ["images", "slides", "meetings", "board", "translate"],
    folder: ["red", "amber", "pink", "violet"],
  },
  {
    pack: geek,
    mode: "dark",
    corner: 0,
    apps: ["sales", "competitor", "contracts", "mail", "usage"],
    folder: ["orange", "green", "blue", "red"],
  },
  {
    pack: github,
    mode: "light",
    corner: 6,
    apps: ["tutor", "reading", "arcade", "translate", "planner"],
    folder: ["slate", "blue", "green", "amber"],
  },
];

/** The long task's apps, index-aligned with S.personalOs.steps. */
const TASK: readonly AppKey[] = ["competitor", "data", "slides", "mail"];
const LAST_STEP = TASK.length;
const TICK_MS = 900;
const REST_TICKS = 6;

/** The arcade game's score: a number on the game's screen. */
const ARCADE_SCORE = 1200;

/** What the image app made: a night over the hills, in flat layers. */
function ImageArt() {
  return (
    <svg viewBox="0 0 240 140" aria-hidden="true" className="desk-art">
      <rect width="240" height="140" className="art-night" />
      {[
        [26, 18],
        [62, 34],
        [104, 14],
        [200, 22],
        [222, 52],
        [148, 40],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="2" height="2" className="art-star" />
      ))}
      <circle cx="166" cy="58" r="20" className="art-moon" />
      <path d="M0 112 L52 70 L96 98 L146 62 L198 96 L240 80 V140 H0 Z" className="art-hill-far" />
      <path d="M0 128 L64 100 L124 120 L180 98 L240 116 V140 H0 Z" className="art-hill-near" />
    </svg>
  );
}

/** What the slides app made: a slide with its title, three topics and a chart. */
function SlidesArt() {
  const s = S.personalOs;
  return (
    <div className="desk-art art-slide">
      <strong>{s.deck}</strong>
      <span className="art-slide-topics">
        {s.deckItems.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </span>
      <svg viewBox="0 0 200 64" aria-hidden="true">
        {[22, 34, 28, 44, 60].map((h, i) => (
          <rect
            key={i}
            x={4 + i * 22}
            y={64 - h}
            width="14"
            height={h}
            className={i === 4 ? "art-bar-lead" : "art-bar"}
          />
        ))}
        <circle cx="168" cy="34" r="22" className="art-ring-track" />
        <circle
          cx="168"
          cy="34"
          r="22"
          pathLength={1}
          strokeDasharray="0.7 1"
          transform="rotate(-90 168 34)"
          className="art-ring"
        />
      </svg>
    </div>
  );
}

/** What the reading desk holds: a chapter with a highlighted passage and a note beside it. */
function ReadingArt() {
  const s = S.personalOs;
  return (
    <div className="desk-art art-reading">
      <div className="art-page">
        <strong>{s.chapter}</strong>
        {[90, 100, 64, 100, 84, 96, 52].map((w, i) => (
          <span key={i} style={{ width: `${w}%` }} data-marked={i === 2 || i === 3 || undefined} />
        ))}
      </div>
      <span className="art-note">{s.note}</span>
    </div>
  );
}

/** The pocket arcade: a penguin sledding over the snow, the score in the corner. */
function ArcadeArt() {
  return (
    <div className="desk-art art-arcade">
      <span className="art-score">{S.personalOs.score(ARCADE_SCORE)}</span>
      <svg viewBox="0 0 240 110" aria-hidden="true" shapeRendering="crispEdges">
        {[
          [40, 26],
          [110, 16],
          [196, 8],
        ].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="8" height="8" className="art-coin" />
        ))}
        <path d="M0 78 L80 56 L164 72 L240 48 V110 H0 Z" className="art-snow-far" />
        <path d="M0 94 L240 68 V110 H0 Z" className="art-snow-near" />
        <rect x="112" y="56" width="12" height="14" className="art-penguin" />
        <rect x="115" y="60" width="6" height="8" className="art-belly" />
        <rect x="124" y="60" width="3" height="2" className="art-beak" />
        <rect x="106" y="72" width="24" height="3" className="art-sled" />
      </svg>
    </div>
  );
}

const ART = [
  { app: "images" as const, art: <ImageArt key="images" /> },
  { app: "slides" as const, art: <SlidesArt key="slides" /> },
  { app: "reading" as const, art: <ReadingArt key="reading" /> },
  { app: "arcade" as const, art: <ArcadeArt key="arcade" /> },
];

export function PersonalOs() {
  const c = S.personalOs;
  const { locale } = useSiteLocale();
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  return (
    <Section id="personal-os" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-desks"
        data-story-diagram=""
        data-active={running}
        role="group"
        aria-label={c.title}
      >
        <ul className="desk-row">
          {DESKS.map((desk, i) => {
            const swatch = desk.pack.swatches[desk.mode];
            return (
              <li
                key={desk.pack.id}
                className="desk"
                data-mode={desk.mode}
                style={
                  {
                    "--desk-canvas": swatch.canvas,
                    "--desk-ink": swatch.ink,
                    "--desk-accent": swatch.accent,
                    "--ui-radius-lg": `${desk.corner}px`,
                  } as CSSProperties
                }
              >
                <p className="desk-bar">
                  <img
                    src={`${import.meta.env.BASE_URL}penguin-logo.svg`}
                    alt=""
                    width={16}
                    height={16}
                  />
                  <span className="desk-who">{c.desks[i]!.who}</span>
                  <span className="desk-theme">{desk.pack.names[locale]}</span>
                </p>
                <ul className="desk-grid">
                  {desk.apps.map((app) => (
                    <li key={app}>
                      <AppMark app={app} size={36} />
                      <span>{appName(app)}</span>
                    </li>
                  ))}
                  <li>
                    <span className="desk-folder" aria-hidden="true">
                      {desk.folder.map((tint, j) => (
                        <i key={j} className={`desk-tint-${tint}`} />
                      ))}
                    </span>
                    <span>{c.desks[i]!.folder}</span>
                  </li>
                </ul>
              </li>
            );
          })}
        </ul>
        <ol className="desk-task">
          {TASK.map((app, i) => (
            <li key={app} data-state={i < step ? "done" : i === step ? "running" : "waiting"}>
              <AppMark app={app} size={36} />
              <span className="desk-step">
                <strong>{c.steps[i]!.title}</strong>
                <small>{c.steps[i]!.detail}</small>
              </span>
              <span className="desk-check" aria-hidden="true">
                <SiteGlyph name="check" width={14} height={14} />
              </span>
            </li>
          ))}
        </ol>
        <ul className="desk-made">
          {ART.map(({ app, art }) => (
            <li key={app}>
              {art}
              <span className="desk-made-name">
                <AppMark app={app} size={20} />
                {appName(app)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
