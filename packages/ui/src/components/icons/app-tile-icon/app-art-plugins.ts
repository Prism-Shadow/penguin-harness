/**
 * The artwork of our plugins, as the plugin market, the plugin detail and an Agent's plugin rows
 * show them: each plugin drawn for what it does, in the same system as the apps
 * (`app-art.ts`). A plugin whose one purpose is an app it ships wears that app's artwork (the
 * browser, the task manager, the slides, the support desk, the self-evolution workbench, storage),
 * so a plugin and its app are one icon. Two families share a drawing and tell their members apart
 * by colour: the four sandbox backends (a shield, each with its own mark inside) and the RSI
 * toolkits (a toolbox, one colour per algorithm). Keyed by the package's short name
 * (`@penguinharness/<name>`), including the built-in plugins other repositories publish.
 */
import { circle, ellipse, poly, polyline, rect, shield, shieldLeft, spark } from "./art-shapes";
import { deep, gloss, lit, porcelain, t, W } from "./art-paints";
import {
  BENCHMARK_ART,
  BROWSER_ART,
  SLIDES_ART,
  STORAGE_ART,
  SUPPORT_ART,
  TASKS_ART,
} from "./app-art-apps";
import type { AppArt, AppArtLayer } from "./app-art";
import type { AppPigment } from "./app-art-palette";

/** Company — run a Project's Agents as a company: two glass towers, one window lit. */
const COMPANY_ART: AppArt = {
  tile: "white",
  hue: "blue",
  layers: [
    { d: rect(25, 15, 16, 28, 3.5), fill: lit("sky") },
    { d: rect(7, 5, 20, 38, 4), fill: deep("blue") },
    {
      d: [10.5, 17, 23.5, 30]
        .flatMap((y) => [rect(11, y, 4.5, 4, 1.2), rect(18.5, y, 4.5, 4, 1.2)])
        .join(""),
      fill: t("blue", 200),
      fine: true,
    },
    { d: rect(18.5, 23.5, 4.5, 4, 1.2), fill: t("yellow", 300), fine: true },
    { d: rect(29, 21, 8, 3.4, 1.2) + rect(29, 28, 8, 3.4, 1.2), fill: t("sky", 100), fine: true },
    { d: rect(13.5, 36, 7, 7, 1.5), fill: t("blue", 900) },
  ],
  mark: [
    { d: rect(25, 14, 18, 29, 4), fill: lit("sky") },
    { d: rect(5, 4, 23, 39, 5), fill: deep("blue") },
    { d: rect(10.5, 11, 12, 5, 1.5) + rect(10.5, 21, 12, 5, 1.5), fill: t("blue", 200) },
  ],
};

/** Agent development — build Agents and their apps: white code brackets around a yellow spark. */
const AGENT_DEVELOPMENT_ART: AppArt = {
  tile: "purple",
  hue: "purple",
  layers: [
    {
      d: polyline(14.5, 13.5, 5.5, 24, 14.5, 34.5) + polyline(33.5, 13.5, 42.5, 24, 33.5, 34.5),
      fill: W,
      stroke: 4.6,
    },
    { d: spark(24, 24, 9.5), fill: lit("yellow") },
  ],
};

/** Agent State Git engines — an Agent's version history: a white branch leaving its line. */
function agentStateGitArt(pigment: "orange" | "blue"): AppArt {
  return {
    tile: pigment,
    hue: pigment,
    layers: [
      { d: polyline(15, 9, 15, 39) + "M15 31C15 23 33 25 33 15", fill: W, stroke: 4.2 },
      { d: circle(15, 10, 5) + circle(15, 38, 5) + circle(33, 14, 5), fill: porcelain(pigment) },
      { d: circle(15, 10, 2) + circle(15, 38, 2) + circle(33, 14, 2), fill: t(pigment, 500) },
    ],
  };
}

/** Backup — this server's data kept safe elsewhere: a white safe, its dial yellow. */
const BACKUP_ART: AppArt = {
  tile: "sky",
  hue: "sky",
  layers: [
    { d: rect(10, 38, 7, 5, 1.6) + rect(31, 38, 7, 5, 1.6), fill: t("sky", 200) },
    { d: rect(5.5, 6, 37, 34, 6.5), fill: porcelain("sky") },
    { d: rect(11, 11.5, 26, 23, 3.6), fill: lit("sky") },
    {
      d: polyline(24, 14.4, 24, 31.6) + polyline(15.4, 23, 32.6, 23),
      fill: W,
      stroke: 3.2,
    },
    { d: circle(24, 23, 5.4), fill: lit("yellow") },
  ],
};

/** Computer use — Agents operate desktop apps: a silver monitor, a white pointer on its blue screen. */
const COMPUTER_USE_ART: AppArt = {
  tile: "white",
  hue: "sky",
  layers: [
    {
      d: rect(19, 33, 10, 7, 1) + rect(13, 39, 22, 4, 2),
      fill: [t("graphite", 300), t("graphite", 500)],
    },
    { d: rect(4, 6, 40, 29, 5), fill: [t("graphite", 200), t("graphite", 300)] },
    { d: rect(7, 9, 34, 22.5, 3), fill: [t("sky", 300), t("blue", 700)] },
    { d: "M20 13.5L32 23.5L26.6 24.6L29.6 30.6L26.8 32L23.8 26L20 29.5Z", fill: W },
  ],
};

/** Data analysis — answers out of data: a pie in blue and green, its yellow slice pulled out. */
const DATA_ANALYSIS_ART: AppArt = {
  tile: "white",
  hue: "blue",
  layers: [
    { d: "M22 26L13.5 40.72A17 17 0 0 1 22 9Z", fill: lit("blue") },
    { d: "M22 26H39A17 17 0 0 1 13.5 40.72Z", fill: lit("green") },
    { d: "M26 22V5A17 17 0 0 1 43 22Z", fill: lit("yellow") },
  ],
};

/** Goal mode — keep working toward an objective: a red and white target, an arrow in its centre. */
const GOAL_ART: AppArt = {
  tile: "white",
  hue: "red",
  layers: [
    { d: circle(22, 26, 17), fill: lit("red") },
    { d: circle(22, 26, 12), fill: [W, t("graphite", 100)] },
    { d: circle(22, 26, 7), fill: lit("red") },
    { d: circle(22, 26, 2.6), fill: W },
    { d: polyline(22, 26, 40, 8), fill: t("graphite", 700), stroke: 3 },
    { d: poly(36, 5, 43, 5, 43, 12, 40.5, 14.5, 33.5, 7.5), fill: lit("sky") },
  ],
};

/**
 * Model development — training and evaluating models: a small neural network, two inputs, three
 * hidden nodes and one output, joined by its links, in orange.
 */
const MODEL_DEVELOPMENT_ART: AppArt = {
  tile: "white",
  hue: "orange",
  layers: [
    {
      d: [14, 34]
        .map((y) => [9.5, 24, 38.5].map((h) => polyline(10, y, 24, h)).join(""))
        .concat([9.5, 24, 38.5].map((h) => polyline(24, h, 37.5, 24)))
        .join(""),
      fill: t("orange", 200),
      stroke: 2.4,
    },
    { d: circle(10, 14, 5) + circle(10, 34, 5), fill: lit("orange") },
    { d: circle(24, 9.5, 5) + circle(24, 24, 5) + circle(24, 38.5, 5), fill: lit("orange") },
    { d: circle(37.5, 24, 6), fill: deep("orange") },
    gloss(ellipse(37.5, 21.2, 3.4, 1.8), 0.45),
  ],
};

/** Multimodal tools — text, pictures, sound, video: three shapes, one per medium, overlapping. */
const MULTIMODAL_ART: AppArt = {
  tile: "white",
  hue: "pink",
  layers: [
    { d: rect(22, 22, 20, 20, 5), fill: lit("pink") },
    { d: circle(16.5, 17.5, 11.5), fill: lit("sky"), opacity: 0.94 },
    {
      d: "M33 5.5Q34.5 3.5 36 5.5L43.5 18Q44.5 20.5 42 20.5H27Q24.5 20.5 25.5 18Z",
      fill: lit("yellow"),
    },
  ],
};

/** Plan — discuss the approach before building: a white checklist on a clipboard, two items done. */
const PLAN_ART: AppArt = {
  tile: "yellow",
  hue: "yellow",
  layers: [
    { d: rect(8, 7.5, 32, 36, 5), fill: porcelain("yellow") },
    { d: rect(17, 4, 14, 7, 3), fill: [t("graphite", 500), t("graphite", 700)] },
    {
      d: polyline(13, 19.5, 15.5, 22, 20, 17.5) + polyline(13, 29.5, 15.5, 32, 20, 27.5),
      fill: t("green", 500),
      stroke: 2.8,
    },
    {
      d: polyline(24, 20, 34.5, 20) + polyline(24, 30, 34.5, 30),
      fill: t("graphite", 300),
      stroke: 2.8,
    },
    { d: circle(16, 39.5, 2), fill: t("yellow", 500), fine: true },
    { d: polyline(24, 39.5, 31, 39.5), fill: t("graphite", 200), stroke: 2.8, fine: true },
  ],
  mark: [
    { d: rect(6, 6, 36, 39, 6), fill: porcelain("yellow") },
    { d: rect(16, 2.5, 16, 8, 3.5), fill: t("graphite", 700) },
    {
      d: polyline(12, 21, 15.5, 24.5, 21.5, 18.5) + polyline(12, 33, 15.5, 36.5, 21.5, 30.5),
      fill: t("green", 500),
      stroke: 4,
    },
    { d: polyline(26, 22, 36, 22) + polyline(26, 34, 36, 34), fill: t("graphite", 300), stroke: 4 },
  ],
};

/**
 * A sandbox backend's shield: each backend's shield in its own pigment, lit on its left half, the
 * white mark inside telling the four apart again.
 */
function sandboxArt(pigment: AppPigment, mark: readonly AppArtLayer[]): AppArt {
  return {
    tile: "white",
    hue: pigment,
    layers: [
      { d: shield(4, 44, 34), fill: deep(pigment) },
      { d: shieldLeft(4, 44, 34), fill: W, opacity: 0.16 },
      ...mark,
    ],
  };
}

/** Bubblewrap (Linux) — commands confined: an orange shield holding a closed box. */
const SANDBOX_BWRAP_ART = sandboxArt("orange", [
  { d: poly(24, 13.5, 33.5, 18.5, 24, 23.5, 14.5, 18.5), fill: W },
  { d: poly(14.5, 18.5, 24, 23.5, 24, 34, 14.5, 29), fill: t("orange", 100) },
  { d: poly(33.5, 18.5, 33.5, 29, 24, 34, 24, 23.5), fill: t("orange", 200) },
]);

/** Seatbelt (macOS) — commands confined: a graphite shield holding a buckle, its tongue blue. */
const SANDBOX_SEATBELT_ART = sandboxArt("graphite", [
  { d: rect(13.5, 17.5, 21, 12, 4), fill: W },
  { d: rect(17.5, 21, 9, 5, 2), fill: lit("sky") },
]);

/** WSL (Windows) — commands in their own distro: a blue shield holding four panes. */
const SANDBOX_WSL_ART = sandboxArt("blue", [
  {
    d:
      rect(15, 14.5, 8, 8, 1.5) +
      rect(25, 14.5, 8, 8, 1.5) +
      rect(15, 24.5, 8, 8, 1.5) +
      rect(25, 24.5, 8, 8, 1.5),
    fill: W,
  },
]);

/** DeepSeek Harness sandbox — a backend chain: a green shield holding stacked layers. */
const SANDBOX_DSH_ART = sandboxArt("green", [
  { d: poly(24, 13, 34, 18, 24, 23, 14, 18), fill: W },
  {
    d: polyline(14, 23.5, 24, 28.5, 34, 23.5) + polyline(14, 29, 24, 34, 34, 29),
    fill: W,
    stroke: 2.6,
  },
]);

/** Testing the desktop shell end to end — a glass flask, teal liquid, bubbles rising. */
const TESTING_ELECTRON_ART: AppArt = {
  tile: "white",
  hue: "teal",
  layers: [
    {
      d: "M18 5H30V8H28.5V17.5L40.5 37.5Q43 43 37 43H11Q5 43 7.5 37.5L19.5 17.5V8H18Z",
      fill: [t("sky", 100), t("sky", 200)],
    },
    { d: "M13.6 27.5H34.4L39 36.8Q40.5 40 37 40H11Q7.5 40 9 36.8Z", fill: lit("teal") },
    {
      d: circle(20, 33.5, 2.2) + circle(27, 30.5, 1.6) + circle(24.5, 36, 1.4),
      fill: W,
      opacity: 0.85,
      fine: true,
    },
    gloss("M21.5 9.5H23.5V19L16.5 30.5H14.3L21.5 18.5Z", 0.8),
  ],
};

/** Software development — disciplined engineering on real code: white braces, a yellow slash between. */
const SOFTWARE_DEVELOPMENT_ART: AppArt = {
  tile: "blue",
  hue: "blue",
  layers: [
    {
      d: "M15 8C10 8 10.5 12 10.5 16S10.5 22 6 24C10.5 26 10.5 28 10.5 32S10 40 15 40M33 8C38 8 37.5 12 37.5 16S37.5 22 42 24C37.5 26 37.5 28 37.5 32S38 40 33 40",
      fill: W,
      stroke: 4,
    },
    { d: polyline(27.5, 13, 20.5, 35), fill: t("yellow", 300), stroke: 4 },
  ],
};

/** Trace lookup — find what happened earlier in a conversation: a page under a blue magnifier. */
const TRACE_LOOKUP_ART: AppArt = {
  tile: "white",
  hue: "blue",
  layers: [
    { d: rect(6, 4.5, 26, 33, 4), fill: [t("graphite", 100), t("graphite", 200)] },
    {
      d: polyline(11, 12, 26, 12) + polyline(11, 18, 22, 18) + polyline(11, 24, 17, 24),
      fill: t("graphite", 300),
      stroke: 2.6,
      fine: true,
    },
    { d: polyline(35, 35, 42, 42), fill: t("graphite", 700), stroke: 5 },
    { d: circle(29, 29, 10.5), fill: deep("blue") },
    { d: circle(29, 29, 7), fill: { radial: [t("sky", 100), t("sky", 300)] } },
  ],
};

/** A2UI — interfaces an Agent draws for you: a white card holding a switch turned on and a button. */
const A2UI_ART: AppArt = {
  tile: "sky",
  hue: "sky",
  layers: [
    { d: rect(5, 8, 38, 32, 7), fill: porcelain("sky") },
    { d: rect(10, 14, 18, 9, 4.5), fill: lit("green") },
    { d: circle(23.5, 18.5, 3.4), fill: W },
    { d: rect(10, 28, 28, 6.5, 3.25), fill: deep("blue") },
    { d: spark(36, 16.5, 4.6), fill: t("yellow", 500) },
  ],
};

/** Continual learning — an Agent that keeps getting better: a green sprout, two leaves unfolding. */
const CONTINUAL_LEARNING_ART: AppArt = {
  tile: "white",
  hue: "green",
  layers: [
    { d: "M5 44Q24 30 43 44Z", fill: [t("orange", 700), t("orange", 900)] },
    { d: polyline(24, 39, 24, 22), fill: t("green", 700), stroke: 3.2 },
    { d: "M24 25C24 14 15 9 6 10C6 20 13 26 24 25Z", fill: lit("green") },
    { d: "M24 21C24 11 31 5 42 6C42 16 35 22 24 21Z", fill: [t("green", 300), t("green", 700)] },
  ],
};

/**
 * The RSI toolkits — the tools self-improvement runs on, one plugin per algorithm: a toolbox,
 * its body in the algorithm's colour, its handle graphite and its latch white.
 */
function toolkitArt(pigment: AppPigment): AppArt {
  return {
    tile: "white",
    hue: pigment,
    layers: [
      {
        d: "M17 15V11.5A3 3 0 0 1 20 8.5H28A3 3 0 0 1 31 11.5V15",
        fill: t("graphite", 700),
        stroke: 3.4,
      },
      { d: rect(4.5, 14.5, 39, 27, 5.5), fill: deep(pigment) },
      gloss(rect(4.5, 14.5, 39, 9, 5.5), 0.22),
      { d: rect(4.5, 23, 39, 2, 1), fill: t(pigment, 900), opacity: 0.35, fine: true },
      { d: rect(20, 21, 8, 6.5, 2), fill: W },
    ],
  };
}

/** Skill porting — carry a skill over from another tool: a card handed to a card, an arrow over. */
const SKILL_PORTING_ART: AppArt = {
  tile: "white",
  hue: "blue",
  layers: [
    { d: rect(4, 20, 18, 22, 4.5), fill: [t("graphite", 200), t("graphite", 300)] },
    { d: rect(26, 20, 18, 22, 4.5), fill: lit("blue") },
    { d: "M12 16C12 9 22 6 31 10", fill: t("orange", 500), stroke: 3.4 },
    { d: poly(29, 4.5, 36.5, 11, 28, 14.5), fill: t("orange", 500) },
    gloss(rect(28, 22, 14, 4, 2), 0.32),
  ],
};

/** Firecrawl — search and fetch the web: a flame, orange to its tips, its core yellow. */
const FIRECRAWL_ART: AppArt = {
  tile: "white",
  hue: "orange",
  layers: [
    {
      d: "M24 4C27 12 37 17 37 29A13 13 0 0 1 11 29C11 22 15 18 17.5 14C18.5 19 20.5 21 22.5 21.5C21 15 22 9 24 4Z",
      fill: [t("orange", 500), t("red", 500)],
    },
    {
      d: "M24 23.5C28.5 28 31 31 31 35A7 7 0 0 1 17 35C17 31 20 28 24 23.5Z",
      fill: [t("yellow", 200), t("yellow", 500)],
    },
  ],
};

/** Humanizer — writing in a person's own hand: a white pen nib, the yellow line it wrote. */
const HUMANIZER_ART: AppArt = {
  tile: "red",
  hue: "red",
  layers: [
    {
      d: "M8.5 41.5C13 36.4 16 36.4 19.5 40.4S28 44.4 39.5 38.6",
      fill: t("yellow", 300),
      stroke: 3.4,
    },
    { d: rect(16.8, 4, 14.4, 6, 2), fill: t("red", 100) },
    {
      d: "M18 12H30L35 21.4Q36 23.4 34.8 25.2L24 38.4L13.2 25.2Q12 23.4 13 21.4Z",
      fill: porcelain("red"),
    },
    { d: polyline(24, 23, 24, 34.4), fill: t("red", 500), stroke: 2.2 },
    { d: circle(24, 21.6, 3), fill: t("red", 500) },
  ],
};

/** Our plugins' artwork, by the package's short name. */
export const PLUGIN_ART: ReadonlyMap<string, AppArt> = new Map<string, AppArt>([
  ["agent-company", COMPANY_ART],
  ["agent-development", AGENT_DEVELOPMENT_ART],
  ["agent-state-gitcl", agentStateGitArt("blue")],
  ["agent-state-gix", agentStateGitArt("orange")],
  ["backup", BACKUP_ART],
  ["browser-automation", BROWSER_ART],
  ["computer-use", COMPUTER_USE_ART],
  ["data-analysis", DATA_ANALYSIS_ART],
  ["goal", GOAL_ART],
  ["model-development", MODEL_DEVELOPMENT_ART],
  ["multimodal-tools", MULTIMODAL_ART],
  ["penguin-support", SUPPORT_ART],
  ["penguin-testing-electron", TESTING_ELECTRON_ART],
  ["plan", PLAN_ART],
  ["sandbox-bwrap", SANDBOX_BWRAP_ART],
  ["sandbox-dsh", SANDBOX_DSH_ART],
  ["sandbox-seatbelt", SANDBOX_SEATBELT_ART],
  ["sandbox-wsl", SANDBOX_WSL_ART],
  ["software-development", SOFTWARE_DEVELOPMENT_ART],
  ["storage", STORAGE_ART],
  ["task-manager", TASKS_ART],
  ["trace-lookup", TRACE_LOOKUP_ART],
  ["use-bento-slides", SLIDES_ART],
  // The built-in plugins other repositories publish.
  ["a2ui", A2UI_ART],
  ["continual-learning", CONTINUAL_LEARNING_ART],
  ["humanizer", HUMANIZER_ART],
  ["rsi-workbench", BENCHMARK_ART],
  ["skill-porting", SKILL_PORTING_ART],
  ["use-firecrawl", FIRECRAWL_ART],
  // The RSI toolkits, one colour per algorithm.
  ["default-rsi-toolkit", toolkitArt("red")],
  ["ace-rsi-toolkit", toolkitArt("blue")],
  ["ape-rsi-toolkit", toolkitArt("green")],
  ["awm-rsi-toolkit", toolkitArt("orange")],
  ["openskill-rsi-toolkit", toolkitArt("teal")],
  ["opro-rsi-toolkit", toolkitArt("purple")],
  ["rrsi-rsi-toolkit", toolkitArt("sky")],
  ["skilladam-rsi-toolkit", toolkitArt("yellow")],
  ["skillopt-rsi-toolkit", toolkitArt("pink")],
  ["trace-rsi-toolkit", toolkitArt("graphite")],
]);
