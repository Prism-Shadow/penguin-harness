/**
 * The artwork of our plugins, as the plugin market, the plugin detail and an Agent's plugin rows
 * show them: each plugin drawn for what it does, in the same system as the apps
 * (`app-art.ts`). A plugin whose one purpose is an app it ships wears that app's artwork (the
 * browser, the task manager, the slides, the support desk, the self-evolution workbench, storage),
 * so a plugin and its app are one icon; the four sandbox backends share a shield, each with its
 * own mark inside. Keyed by the package's short name (`@penguinharness/<name>`), including the
 * built-in plugins other repositories publish.
 */
import { circle, poly, polyline, rect, ring, spark } from "./art-shapes";
import type { AppArt, AppArtInk, AppArtLayer } from "./app-art";
import {
  BENCHMARK_ART,
  BROWSER_ART,
  SLIDES_ART,
  STORAGE_ART,
  SUPPORT_ART,
  TASKS_ART,
} from "./app-art-apps";

/** Company — run a Project's Agents as a company: an office tower and its low wing, lit windows. */
const COMPANY_ART: AppArt = {
  tile: "silver",
  ink: "blue",
  layers: [
    { role: "body", d: rect(7, 7, 21, 35, 4) + rect(30, 18, 12, 24, 3.5) },
    {
      role: "face",
      d: [13, 20.5, 28]
        .flatMap((y) => [rect(11.5, y, 4.5, 4.5, 1.2), rect(19, y, 4.5, 4.5, 1.2)])
        .join(""),
      fine: true,
    },
    { role: "face", d: rect(15, 35, 5, 7, 1.5) },
    { role: "tint", d: rect(33.5, 23, 5, 3.4, 1.2) + rect(33.5, 30, 5, 3.4, 1.2), fine: true },
  ],
};

/** Agent development — build Agents and their apps: code brackets around a spark of AI. */
const AGENT_DEVELOPMENT_ART: AppArt = {
  tile: "white",
  ink: "graphite",
  layers: [
    { role: "body", d: polyline(16, 13, 6.5, 24, 16, 35), stroke: 5 },
    { role: "body", d: polyline(32, 13, 41.5, 24, 32, 35), stroke: 5 },
    { role: "accent", accent: "blue", d: spark(24, 24, 8.5) },
  ],
};

/** Agent State Git — native Git for an Agent's history: a branch leaving its line, nodes in white. */
const AGENT_STATE_GIT_ART: AppArt = {
  tile: "white",
  ink: "green",
  layers: [
    { role: "body", d: polyline(15, 12, 15, 36), stroke: 4 },
    { role: "body", d: "M33 15V19.5A8.5 8.5 0 0 1 24.5 28H23.5A8.5 8.5 0 0 0 15 36.5", stroke: 4 },
    { role: "body", d: circle(15, 11, 5.6) + circle(15, 37, 5.6) + circle(33, 13, 5.6) },
    { role: "face", d: circle(15, 11, 2.5) + circle(15, 37, 2.5) },
    { role: "accent", accent: "amber", d: circle(33, 13, 2.9) },
  ],
};

/** Computer use — Agents operate desktop apps: a monitor, a blue pointer on its dark screen. */
const COMPUTER_USE_ART: AppArt = {
  tile: "graphite",
  ink: "graphite",
  layers: [
    { role: "body", d: rect(5, 7, 38, 26, 5.5) + rect(21, 32, 6, 6, 1) + rect(14, 37.5, 20, 4, 2) },
    { role: "face", d: rect(8.5, 10.5, 31, 19, 2.5) },
    {
      role: "accent",
      accent: "blue",
      d: "M20 13.5V27.5L23.6 24.4L26.2 29.6L29 28.3L26.4 23.2L31 22.6Z",
    },
  ],
};

/** Data analysis — answers out of data: a pie, its amber slice pulled out. */
const DATA_ANALYSIS_ART: AppArt = {
  tile: "white",
  ink: "green",
  layers: [
    { role: "body", d: "M22 11A15.5 15.5 0 1 0 37.5 26.5H22Z" },
    { role: "accent", accent: "amber", d: "M26 6.5A15.5 15.5 0 0 1 41.5 22H26Z" },
  ],
};

/** Goal mode — keep working toward an objective: a target, an arrow in it, a red bullseye. */
const GOAL_ART: AppArt = {
  tile: "white",
  ink: "blue",
  layers: [
    { role: "body", d: ring(22, 26, 17, 5.2) + circle(22, 26, 7.4) },
    { role: "face", d: ring(22, 26, 11.8, 4.4) },
    { role: "accent", accent: "red", d: circle(22, 26, 3.4) },
    { role: "detail", d: polyline(22, 26, 37.5, 10.5), stroke: 3 },
    { role: "detail", d: poly(35, 5.5, 42.5, 5.5, 42.5, 13) },
  ],
};

/** Model development — fine-tune and run models on your hardware: a model as a lit cube. */
const MODEL_DEVELOPMENT_ART: AppArt = {
  tile: "white",
  ink: "amber",
  layers: [
    { role: "tint", d: poly(24, 6.5, 40, 15.5, 24, 24.5, 8, 15.5) },
    { role: "body", d: poly(8, 15.5, 24, 24.5, 24, 42, 8, 33) },
    { role: "detail", d: poly(24, 24.5, 40, 15.5, 40, 33, 24, 42) },
  ],
};

/** Multimodal tools — text, pictures, sound, video: three primitive shapes, one per medium. */
const MULTIMODAL_ART: AppArt = {
  tile: "silver",
  ink: "blue",
  layers: [
    { role: "tint", d: rect(22, 22, 20, 20, 5) },
    { role: "body", d: circle(17, 17, 11) },
    { role: "accent", accent: "amber", d: poly(31, 6, 41, 18, 31, 18) },
  ],
};

/** Plan — discuss the approach before building: a clipboard with a checked list. */
const PLAN_ART: AppArt = {
  tile: "white",
  ink: "green",
  layers: [
    { role: "body", d: rect(8, 8, 32, 35, 6) },
    { role: "face", d: rect(12, 13, 24, 26, 2.5) },
    { role: "detail", d: rect(17, 4.5, 14, 8, 3.5) },
    {
      role: "body",
      d: polyline(15.5, 21.5, 18, 24, 22, 20) + polyline(15.5, 31, 18, 33.5, 22, 29.5),
      stroke: 2.8,
    },
    {
      role: "tint",
      d: polyline(25.5, 22, 32.5, 22) + polyline(25.5, 31.5, 32.5, 31.5),
      stroke: 2.8,
      fine: true,
    },
  ],
};

/**
 * A sandbox backend's shield: each backend's shield in its own ink, the mark inside telling the
 * four apart again.
 */
function sandboxArt(ink: AppArtInk, mark: readonly AppArtLayer[]): AppArt {
  return {
    tile: "silver",
    ink,
    layers: [
      { role: "body", d: "M24 5L40 10.5V23C40 32 33 39 24 43C15 39 8 32 8 23V10.5Z" },
      {
        role: "face",
        d: "M24 10L35.5 14V23C35.5 29.5 30.6 34.6 24 37.8C17.4 34.6 12.5 29.5 12.5 23V14Z",
      },
      ...mark,
    ],
  };
}

/** Bubblewrap (Linux) — commands confined: an amber shield holding a closed box. */
const SANDBOX_BWRAP_ART = sandboxArt("amber", [
  { role: "tint", d: poly(24, 14.5, 32, 18.7, 24, 23, 16, 18.7) },
  { role: "detail", d: poly(16, 18.7, 24, 23, 24, 32, 16, 27.7) },
  { role: "body", d: poly(24, 23, 32, 18.7, 32, 27.7, 24, 32) },
]);

/** Seatbelt (macOS) — commands confined: a graphite shield holding a buckle, its tongue blue. */
const SANDBOX_SEATBELT_ART = sandboxArt("graphite", [
  { role: "detail", d: rect(16, 18.5, 16, 11, 4), stroke: 3.6 },
  { role: "accent", accent: "blue", d: rect(22, 16, 4, 16, 2) },
]);

/** WSL (Windows) — commands in their own distro: a blue shield holding four panes. */
const SANDBOX_WSL_ART = sandboxArt("blue", [
  {
    role: "detail",
    d:
      rect(16.5, 15.5, 7, 7, 1.4) +
      rect(24.5, 15.5, 7, 7, 1.4) +
      rect(16.5, 23.5, 7, 7, 1.4) +
      rect(24.5, 23.5, 7, 7, 1.4),
  },
]);

/** DeepSeek Harness sandbox — a backend chain: a green shield holding stacked layers. */
const SANDBOX_DSH_ART = sandboxArt("green", [
  { role: "detail", d: polyline(16.5, 26.5, 24, 31, 31.5, 26.5), stroke: 3.4 },
  { role: "body", d: poly(24, 14.5, 32, 19.5, 24, 24.5, 16, 19.5) },
]);

/** Testing the desktop shell end to end — a lab flask, bubbles rising. */
const TESTING_ELECTRON_ART: AppArt = {
  tile: "white",
  ink: "green",
  layers: [
    {
      role: "body",
      d: "M18 5H30V8.5H28.5V17L39.5 35.5A5 5 0 0 1 35.2 43H12.8A5 5 0 0 1 8.5 35.5L19.5 17V8.5H18Z",
    },
    { role: "face", d: "M23 8.5H25V18.5L30 27H18L23 18.5Z" },
    { role: "accent", accent: "amber", d: circle(28.5, 35, 2.8) },
    { role: "face", d: circle(20.5, 37, 2), fine: true },
  ],
};

/** Software development — disciplined engineering on real code: curly braces, an amber slash between. */
const SOFTWARE_DEVELOPMENT_ART: AppArt = {
  tile: "white",
  ink: "blue",
  layers: [
    {
      role: "body",
      d: "M16 8Q10 8 10 13.5V19Q10 24 5.5 24Q10 24 10 29V34.5Q10 40 16 40M32 8Q38 8 38 13.5V19Q38 24 42.5 24Q38 24 38 29V34.5Q38 40 32 40",
      stroke: 4.4,
    },
    { role: "accent", accent: "amber", d: polyline(27, 15, 21, 33), stroke: 3.6 },
  ],
};

/** Trace lookup — find what happened earlier in a conversation: a page under a magnifier. */
const TRACE_LOOKUP_ART: AppArt = {
  tile: "white",
  ink: "graphite",
  layers: [
    { role: "tint", d: rect(7, 5, 23, 31, 4) },
    {
      role: "body",
      d: polyline(12, 12, 24, 12) + polyline(12, 18, 20, 18),
      stroke: 2.6,
      fine: true,
    },
    { role: "body", d: polyline(35.5, 35.5, 42, 42), stroke: 5.4 },
    { role: "body", d: ring(29, 29, 10, 4) },
    { role: "face", d: circle(29, 29, 6) },
  ],
};

/** A2UI — interfaces an Agent draws for you: a switch turned on, a spark of AI beside it. */
const A2UI_ART: AppArt = {
  tile: "white",
  ink: "blue",
  layers: [
    { role: "body", d: rect(5, 16, 38, 21, 10.5) },
    { role: "face", d: circle(32.5, 26.5, 7.5) },
    { role: "accent", accent: "amber", d: spark(14, 9, 5.5) },
  ],
};

/** Continual learning — an Agent that keeps getting better: a sprout, two leaves unfolding. */
const CONTINUAL_LEARNING_ART: AppArt = {
  tile: "white",
  ink: "green",
  layers: [
    { role: "body", d: polyline(24, 42, 24, 23), stroke: 4 },
    { role: "tint", d: "M24 27C13.5 27 8 21 8 12C17.5 12 24 17.5 24 27Z" },
    { role: "body", d: "M24 23C24 13 30 7 40 7C40 17 34 23 24 23Z" },
  ],
};

/** An RSI toolkit — the tools self-improvement runs on: a toolbox, its latch lit. */
const RSI_TOOLKIT_ART: AppArt = {
  tile: "white",
  ink: "amber",
  layers: [
    {
      role: "body",
      d: "M17.5 15V11A2.5 2.5 0 0 1 20 8.5H28A2.5 2.5 0 0 1 30.5 11V15",
      stroke: 3.4,
    },
    { role: "body", d: rect(5, 14, 38, 27, 6) },
    { role: "detail", d: polyline(5.5, 24.5, 42.5, 24.5), stroke: 2.6 },
    { role: "face", d: rect(19.5, 20.5, 9, 8.5, 2.5) },
  ],
};

/** Skill porting — carry a skill over from another tool: a box handed to a box, an arrow over. */
const SKILL_PORTING_ART: AppArt = {
  tile: "white",
  ink: "blue",
  layers: [
    { role: "tint", d: rect(5, 24, 17, 17, 4.5) },
    { role: "body", d: rect(26, 24, 17, 17, 4.5) },
    { role: "detail", d: "M13.5 19V15.5A6 6 0 0 1 19.5 9.5H29", stroke: 3.2 },
    { role: "detail", d: poly(28, 4.5, 35, 9.5, 28, 14.5) },
  ],
};

/** Firecrawl — search and fetch the web: a flame, its core lighter. */
const FIRECRAWL_ART: AppArt = {
  tile: "white",
  ink: "amber",
  layers: [
    {
      role: "body",
      d: "M24 4.5C31 12.5 38 18.5 38 28.5A14 14 0 0 1 10 28.5C10 21.5 14 17 17.5 13C18.5 18 20.5 20.5 23.5 21.5C24.5 15.5 23 10 24 4.5Z",
    },
    {
      role: "tint",
      d: "M24 25.5C28.5 29.5 31 32 31 35.5A7 7 0 0 1 17 35.5C17 32 20 29.5 24 25.5Z",
    },
  ],
};

/** Our plugins' artwork, by the package's short name. */
export const PLUGIN_ART: ReadonlyMap<string, AppArt> = new Map<string, AppArt>([
  ["agent-company", COMPANY_ART],
  ["agent-development", AGENT_DEVELOPMENT_ART],
  ["agent-state-git", AGENT_STATE_GIT_ART],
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
  ["default-rsi-toolkit", RSI_TOOLKIT_ART],
  ["rsi-workbench", BENCHMARK_ART],
  ["skill-porting", SKILL_PORTING_ART],
  ["use-firecrawl", FIRECRAWL_ART],
]);
