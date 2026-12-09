/**
 * The artwork of the apps the product itself ships: the session tools (the dock's panels), the
 * system apps (the App Center's own pages) and the workbenches of our plugins, each drawn for
 * what it does around one metaphor (`app-art.ts` for the system; the brief of each is the line
 * above it). The tiles keep a phone launcher's calm: most sit on white or silver with the drawing
 * in its ink, the "machine room" (terminal, models, computer use) on graphite, and only three of
 * the most used on a saturated tile, one per accent hue — the browser blue, the plugin market
 * green and memory amber.
 */
import { circle, ellipse, poly, polyline, rect, spark } from "./art-shapes";
import type { AppArt } from "./app-art";
import { ICONS } from "../icons";

// ---------------------------------------------------------------------- session tools

/** App Center — every app in one place: a launcher's three-by-three grid, the middle app lit. */
export const APP_CENTER_ART: AppArt = {
  tile: "white",
  ink: "blue",
  glyph: ICONS.tiles,
  layers: [
    {
      role: "body",
      d: [7, 19.5, 32]
        .flatMap((y) =>
          [7, 19.5, 32].map((x) => (x === 19.5 && y === 19.5 ? "" : rect(x, y, 9, 9, 3))),
        )
        .join(""),
    },
    { role: "accent", accent: "amber", d: rect(19.5, 19.5, 9, 9, 3) },
  ],
  mark: [
    { role: "body", d: rect(6, 6, 16, 16, 5) + rect(6, 26, 16, 16, 5) + rect(26, 26, 16, 16, 5) },
    { role: "accent", accent: "amber", d: rect(26, 6, 16, 16, 5) },
  ],
};

/** Agents — the workers you run: a robot's head, its visor and eyes, an antenna lit amber. */
export const AGENTS_ART: AppArt = {
  tile: "silver",
  ink: "blue",
  glyph: ICONS.robotPair,
  layers: [
    { role: "body", d: polyline(24, 13, 24, 8), stroke: 3.5 },
    { role: "body", d: rect(8, 13, 32, 27, 9) + rect(4, 22, 6, 10, 3) + rect(38, 22, 6, 10, 3) },
    { role: "face", d: rect(12.5, 19, 23, 14, 7) },
    { role: "detail", d: circle(19.5, 26, 2.8) + circle(28.5, 26, 2.8) },
    { role: "accent", accent: "amber", d: circle(24, 7, 3.6) },
  ],
};

/** Terminal — a shell on the machine: a window whose dark screen holds a green prompt. */
export const TERMINAL_ART: AppArt = {
  tile: "graphite",
  ink: "graphite",
  glyph: ICONS.terminalWindow,
  layers: [
    { role: "body", d: rect(5, 8, 38, 32, 7) },
    { role: "face", d: rect(8.5, 15, 31, 21.5, 3.5) },
    { role: "detail", d: circle(11.5, 11.5, 1.6) + circle(16.5, 11.5, 1.6), fine: true },
    { role: "accent", accent: "green", d: polyline(14, 21, 19.5, 25.5, 14, 30), stroke: 3.4 },
    { role: "accent", accent: "green", d: polyline(23, 30.5, 31, 30.5), stroke: 3.4 },
  ],
  mark: [
    { role: "body", d: rect(4, 7, 40, 34, 8) },
    { role: "face", d: rect(8.5, 12, 31, 25, 4.5) },
    { role: "accent", accent: "green", d: polyline(14, 18.5, 21.5, 24.5, 14, 30.5), stroke: 5 },
    { role: "accent", accent: "green", d: polyline(25.5, 31, 33, 31), stroke: 5 },
  ],
};

/** Files — the conversation's workspace: a folder, a sheet of paper standing in it. */
export const WORKSPACE_ART: AppArt = {
  tile: "white",
  ink: "blue",
  glyph: ICONS.folder,
  layers: [
    { role: "detail", d: rect(6, 9, 17, 10, 4) + rect(6, 13, 36, 25, 5) },
    { role: "face", d: rect(10, 16, 28, 14, 2.5) },
    { role: "body", d: rect(6, 21, 36, 19, 5) },
  ],
};

/** Memory — what an Agent keeps across sessions: a brain in white, its two halves and folds. */
export const MEMORY_ART: AppArt = {
  tile: "amber",
  ink: "amber",
  glyph: ICONS.brain,
  layers: [
    {
      role: "body",
      d:
        circle(17.5, 16.5, 8.5) +
        circle(30.5, 16.5, 8.5) +
        circle(13.5, 26.5, 8.5) +
        circle(34.5, 26.5, 8.5) +
        circle(19.5, 32.5, 8) +
        circle(28.5, 32.5, 8),
    },
    { role: "detail", d: polyline(24, 10, 24, 39), stroke: 2.6 },
    { role: "detail", d: "M15 22.5q3.5 0 4.5 3.5M33 22.5q-3.5 0-4.5 3.5", stroke: 2.4, fine: true },
  ],
};

/** Traces — watch what a run actually did: an open eye, a blue iris. */
export const TRACE_ART: AppArt = {
  tile: "silver",
  ink: "graphite",
  glyph: ICONS.eye,
  layers: [
    { role: "body", d: "M4 24C11 12.5 37 12.5 44 24C37 35.5 11 35.5 4 24Z" },
    { role: "face", d: "M9.5 24C15.5 16.5 32.5 16.5 38.5 24C32.5 31.5 15.5 31.5 9.5 24Z" },
    { role: "accent", accent: "blue", d: circle(24, 24, 7) },
    { role: "detail", d: circle(24, 24, 3) },
  ],
};

/** Messaging — the channels an Agent talks on: a paper plane, its folded wing in shade. */
export const MESSAGING_ART: AppArt = {
  tile: "white",
  ink: "green",
  glyph: ICONS.paperPlane,
  layers: [
    { role: "body", d: poly(4.5, 22.5, 43.5, 6.5, 33, 41.5) },
    { role: "detail", d: poly(43.5, 6.5, 19.5, 28.5, 22, 40.5) },
    { role: "tint", d: poly(43.5, 6.5, 22, 40.5, 26.5, 32), fine: true },
  ],
};

/** Schedules — work that runs on time: an alarm clock, its white face, a red seconds dot. */
export const SCHEDULES_ART: AppArt = {
  tile: "white",
  ink: "graphite",
  glyph: ICONS.alarmClock,
  layers: [
    { role: "body", d: circle(11.5, 11, 5.5) + circle(36.5, 11, 5.5) },
    { role: "body", d: polyline(14, 40, 11, 43.5), stroke: 3.4 },
    { role: "body", d: polyline(34, 40, 37, 43.5), stroke: 3.4 },
    { role: "body", d: circle(24, 26, 16) },
    { role: "face", d: circle(24, 26, 12.5) },
    { role: "detail", d: polyline(24, 18.5, 24, 26, 29.5, 29.5), stroke: 3 },
    { role: "accent", accent: "red", d: circle(24, 26, 2.4) },
  ],
  mark: [
    { role: "body", d: circle(10.5, 10.5, 7) + circle(37.5, 10.5, 7) },
    { role: "body", d: circle(24, 26, 18) },
    { role: "face", d: circle(24, 26, 12) },
    { role: "detail", d: polyline(24, 17.5, 24, 26, 30.5, 30), stroke: 4.5 },
  ],
};

/** Browser — the web, inside the app: a white globe, its meridian and parallels in blue. */
export const BROWSER_ART: AppArt = {
  tile: "blue",
  ink: "blue",
  glyph: ICONS.globe,
  layers: [
    { role: "body", d: circle(24, 24, 18) },
    { role: "detail", d: ellipse(24, 24, 7.5, 17), stroke: 2.6 },
    { role: "detail", d: polyline(6.5, 24, 41.5, 24), stroke: 2.8 },
    {
      role: "detail",
      d: "M9.5 15.5Q24 19.5 38.5 15.5M9.5 32.5Q24 28.5 38.5 32.5",
      stroke: 2.6,
      fine: true,
    },
  ],
  mark: [
    { role: "body", d: circle(24, 24, 20) },
    { role: "detail", d: ellipse(24, 24, 8, 18.5), stroke: 4.5 },
    { role: "detail", d: polyline(5, 24, 43, 24), stroke: 4.5 },
  ],
};

// ---------------------------------------------------------------------- system apps

/** Models — the models an Agent thinks with: a chip, its dark die, a blue spark of AI on it. */
export const MODELS_ART: AppArt = {
  tile: "graphite",
  ink: "graphite",
  glyph: ICONS.chip,
  layers: [
    {
      role: "body",
      d:
        rect(11, 11, 26, 26, 6) +
        [16.5, 22.5, 28.5]
          .map(
            (p) =>
              rect(p, 5, 3, 7, 1.5) +
              rect(p, 36, 3, 7, 1.5) +
              rect(5, p, 7, 3, 1.5) +
              rect(36, p, 7, 3, 1.5),
          )
          .join(""),
    },
    { role: "face", d: rect(15.5, 15.5, 17, 17, 3.5) },
    { role: "accent", accent: "blue", d: spark(24, 24, 6.5) },
  ],
  mark: [
    {
      role: "body",
      d:
        rect(9, 9, 30, 30, 7) +
        [15.5, 27.5]
          .map(
            (p) =>
              rect(p, 3, 5, 8, 2.5) +
              rect(p, 37, 5, 8, 2.5) +
              rect(3, p, 8, 5, 2.5) +
              rect(37, p, 8, 5, 2.5),
          )
          .join(""),
    },
    { role: "face", d: rect(14.5, 14.5, 19, 19, 4.5) },
    { role: "accent", accent: "blue", d: spark(24, 24, 8) },
  ],
};

/**
 * Plugin market — more for your Agents, piece by piece: one puzzle piece in white, a knob on top
 * and one at the side, a socket under it — the same piece its line glyph draws.
 */
export const PLUGINS_ART: AppArt = {
  tile: "green",
  ink: "green",
  glyph: ICONS.puzzle,
  layers: [
    {
      role: "body",
      d: "M6 21A4 4 0 0 1 10 17H15.5A5.4 5.4 0 1 1 23.5 17H29A4 4 0 0 1 33 21V25.5A5.4 5.4 0 1 1 33 33.5V38A4 4 0 0 1 29 42H24A4.6 4.6 0 0 0 15 42H10A4 4 0 0 1 6 38Z",
    },
  ],
};

/** Machines — the computers your Agents run on: two server units, each with a green light. */
export const MACHINES_ART: AppArt = {
  tile: "silver",
  ink: "blue",
  glyph: ICONS.server,
  layers: [
    { role: "body", d: rect(6, 7, 36, 15, 4.5) + rect(6, 26, 36, 15, 4.5) },
    { role: "face", d: rect(11, 13, 15, 3.4, 1.7) + rect(11, 32, 15, 3.4, 1.7), fine: true },
    { role: "accent", accent: "green", d: circle(34.5, 14.5, 2.6) + circle(34.5, 33.5, 2.6) },
  ],
};

/** Cost centre — what the work cost: rising bars, an amber coin above them. */
export const USAGE_ART: AppArt = {
  tile: "white",
  ink: "green",
  glyph: ICONS.barChart,
  layers: [
    { role: "body", d: rect(7, 27, 9, 14, 3) + rect(19.5, 19, 9, 22, 3) + rect(32, 11, 9, 30, 3) },
    { role: "accent", accent: "amber", d: circle(13, 13, 6.5) },
  ],
};

/** Task manager — what runs right now: a round monitor tracing a pulse. */
export const TASKS_ART: AppArt = {
  tile: "white",
  ink: "blue",
  glyph: ICONS.pulse,
  layers: [
    { role: "body", d: circle(24, 24, 18) },
    { role: "face", d: circle(24, 24, 14) },
    {
      role: "detail",
      d: polyline(11, 25, 17, 25, 20.5, 17.5, 26.5, 32, 30, 24.5, 37, 24.5),
      stroke: 3.2,
    },
  ],
  mark: [
    { role: "body", d: circle(24, 24, 20) },
    { role: "face", d: circle(24, 24, 14.5) },
    {
      role: "detail",
      d: polyline(10, 25, 16, 25, 20, 16, 27, 33, 31, 24.5, 38, 24.5),
      stroke: 4.5,
    },
  ],
};

/** Storage — what the data root holds: a disk stack, its top lit. */
export const STORAGE_ART: AppArt = {
  tile: "silver",
  ink: "blue",
  glyph: ICONS.hardDrive,
  layers: [
    { role: "body", d: "M8 12.5V35.5A16 6.5 0 0 0 40 35.5V12.5Z" },
    { role: "detail", d: "M8 21Q24 30 40 21M8 28.5Q24 37.5 40 28.5", stroke: 2.4, fine: true },
    { role: "tint", d: ellipse(24, 12.5, 16, 6.5) },
  ],
};

// ---------------------------------------------------------------------- workbenches

/** AI PPT (Bento slides) — decks you and the Agent edit together: a slide on a stand, a chart on it. */
export const SLIDES_ART: AppArt = {
  tile: "white",
  ink: "amber",
  glyph: ICONS.monitor,
  layers: [
    { role: "body", d: polyline(24, 34, 24, 41), stroke: 3.4 },
    { role: "body", d: polyline(17, 42, 31, 42), stroke: 3.4 },
    { role: "body", d: rect(5, 8, 38, 27, 5) },
    { role: "face", d: rect(9, 12, 30, 19, 2.5) },
    {
      role: "detail",
      d: rect(13, 22, 4, 6, 1.4) + rect(19.5, 18, 4, 10, 1.4) + rect(26, 15, 4, 13, 1.4),
    },
    { role: "accent", accent: "blue", d: circle(34, 17.5, 2.6), fine: true },
  ],
  mark: [
    { role: "body", d: polyline(24, 34, 24, 42), stroke: 5 },
    { role: "body", d: polyline(15, 43, 33, 43), stroke: 5 },
    { role: "body", d: rect(3, 5, 42, 30, 6) },
    { role: "face", d: rect(8, 10, 32, 20, 3) },
    { role: "detail", d: rect(12, 19, 6, 8, 2) + rect(21, 15, 6, 12, 2) + rect(30, 12, 6, 15, 2) },
  ],
};

/** Image studio — make and edit pictures: a framed landscape under an amber sun. */
export const IMAGES_ART: AppArt = {
  tile: "silver",
  ink: "blue",
  glyph: ICONS.image,
  layers: [
    { role: "body", d: rect(5, 8, 38, 32, 7) },
    { role: "face", d: rect(9, 12, 30, 24, 3.5) },
    { role: "detail", d: "M9.5 34L19.5 22.5L26 30L30.5 25.5L38.5 34Z" },
    { role: "accent", accent: "amber", d: circle(31, 19, 3.6) },
  ],
};

/** Support desk — answers to the product's questions: a headset, its mic in deep green. */
export const SUPPORT_ART: AppArt = {
  tile: "white",
  ink: "green",
  glyph: ICONS.helpCircle,
  layers: [
    { role: "body", d: "M9.5 28V23.5a14.5 14.5 0 0 1 29 0V28", stroke: 5 },
    { role: "body", d: rect(4.5, 22, 12, 17, 5) + rect(31.5, 22, 12, 17, 5) },
    { role: "face", d: rect(8.5, 26, 4, 9, 2) + rect(35.5, 26, 4, 9, 2), fine: true },
    { role: "detail", d: "M37.5 38.5Q37.5 43 31 43H28", stroke: 3 },
    { role: "accent", accent: "amber", d: rect(20.5, 40, 8.5, 6, 3) },
  ],
  mark: [
    { role: "body", d: "M10 27V23.5a14 14 0 0 1 28 0V27", stroke: 7 },
    { role: "body", d: rect(3, 20, 14, 20, 6) + rect(31, 20, 14, 20, 6) },
    { role: "accent", accent: "amber", d: rect(18, 38, 12, 8, 4) },
  ],
};

/** Self-evolution workbench (RSI benchmark) — measure each run against the last: a gauge, its needle rising. */
export const BENCHMARK_ART: AppArt = {
  tile: "silver",
  ink: "amber",
  glyph: ICONS.gauge,
  layers: [
    { role: "body", d: "M4 34A20 20 0 0 1 44 34V36A3 3 0 0 1 41 39H7A3 3 0 0 1 4 36Z" },
    { role: "face", d: "M10 33A14 14 0 0 1 38 33Z" },
    { role: "tint", d: "M10 33A14 14 0 0 1 17 20.9L20 26A8 8 0 0 0 16 33Z", fine: true },
    { role: "detail", d: polyline(24, 32, 32.5, 21.5), stroke: 3.4 },
    { role: "accent", accent: "blue", d: circle(24, 32, 3.6) },
  ],
};

// ---------------------------------------------------------------------- the default

/** Any app without its own — a third party's, one an Agent wrote: building blocks, one lifted. */
export const DEFAULT_APP_ART: AppArt = {
  tile: "white",
  ink: "blue",
  glyph: ICONS.blocks,
  layers: [
    { role: "body", d: rect(7, 26, 15, 15, 4) + rect(26, 26, 15, 15, 4) + rect(7, 7, 15, 15, 4) },
    { role: "tint", d: "M31.5 4.6L42.4 11.9L35.1 22.8L24.2 15.5Z" },
  ],
};
