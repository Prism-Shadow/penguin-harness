/**
 * The artwork of the ideas the product offers to start from: the suggested schedules and the
 * examples of every "Create with AI" dialog. Each is a card like an app's in the App Center, so
 * each wears an icon of the same set, by the same rules (`app-art.ts`): one large metaphor, a white
 * object on a saturated tile or a vivid one on the white tile, light from above, one small accent.
 *
 * An idea is not an app: it has no entry in `APP_ART`, no line glyph and no round mark, and its
 * drawings are only ever shown as a card's tile. Its id is `idea/<name>`, which no plugin's
 * workbench can take, as `idea` is no plugin's name. An example that is about a plugin wears that
 * plugin's icon, and one about a model service wears the service's own mark, so neither is here.
 */
import { circle, poly, polyline, rect, ring, spark } from "./art-shapes";
import { deep, gloss, lit, pale, porcelain, t, W } from "./art-paints";
import type { AppArt } from "./app-art";

/** A rectangle centred on (cx, cy), `w` by `h` with corner radius `r`, turned `deg` clockwise. */
function turned(cx: number, cy: number, w: number, h: number, r: number, deg: number): string {
  const a = (deg * Math.PI) / 180;
  const at = (x: number, y: number) => {
    const px = cx + x * Math.cos(a) - y * Math.sin(a);
    const py = cy + x * Math.sin(a) + y * Math.cos(a);
    return `${Math.round(px * 100) / 100} ${Math.round(py * 100) / 100}`;
  };
  const x = w / 2;
  const y = h / 2;
  const arc = `A${r} ${r} 0 0 1 `;
  return (
    `M${at(r - x, -y)}L${at(x - r, -y)}${arc}${at(x, r - y)}L${at(x, y - r)}${arc}${at(x - r, y)}` +
    `L${at(r - x, y)}${arc}${at(-x, y - r)}L${at(-x, r - y)}${arc}${at(r - x, -y)}Z`
  );
}

// ---------------------------------------------------------------------- suggested schedules

/** Daily brief — the day's first look: the sun coming up over the water. */
const DAILY_BRIEF_ART: AppArt = {
  tile: "white",
  hue: "yellow",
  layers: [
    {
      d:
        polyline(24, 13.4, 24, 8.4) +
        polyline(11.4, 18.4, 7.9, 14.9) +
        polyline(36.6, 18.4, 40.1, 14.9),
      fill: t("yellow", 500),
      stroke: 3.8,
    },
    { d: "M11 31.5A13 13 0 0 1 37 31.5Z", fill: [t("yellow", 300), t("orange", 500)] },
    { d: rect(4.5, 32.2, 39, 5, 2.5), fill: lit("blue") },
    { d: rect(12, 39.6, 24, 4.4, 2.2), fill: t("sky", 300) },
  ],
};

/** Weekly review — the week looked back on: a wall calendar, Friday marked. */
const WEEKLY_REVIEW_ART: AppArt = {
  tile: "blue",
  hue: "blue",
  layers: [
    { d: rect(5.5, 8, 37, 35, 7), fill: porcelain("blue") },
    { d: "M5.5 18.5V15A7 7 0 0 1 12.5 8H35.5A7 7 0 0 1 42.5 15V18.5Z", fill: lit("red") },
    { d: polyline(15, 5.6, 15, 11.4) + polyline(33, 5.6, 33, 11.4), fill: W, stroke: 3.4 },
    {
      d:
        rect(10.8, 23, 6.6, 6, 1.8) +
        rect(20.7, 23, 6.6, 6, 1.8) +
        rect(30.6, 23, 6.6, 6, 1.8) +
        rect(10.8, 32.3, 6.6, 6, 1.8) +
        rect(20.7, 32.3, 6.6, 6, 1.8),
      fill: t("blue", 200),
    },
    { d: rect(30.6, 32.3, 6.6, 6, 1.8), fill: lit("red") },
  ],
};

/** Follow-up reminder — a nudge at the time you name: a white bell, a yellow mark on it. */
const FOLLOW_UP_ART: AppArt = {
  tile: "purple",
  hue: "purple",
  layers: [
    { d: "M18.4 39.4A5.7 5.7 0 0 0 29.6 39.4Z", fill: t("purple", 200) },
    {
      d:
        circle(24, 7.8, 3.2) +
        "M24 7.4C31.8 7.4 36.4 13.2 36.4 20.4V26.4C36.4 29.6 37.8 31.2 39.6 33.2C41 34.8 40 37.2 37.8 37.2H10.2C8 37.2 7 34.8 8.4 33.2C10.2 31.2 11.6 29.6 11.6 26.4V20.4C11.6 13.2 16.2 7.4 24 7.4Z",
      fill: porcelain("purple"),
    },
    { d: circle(35.8, 12, 6.4), fill: lit("yellow") },
  ],
};

/** Monitor for updates — keep looking at one thing: a pair of binoculars, blue in their lenses. */
const MONITOR_ART: AppArt = {
  tile: "white",
  hue: "graphite",
  layers: [
    { d: rect(19.5, 16, 9, 13, 2), fill: t("graphite", 700) },
    {
      d:
        "M10.4 11.6A4 4 0 0 1 14.4 7.6H17.4A4 4 0 0 1 21.4 11.6V31.6H3.6Z" +
        "M26.6 11.6A4 4 0 0 1 30.6 7.6H33.6A4 4 0 0 1 37.6 11.6L44.4 31.6H26.6Z" +
        circle(12.6, 31.4, 9.6) +
        circle(35.4, 31.4, 9.6),
      fill: [t("graphite", 500), t("graphite", 900)],
    },
    gloss(rect(12, 10.2, 6.4, 3, 1.5) + rect(29.6, 10.2, 6.4, 3, 1.5), 0.24),
    { d: circle(12.6, 31.4, 6), fill: { radial: [t("sky", 200), t("blue", 500)] } },
    { d: circle(35.4, 31.4, 6), fill: { radial: [t("sky", 200), t("blue", 500)] } },
  ],
};

// ---------------------------------------------------------------------- apps to make

/** To-do board — cards moved from column to column: a white board, one card marked. */
const BOARD_ART: AppArt = {
  tile: "teal",
  hue: "teal",
  layers: [
    { d: rect(4.5, 6.5, 39, 35, 7), fill: porcelain("teal") },
    {
      d: rect(9.8, 12, 8, 13, 2.4) + rect(9.8, 27.5, 8, 8.5, 2.4) + rect(30.2, 12, 8, 8.5, 2.4),
      fill: lit("teal"),
    },
    { d: rect(20, 12, 8, 17.5, 2.4), fill: lit("yellow") },
  ],
};

/** Page digest — a page read for you, down to three lines: a white sheet, a spark of AI on it. */
const DIGEST_ART: AppArt = {
  tile: "purple",
  hue: "purple",
  layers: [
    {
      d: "M9 9.5A5.5 5.5 0 0 1 14.5 4H27L37 14V38.5A5.5 5.5 0 0 1 31.5 44H14.5A5.5 5.5 0 0 1 9 38.5Z",
      fill: porcelain("purple"),
    },
    { d: "M27 4L37 14H30A3 3 0 0 1 27 11Z", fill: [t("purple", 200), t("purple", 300)] },
    {
      d: polyline(15.5, 20, 30.5, 20) + polyline(15.5, 27, 26, 27) + polyline(15.5, 34, 22, 34),
      fill: t("purple", 300),
      stroke: 3.2,
    },
    { d: spark(35, 34, 10), fill: lit("yellow") },
  ],
};

/** Expense log — what was spent, kept and added up: a white receipt, a coin beside it. */
const EXPENSES_ART: AppArt = {
  tile: "green",
  hue: "green",
  layers: [
    {
      d: "M8 9A5 5 0 0 1 13 4H31A5 5 0 0 1 36 9V43.5L31.3 39.6L26.7 43.5L22 39.6L17.3 43.5L12.7 39.6L8 43.5Z",
      fill: porcelain("green"),
    },
    {
      d: polyline(14.5, 13, 29.5, 13) + polyline(14.5, 20.5, 24, 20.5) + polyline(14.5, 28, 20, 28),
      fill: t("green", 300),
      stroke: 3.2,
    },
    { d: circle(34.2, 29.8, 9.4), fill: [t("yellow", 300), t("yellow", 700)] },
    { d: circle(34.2, 29.8, 5.2), fill: t("yellow", 200), opacity: 0.65, fine: true },
  ],
};

// ---------------------------------------------------------------------- Agents to make

/** Jotting Agent — half-thoughts, stuck down as they come: two paper notes, a line or two on one. */
const JOTTING_ART: AppArt = {
  tile: "white",
  hue: "yellow",
  layers: [
    { d: turned(29, 19.5, 26, 26, 3.4, 12), fill: lit("orange") },
    { d: turned(19.5, 27.5, 28, 28, 3.6, -6), fill: [t("yellow", 300), t("yellow", 500)] },
    {
      d: polyline(12.5, 23.6, 24.4, 22.3) + polyline(13.4, 31.6, 20.8, 30.8),
      fill: t("yellow", 900),
      stroke: 3,
    },
  ],
};

/** Financial Copilot — how a price moved: three candles of a chart, rising. */
const FINANCE_ART: AppArt = {
  tile: "graphite",
  hue: "graphite",
  layers: [
    {
      d: polyline(9.8, 20.5, 9.8, 43.4) + polyline(38.2, 4.6, 38.2, 32),
      fill: t("green", 300),
      stroke: 3,
    },
    { d: polyline(24, 11.6, 24, 38.4), fill: t("red", 300), stroke: 3 },
    { d: rect(4.2, 25, 11.2, 13.8, 3) + rect(32.6, 9.2, 11.2, 17.4, 3), fill: lit("green") },
    { d: rect(18.4, 16.6, 11.2, 16, 3), fill: lit("red") },
  ],
};

/** Document RAG Agent — answers out of your own shelf: three books, the last leaning on them. */
const RAG_ART: AppArt = {
  tile: "white",
  hue: "blue",
  layers: [
    { d: rect(4.5, 6.5, 11.5, 35, 2.8), fill: lit("blue") },
    { d: rect(17, 12, 10, 29.5, 2.8), fill: lit("sky") },
    { d: turned(35.4, 25.4, 10.4, 31.5, 2.8, -14), fill: lit("orange") },
    { d: rect(4.5, 12.4, 11.5, 3.6) + rect(4.5, 32, 11.5, 3.6), fill: t("blue", 200) },
    { d: rect(17, 17.8, 10, 3.6), fill: t("sky", 200) },
    { d: turned(33.35, 17.2, 10.4, 3.6, 0, -14), fill: t("orange", 200) },
  ],
};

/** Deep research — look further out: a white telescope on its stand, a star in its sight. */
const RESEARCH_ART: AppArt = {
  tile: "blue",
  hue: "blue",
  layers: [
    {
      d: polyline(21.5, 28, 13, 43.4) + polyline(21.5, 28, 30, 43.4),
      fill: t("blue", 200),
      stroke: 3.8,
    },
    { d: turned(7, 31.4, 7.6, 8, 2, -26), fill: pale("blue") },
    { d: turned(20.6, 24.7, 25, 12.4, 2.8, -26), fill: porcelain("blue") },
    { d: turned(35, 17.7, 9.6, 17, 3.2, -26), fill: porcelain("blue") },
    { d: turned(29.1, 20.6, 2.8, 13, 0, -26), fill: t("blue", 200), fine: true },
    { d: circle(21.5, 27, 3.6), fill: t("blue", 300) },
    { d: spark(39, 36.4, 6.8), fill: lit("yellow") },
  ],
};

/** Report writer — loose material written up: a white page, the pen still on it. */
const REPORT_WRITER_ART: AppArt = {
  tile: "orange",
  hue: "orange",
  layers: [
    { d: rect(6.5, 4.5, 29, 39, 5.5), fill: porcelain("orange") },
    {
      d: polyline(13, 13, 29, 13) + polyline(13, 20.5, 25, 20.5) + polyline(13, 28, 19, 28),
      fill: t("orange", 300),
      stroke: 3.2,
    },
    { d: poly(22.4, 37.6, 24.2, 29.2, 30.9, 35.4), fill: t("graphite", 200) },
    { d: turned(35.3, 24.4, 9, 20.4, 0, 42.5), fill: [t("graphite", 700), t("graphite", 900)] },
    { d: turned(42.8, 16.2, 9, 5, 2, 42.5), fill: t("yellow", 300) },
  ],
};

// ---------------------------------------------------------------------- secrets to set up

/** Find the keys — what this Agent has to be given: a golden key. */
const KEYS_ART: AppArt = {
  tile: "white",
  hue: "yellow",
  layers: [
    {
      d:
        turned(31, 31, 29, 7, 1.8, 45) +
        turned(40.2, 33.8, 6.4, 10.4, 1.8, 45) +
        turned(33, 27.6, 6, 9.4, 1.8, 45) +
        ring(17.4, 17.4, 13.4, 6.6),
      fill: [t("yellow", 300), t("yellow", 700)],
    },
  ],
};

/** Reset a token — the old one out, a new one in: a lock inside an arrow that comes round. */
const ROTATE_ART: AppArt = {
  tile: "teal",
  hue: "teal",
  layers: [
    { d: "M38.6 15.6A17 17 0 0 0 7.9 19.4M9.4 32.4A17 17 0 0 0 40.1 28.6", fill: W, stroke: 4.2 },
    { d: poly(43.4, 6.4, 43.4, 19.6, 31, 17.4) + poly(4.6, 41.6, 4.6, 28.4, 17, 30.6), fill: W },
    { d: "M19.6 22V19.4A4.4 4.4 0 0 1 28.4 19.4V22", fill: t("yellow", 300), stroke: 3.4 },
    { d: rect(15.4, 21.2, 17.2, 13, 3.4), fill: lit("yellow") },
  ],
};

/** Connect a service — an address to plug in to: a white plug, its cable, power on. */
const ENDPOINT_ART: AppArt = {
  tile: "blue",
  hue: "blue",
  layers: [
    { d: polyline(17, 5.6, 17, 15) + polyline(31, 5.6, 31, 15), fill: t("blue", 200), stroke: 4.6 },
    { d: polyline(24, 34, 24, 43), fill: t("blue", 200), stroke: 4.6 },
    {
      d: "M8 17.4A3.6 3.6 0 0 1 11.6 13.8H36.4A3.6 3.6 0 0 1 40 17.4V20.6A16 16 0 0 1 8 20.6Z",
      fill: porcelain("blue"),
    },
    {
      d: poly(26.6, 15.6, 17.4, 26.6, 23.2, 26.6, 21.4, 34, 30.6, 23, 24.8, 23),
      fill: lit("yellow"),
    },
  ],
};

/** The artwork of every idea, by its id's name. */
export const IDEA_ART: ReadonlyMap<string, AppArt> = new Map<string, AppArt>([
  ["daily-brief", DAILY_BRIEF_ART],
  ["weekly-review", WEEKLY_REVIEW_ART],
  ["follow-up", FOLLOW_UP_ART],
  ["monitor", MONITOR_ART],
  ["board", BOARD_ART],
  ["digest", DIGEST_ART],
  ["expenses", EXPENSES_ART],
  ["jotting", JOTTING_ART],
  ["finance", FINANCE_ART],
  ["rag", RAG_ART],
  ["research", RESEARCH_ART],
  ["report-writer", REPORT_WRITER_ART],
  ["audit", KEYS_ART],
  ["rotate", ROTATE_ART],
  ["endpoint", ENDPOINT_ART],
]);
