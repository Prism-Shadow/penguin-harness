/**
 * The artwork of the apps the product itself ships: the session tools (the dock's panels), the
 * system apps (the App Center's own pages) and the workbenches of our plugins, each drawn for
 * what it does around one metaphor (`app-art.ts` for the system; the brief of each is the line
 * above it). As on a phone's home screen, about half sit on a saturated tile with a white object
 * — Agents blue, the plugin market green, memory and the models purple, the cost centre yellow,
 * the slides orange, remote control sky, traces teal, the terminal graphite — and half on the white
 * tile with a vivid object, so the grid reads varied and every app its own.
 */
import { circle, ellipse, poly, polyline, rect, spark } from "./art-shapes";
import { deep, gloss, lit, pale, porcelain, t, W } from "./art-paints";
import type { AppArt } from "./app-art";
import { ART_NIGHT as N } from "./app-art-palette";
import { ICONS } from "../icons";

// ---------------------------------------------------------------------- session tools

/** App Center — every app in one place: four app tiles in a square, one per hue. */
export const APP_CENTER_ART: AppArt = {
  tile: "white",
  hue: "blue",
  glyph: ICONS.tiles,
  layers: [
    { d: rect(5, 5, 17, 17, 5.5), fill: lit("blue") },
    { d: rect(26, 5, 17, 17, 5.5), fill: lit("green") },
    { d: rect(5, 26, 17, 17, 5.5), fill: lit("yellow") },
    { d: rect(26, 26, 17, 17, 5.5), fill: lit("red") },
    gloss(rect(7.5, 6.6, 12, 5.5, 2.75) + rect(28.5, 6.6, 12, 5.5, 2.75), 0.34),
  ],
};

/** Agents — the workers you run: a white robot head, a dark visor with two lit eyes. */
export const AGENTS_ART: AppArt = {
  tile: "blue",
  hue: "blue",
  glyph: ICONS.robotPair,
  layers: [
    { d: polyline(24, 15, 24, 9), fill: W, stroke: 3.2 },
    { d: rect(4.5, 23, 6, 11, 3) + rect(37.5, 23, 6, 11, 3), fill: pale("blue") },
    { d: rect(8.5, 14, 31, 27, 10), fill: porcelain("blue") },
    { d: rect(12.5, 19.5, 23, 15, 7.5), fill: [t("blue", 900), N.visor] },
    {
      d: rect(16.8, 24.2, 4.6, 6, 2.3) + rect(26.6, 24.2, 4.6, 6, 2.3),
      fill: [t("sky", 200), t("sky", 300)],
    },
    { d: circle(24, 8, 3.4), fill: lit("yellow") },
  ],
  mark: [
    { d: rect(4, 12, 40, 31, 11), fill: porcelain("blue") },
    { d: rect(9, 19, 30, 17, 8.5), fill: [t("blue", 900), N.visor] },
    { d: rect(14.5, 23.5, 6, 8, 3) + rect(27.5, 23.5, 6, 8, 3), fill: t("sky", 300) },
    { d: circle(24, 6.5, 4.5), fill: lit("yellow") },
  ],
};

/** Terminal — a shell on the machine: a light window, its dark screen holding a green prompt. */
export const TERMINAL_ART: AppArt = {
  tile: "graphite",
  hue: "graphite",
  glyph: ICONS.terminalWindow,
  layers: [
    { d: rect(5, 8.5, 38, 31, 6.5), fill: [W, t("graphite", 200)] },
    { d: rect(8, 15.5, 32, 21, 3.5), fill: [N.screenTop, N.screenBottom] },
    {
      d: circle(11, 12, 1.5),
      fill: t("red", 500),
      fine: true,
    },
    { d: circle(15.5, 12, 1.5), fill: t("yellow", 500), fine: true },
    { d: circle(20, 12, 1.5), fill: t("green", 500), fine: true },
    { d: polyline(13, 21.5, 18, 26, 13, 30.5), fill: t("green", 300), stroke: 3 },
    { d: polyline(21.5, 30.5, 29.5, 30.5), fill: W, stroke: 3 },
  ],
  mark: [
    { d: rect(4, 7, 40, 34, 7.5), fill: [W, t("graphite", 200)] },
    { d: rect(7.5, 12, 33, 25.5, 4.5), fill: [N.screenTop, N.screenBottom] },
    { d: polyline(13, 18.5, 20, 24.5, 13, 30.5), fill: t("green", 300), stroke: 4.6 },
    { d: polyline(24, 31, 33, 31), fill: W, stroke: 4.6 },
  ],
};

/** Files — the conversation's workspace: a blue folder, a white sheet standing in it. */
export const WORKSPACE_ART: AppArt = {
  tile: "white",
  hue: "blue",
  glyph: ICONS.folder,
  layers: [
    { d: rect(5, 8.5, 17, 9, 3.5) + rect(5, 12, 38, 28, 5), fill: deep("blue") },
    { d: rect(9.5, 15, 29, 17, 2.2), fill: [W, t("graphite", 100)] },
    { d: rect(5, 19.5, 38, 21, 5), fill: lit("blue") },
    gloss(rect(8, 21.3, 32, 3, 1.5), 0.4),
  ],
};

/** Memory — what an Agent keeps across sessions: a white brain, its two halves and folds. */
export const MEMORY_ART: AppArt = {
  tile: "purple",
  hue: "purple",
  glyph: ICONS.brain,
  layers: [
    {
      d:
        circle(17.5, 16.5, 8.5) +
        circle(30.5, 16.5, 8.5) +
        circle(13.5, 26.5, 8.5) +
        circle(34.5, 26.5, 8.5) +
        circle(19.5, 32.5, 8) +
        circle(28.5, 32.5, 8),
      fill: porcelain("purple"),
    },
    { d: polyline(24, 10, 24, 39), fill: t("purple", 300), stroke: 2.6 },
    {
      d: "M18.5 12.5q-3.5 3.5-.5 8M12 26.5q4.5-.5 6.5 3.5M29.5 12.5q3.5 3.5.5 8M36 26.5q-4.5-.5-6.5 3.5",
      fill: t("purple", 200),
      stroke: 2.3,
      fine: true,
    },
  ],
};

/** Traces — watch what a run actually did: a white eye, its blue iris lit. */
export const TRACE_ART: AppArt = {
  tile: "teal",
  hue: "teal",
  glyph: ICONS.eye,
  layers: [
    { d: "M3.5 24C11 11.5 37 11.5 44.5 24C37 36.5 11 36.5 3.5 24Z", fill: porcelain("teal") },
    { d: circle(24, 24, 9), fill: { radial: [t("sky", 300), t("blue", 900)] } },
    { d: circle(24, 24, 4), fill: N.pupil },
    { d: circle(20.8, 20.8, 2), fill: W, opacity: 0.9, fine: true },
  ],
};

/** Remote control — external IM channels an Agent talks on: a white paper plane, its folded wing in shade. */
export const REMOTE_CONTROL_ART: AppArt = {
  tile: "sky",
  hue: "sky",
  glyph: ICONS.paperPlane,
  layers: [
    { d: poly(4, 22.5, 44, 6, 33.5, 42), fill: porcelain("sky") },
    { d: poly(44, 6, 19.5, 28.5, 22, 41.5), fill: [t("sky", 200), t("sky", 300)] },
    { d: poly(44, 6, 22, 41.5, 27, 32.5), fill: pale("sky"), fine: true },
  ],
};

/** Schedules — work that runs on time: a red alarm clock, its white face, the hands at ten. */
export const SCHEDULES_ART: AppArt = {
  tile: "white",
  hue: "red",
  glyph: ICONS.alarmClock,
  layers: [
    {
      d: polyline(14, 39.5, 10.5, 43.5) + polyline(34, 39.5, 37.5, 43.5),
      fill: t("graphite", 700),
      stroke: 3.4,
    },
    { d: circle(11.5, 11.5, 5.8) + circle(36.5, 11.5, 5.8), fill: deep("red") },
    { d: circle(24, 26, 16.5), fill: lit("red") },
    { d: circle(24, 26, 12.5), fill: [W, t("graphite", 100)] },
    {
      d:
        circle(24, 16.5, 1.2) +
        circle(33.5, 26, 1.2) +
        circle(24, 35.5, 1.2) +
        circle(14.5, 26, 1.2),
      fill: t("graphite", 300),
      fine: true,
    },
    { d: polyline(24, 19, 24, 26, 29.5, 29.5), fill: t("graphite", 900), stroke: 3 },
    { d: circle(24, 26, 2), fill: t("red", 500) },
  ],
  mark: [
    { d: circle(10.5, 10.5, 7.5) + circle(37.5, 10.5, 7.5), fill: deep("red") },
    { d: circle(24, 26, 18.5), fill: lit("red") },
    { d: circle(24, 26, 13), fill: W },
    { d: polyline(24, 17.5, 24, 26, 31, 30), fill: t("graphite", 900), stroke: 4.4 },
  ],
};

/** Browser — the web, inside the app: a blue planet in its ring, lit from the upper left. */
export const BROWSER_ART: AppArt = {
  tile: "white",
  hue: "blue",
  glyph: ICONS.globe,
  layers: [
    { d: "M4 30.5A21 7 -18 0 1 44 17.5", fill: t("sky", 300), stroke: 3 },
    { d: circle(24, 24, 15.5), fill: { radial: [t("sky", 300), t("blue", 900)] } },
    { d: ellipse(18.5, 17.5, 6, 3.6), fill: W, opacity: 0.28, fine: true },
    { d: "M44 17.5A21 7 -18 0 1 4 30.5", fill: t("sky", 200), stroke: 3 },
  ],
  mark: [
    { d: circle(24, 24, 18.5), fill: { radial: [t("sky", 300), t("blue", 900)] } },
    { d: "M45 16A23 7.5 -18 0 1 3 32", fill: t("sky", 200), stroke: 4.4 },
  ],
};

// ---------------------------------------------------------------------- system apps

/**
 * Models — the models an Agent thinks with: a white isometric box on violet, lit from above (its
 * top face brightest, the right one deepest), a violet spark of AI on its lid.
 */
export const MODELS_ART: AppArt = {
  tile: "purple",
  hue: "purple",
  glyph: ICONS.cube,
  layers: [
    { d: poly(24, 6, 40, 15, 24, 24, 8, 15), fill: W },
    { d: poly(8, 15, 24, 24, 24, 42, 8, 33), fill: pale("purple") },
    { d: poly(40, 15, 40, 33, 24, 42, 24, 24), fill: [t("purple", 200), t("purple", 300)] },
    gloss(poly(8, 15, 24, 24, 24, 27.5, 8, 18.5), 0.5),
    { d: spark(24, 15, 4.6), fill: lit("purple") },
  ],
};

/**
 * Plugin market — more for your Agents, piece by piece: one white puzzle piece, a knob on top and
 * one at the side, a socket under it — the same piece its line glyph draws.
 */
export const PLUGINS_ART: AppArt = {
  tile: "green",
  hue: "green",
  glyph: ICONS.puzzle,
  layers: [
    {
      d: "M6 21A4 4 0 0 1 10 17H15.5A5.4 5.4 0 1 1 23.5 17H29A4 4 0 0 1 33 21V25.5A5.4 5.4 0 1 1 33 33.5V38A4 4 0 0 1 29 42H24A4.6 4.6 0 0 0 15 42H10A4 4 0 0 1 6 38Z",
      fill: porcelain("green"),
    },
  ],
};

/** Machines — the computers your Agents run on: two graphite server units, a light on each. */
export const MACHINES_ART: AppArt = {
  tile: "white",
  hue: "graphite",
  glyph: ICONS.server,
  layers: [
    {
      d: rect(5.5, 7.5, 37, 15, 4.5) + rect(5.5, 25.5, 37, 15, 4.5),
      fill: [t("graphite", 500), t("graphite", 700)],
    },
    gloss(rect(8, 9, 32, 3, 1.5) + rect(8, 27, 32, 3, 1.5), 0.22),
    {
      d: rect(10.5, 13.5, 15, 3.4, 1.7) + rect(10.5, 31.5, 15, 3.4, 1.7),
      fill: t("graphite", 300),
      fine: true,
    },
    { d: circle(35, 15, 2.6), fill: t("green", 300) },
    { d: circle(35, 33, 2.6), fill: t("sky", 300) },
  ],
};

/** Cost centre — what the work cost: three white bars rising, an orange coin above them. */
export const USAGE_ART: AppArt = {
  tile: "yellow",
  hue: "yellow",
  glyph: ICONS.barChart,
  layers: [
    {
      d: rect(7, 27, 9, 15, 3) + rect(19.5, 19, 9, 23, 3) + rect(32, 10.5, 9, 31.5, 3),
      fill: porcelain("yellow"),
    },
    { d: circle(13, 13.5, 6.8), fill: [t("orange", 300), t("orange", 700)] },
    { d: circle(13, 13.5, 3.6), fill: t("orange", 200), opacity: 0.6, fine: true },
  ],
};

/** Task manager — what runs right now: a dark round monitor tracing a green pulse. */
export const TASKS_ART: AppArt = {
  tile: "white",
  hue: "green",
  glyph: ICONS.pulse,
  layers: [
    { d: circle(24, 24, 18.5), fill: [t("graphite", 700), t("graphite", 900)] },
    gloss("M9.5 21A15 15 0 0 1 38.5 21A17 15 0 0 0 9.5 21Z", 0.18),
    {
      d: polyline(10.5, 25, 16.5, 25, 20, 16.5, 26.5, 32.5, 30, 24.5, 37.5, 24.5),
      fill: t("green", 300),
      stroke: 3.2,
    },
  ],
  mark: [
    { d: circle(24, 24, 20.5), fill: [t("graphite", 700), t("graphite", 900)] },
    {
      d: polyline(9, 25, 15.5, 25, 20, 15, 27, 33.5, 31, 24.5, 39, 24.5),
      fill: t("green", 300),
      stroke: 4.6,
    },
  ],
};

/** Storage — what the data root holds: a sky-blue disk stack, its top lit. */
export const STORAGE_ART: AppArt = {
  tile: "white",
  hue: "sky",
  glyph: ICONS.hardDrive,
  layers: [
    { d: "M8 12V36A16 6.5 0 0 0 40 36V12Z", fill: deep("sky") },
    { d: "M8 20Q24 29 40 20M8 28Q24 37 40 28", fill: t("sky", 300), stroke: 2.2, fine: true },
    { d: ellipse(24, 12, 16, 6.5), fill: pale("sky") },
  ],
};

// ---------------------------------------------------------------------- workbenches

/** AI PPT (Bento slides) — decks you and the Agent edit together: a white board, a chart on it. */
export const SLIDES_ART: AppArt = {
  tile: "orange",
  hue: "orange",
  glyph: ICONS.monitor,
  layers: [
    { d: polyline(24, 34, 24, 41.5) + polyline(16.5, 42.5, 31.5, 42.5), fill: W, stroke: 3.4 },
    { d: rect(4.5, 7.5, 39, 28, 5), fill: porcelain("orange") },
    {
      d: rect(11, 21.5, 5.5, 8, 1.8) + rect(21, 16.5, 5.5, 13, 1.8) + rect(31, 12.5, 5.5, 17, 1.8),
      fill: deep("orange"),
    },
  ],
  mark: [
    { d: polyline(24, 34, 24, 42) + polyline(15, 43, 33, 43), fill: W, stroke: 5 },
    { d: rect(3, 5, 42, 31, 6), fill: porcelain("orange") },
    {
      d: rect(10, 20, 7, 10, 2.2) + rect(20.5, 15, 7, 15, 2.2) + rect(31, 11, 7, 19, 2.2),
      fill: deep("orange"),
    },
  ],
};

/** Image studio — make and edit pictures: a framed photo, a snowy peak under a yellow sun. */
export const IMAGES_ART: AppArt = {
  tile: "white",
  hue: "sky",
  glyph: ICONS.image,
  layers: [
    { d: rect(5, 7, 38, 34, 7), fill: [t("sky", 300), t("blue", 500)] },
    { d: circle(15, 17, 4.5), fill: lit("yellow") },
    {
      d: "M5 34L19 20.5Q21.5 18.2 24 20.5L43 37V34A7 7 0 0 1 36 41H12A7 7 0 0 1 5 34Z",
      fill: [W, t("sky", 100)],
    },
    {
      d: "M21.5 19.4Q23 18.6 24 20.5L43 37V34A7 7 0 0 1 36 41H31Z",
      fill: t("sky", 200),
      opacity: 0.5,
      fine: true,
    },
  ],
  mark: [
    { d: rect(3, 5, 42, 38, 8), fill: [t("sky", 300), t("blue", 500)] },
    { d: circle(14.5, 15.5, 5.5), fill: t("yellow", 300) },
    { d: "M3 35L19 19.5Q21.5 17 24 19.5L45 39V35A8 8 0 0 1 37 43H11A8 8 0 0 1 3 35Z", fill: W },
  ],
};

/** Support desk — answers to the product's questions: a headset, its teal ear cups and mic. */
export const SUPPORT_ART: AppArt = {
  tile: "white",
  hue: "teal",
  glyph: ICONS.helpCircle,
  layers: [
    { d: "M9.5 27V23.5a14.5 14.5 0 0 1 29 0V27", fill: t("graphite", 700), stroke: 4.2 },
    { d: "M37 38Q37 43 30.5 43H27", fill: t("graphite", 700), stroke: 2.8 },
    { d: rect(4.5, 21.5, 12, 18, 5.5) + rect(31.5, 21.5, 12, 18, 5.5), fill: lit("teal") },
    gloss(rect(6.5, 23.5, 3.5, 12, 1.75) + rect(33.5, 23.5, 3.5, 12, 1.75), 0.35),
    { d: rect(19.5, 40, 9, 6, 3), fill: deep("teal") },
  ],
  mark: [
    { d: "M10 27V23.5a14 14 0 0 1 28 0V27", fill: t("graphite", 700), stroke: 6 },
    { d: rect(3, 20, 14, 21, 6.5) + rect(31, 20, 14, 21, 6.5), fill: lit("teal") },
    { d: rect(18, 38.5, 12, 8, 4), fill: deep("teal") },
  ],
};

/**
 * Self-evolution workbench (RSI benchmark) — measure each run against the last: a gauge whose
 * scale runs green to red, its needle rising.
 */
export const BENCHMARK_ART: AppArt = {
  tile: "white",
  hue: "green",
  glyph: ICONS.gauge,
  layers: [
    {
      d: "M4 35A20 20 0 0 1 44 35V36.5A3 3 0 0 1 41 39.5H7A3 3 0 0 1 4 36.5Z",
      fill: [t("graphite", 700), t("graphite", 900)],
    },
    { d: "M9.5 33A14.5 14.5 0 0 1 14.6 22", fill: t("green", 300), stroke: 4 },
    { d: "M17.5 19.8A14.5 14.5 0 0 1 30.5 19.8", fill: t("yellow", 300), stroke: 4 },
    { d: "M33.4 22A14.5 14.5 0 0 1 38.5 33", fill: t("red", 300), stroke: 4 },
    { d: polyline(24, 34, 32.5, 23.5), fill: W, stroke: 3.2 },
    { d: circle(24, 34, 3.4), fill: W },
  ],
};

// ---------------------------------------------------------------------- the default

/**
 * Any app without its own — a third party's, one an Agent wrote: an app's window, the plainest
 * picture of "an app with a screen". A blue frame, three white dots on its title bar, and on the
 * white pane a pale sidebar, a yellow card and a line of text. A wide light pane in a blue frame,
 * so it reads apart from the App Center's four tiles, the terminal's dark screen and A2UI's white
 * card, even small and grey.
 */
export const DEFAULT_APP_ART: AppArt = {
  tile: "white",
  hue: "blue",
  glyph: ICONS.appLayout,
  layers: [
    { d: rect(5, 7.5, 38, 33, 7.5), fill: lit("blue") },
    { d: rect(8.5, 15, 31, 22, 4), fill: [W, t("blue", 100)] },
    {
      d: circle(11.5, 11.2, 1.6) + circle(16, 11.2, 1.6) + circle(20.5, 11.2, 1.6),
      fill: W,
      opacity: 0.9,
      fine: true,
    },
    { d: rect(11.5, 18, 6, 16, 3), fill: t("blue", 200) },
    { d: rect(20.5, 18, 16, 9.5, 2.5), fill: [t("yellow", 300), t("yellow", 500)] },
    { d: rect(20.5, 30.5, 12, 3.4, 1.7), fill: t("blue", 200), fine: true },
    gloss(rect(7.5, 9, 33, 4, 2), 0.25),
  ],
  // The round mark: on the white disc only the window carries the colour, so it fills the disc
  // (its rounded corners still inside the circle), its parts bolder and fewer.
  mark: [
    { d: rect(1.5, 5, 45, 38, 9.5), fill: lit("blue") },
    { d: rect(6, 13, 36, 26, 5), fill: [W, t("blue", 100)] },
    { d: rect(10, 17, 7.5, 18, 3.75), fill: t("blue", 200) },
    { d: rect(21, 17, 17, 12, 3.5), fill: [t("yellow", 300), t("yellow", 500)] },
  ],
};
