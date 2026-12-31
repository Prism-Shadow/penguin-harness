/**
 * The home page's canvas of logos (src/sections/adapters): what it plays, where things stand, and
 * what it says to a reader who cannot see it.
 * - Given the self-evolution algorithms, when their scene plays to its end, then each has been
 *   plugged in once, every app has been served by two different ones and has gone up by one
 *   version each time, and nothing comes after.
 * - Given either language, when the algorithms are rendered, then every one is there by name, each
 *   that has a paper links to it, and the finished picture stands from the first paint.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  EVOLVING_APPS,
  ROUNDS,
  RSI_TOOLKITS,
  nextProgress,
  versionOf,
} from "../src/sections/adapters/algorithms";
import type { Progress } from "../src/sections/adapters/algorithms";
import { AlgorithmsScene } from "../src/sections/adapters/algorithms-scene";
import { AdaptersCanvas } from "../src/sections/adapters/canvas";
import { layoutFor, pointsAlong, wireTo } from "../src/sections/adapters/layout";
import type { Layout, Point } from "../src/sections/adapters/layout";
import {
  CHAT_APPS,
  MODEL_VENDORS,
  exchangeAt,
  modelInUse,
  nextMoment,
} from "../src/sections/adapters/run";
import type { Moment } from "../src/sections/adapters/run";
import { pictureText } from "../src/sections/adapters/strings";

const WIDE_CANVAS = 1104;
const PHONE_CANVAS = 328;
const layouts: ReadonlyArray<[string, Layout]> = [
  ["wide", layoutFor(WIDE_CANVAS)],
  ["phone", layoutFor(PHONE_CANVAS)],
];

describe("what the canvas plays", () => {
  it("changes either the chat app or the model between two exchanges, never both", () => {
    for (let i = 0; i < 100; i++) {
      const now = exchangeAt(i);
      const next = exchangeAt(i + 1);
      expect(Number(now.app !== next.app) + Number(now.model !== next.model)).toBe(1);
    }
  });

  it("comes round to every chat app and every model", () => {
    const played = Array.from({ length: MODEL_VENDORS.length * 2 }, (_, i) => exchangeAt(i));
    expect(new Set(played.map((e) => e.app)).size).toBe(CHAT_APPS.length);
    expect(new Set(played.map((e) => e.model)).size).toBe(MODEL_VENDORS.length);
  });

  it("keeps one model from the question to the reply, and changes it only afterwards", () => {
    let moment: Moment = { index: 0, beat: "ask" };
    for (let i = 0; i < 60; i++) {
      const next = nextMoment(moment);
      if (modelInUse(next) !== modelInUse(moment)) {
        expect(moment.beat).toBe("rest");
        expect(next.index).toBe(moment.index);
      }
      moment = next;
    }
  });
});

describe("where things stand", () => {
  const gap = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

  it.each(layouts)("%s: every logo is inside the canvas and clear of the others", (_, layout) => {
    const points = [...Object.values(layout.apps), ...Object.values(layout.models)];
    for (const [i, p] of points.entries()) {
      expect(p.x - layout.tile / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + layout.tile / 2).toBeLessThanOrEqual(layout.width);
      expect(p.y - layout.tile / 2).toBeGreaterThanOrEqual(0);
      expect(p.y + layout.tile / 2).toBeLessThanOrEqual(layout.height);
      for (const other of points.slice(i + 1)) expect(gap(p, other)).toBeGreaterThan(layout.tile);
    }
  });

  it.each(layouts)("%s: a message runs from the agent to its logo and behind no other", (_, l) => {
    const logos = [...Object.values(l.apps), ...Object.values(l.models)];
    for (const logo of logos) {
      const path = pointsAlong(wireTo(l, logo), 60);
      expect(path[0]).toEqual(l.agent);
      expect(gap(path.at(-1)!, logo)).toBeLessThan(0.01);
      for (const other of logos.filter((o) => o !== logo)) {
        for (const p of path) expect(gap(p, other)).toBeGreaterThan(l.tile / 2);
      }
    }
  });
});

describe("what it says", () => {
  it.each(["zh", "en"] as const)("%s: one picture, described in words, no tab stops", (locale) => {
    const html = renderToStaticMarkup(createElement(AdaptersCanvas, { locale }));
    expect(html.match(/role="img"/g)).toHaveLength(1);
    expect(html).toContain(`aria-label="${pictureText(locale)}"`);
    expect(html).not.toMatch(/tabindex|<a |<button/);
    for (const name of ["Telegram", "QQ", "Anthropic", "DeepSeek", "vLLM"]) {
      expect(pictureText(locale)).toContain(name);
    }
  });
});

describe("the algorithms on their one interface", () => {
  it("plugs each in once and takes every app up a version at a time", () => {
    const versions = EVOLVING_APPS.map((_, app) => [versionOf(app, null)]);
    let last: Progress | null = null;
    for (let at: Progress | null = { round: 0, beat: "plug" }; at; at = nextProgress(at)) {
      last = at;
      versions.forEach((seen, app) => {
        const version = versionOf(app, at);
        if (version !== seen.at(-1)) seen.push(version);
      });
    }
    expect(versions).toEqual(EVOLVING_APPS.map(() => [1, 2, 3]));
    expect(last).toEqual({ round: RSI_TOOLKITS.length - 1, beat: "better" });
    expect(new Set(ROUNDS.map(({ algorithm }) => algorithm)).size).toBe(RSI_TOOLKITS.length);
  });

  it.each(["zh", "en"] as const)("%s: named, linked to its paper, and finished", (locale) => {
    const html = renderToStaticMarkup(
      createElement(AlgorithmsScene, { locale, onPlaying: () => {} }),
    );
    for (const { name, arxiv } of RSI_TOOLKITS) {
      expect(html).toContain(`<strong>${name}</strong>`);
      if (arxiv) expect(html).toContain(`href="https://arxiv.org/abs/${arxiv}"`);
    }
    expect(html.match(/>v3</g)).toHaveLength(EVOLVING_APPS.length);
  });
});
