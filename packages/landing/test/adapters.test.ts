/**
 * The home page's section on deep adaptation (src/sections/adapters).
 * - Given the conversation's film, when it plays, then every question is answered, each reply
 *   follows its question, and the model changes between the two and never inside one.
 * - Given either language, when the figure is rendered, then it stands finished from the first
 *   paint: both exchanges said, the second model shown, and every vendor there by name.
 * - Given the chat apps, when the figure is rendered, then they are one tab stop, each by name.
 * - Given the self-evolution algorithms, when their board plays to its end, then each chip has gone
 *   in and worked once, never more than one is out, and nothing comes after.
 * - Given any width a page can have, when the board is laid out, then chips and interface stand
 *   apart inside it, and every trace reaches the interface without crossing another or a chip.
 * - Given either language, when the algorithms are rendered, then every one is there by name, each
 *   that has a paper links to it, and the finished picture stands from the first paint.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FINISHED,
  RSI_TOOLKITS,
  chipAtWork,
  chipOut,
  nextProgress,
} from "../src/sections/adapters/algorithms";
import type { Progress } from "../src/sections/adapters/algorithms";
import { AlgorithmsScene } from "../src/sections/adapters/algorithms-scene";
import { layBoard, wayAlong } from "../src/sections/adapters/board";
import type { Box, Point } from "../src/sections/adapters/board";
import { AdaptersCanvas } from "../src/sections/adapters/canvas";
import { MODELS_IN_USE, THINKING_LEVEL } from "../src/sections/adapters/models";
import {
  CHAT_APPS,
  LAST,
  MOMENTS,
  lightAt,
  modelInUse,
  momentAt,
  said,
} from "../src/sections/adapters/run";
import { adaptersStrings } from "../src/sections/adapters/strings";

describe("the conversation, second by second", () => {
  const film = Array.from({ length: 150 }, (_, i) => momentAt(i / 10));

  it("says nothing before it begins and everything by its end", () => {
    expect(film[0]).toBe(-1);
    expect(film.at(-1)).toBe(LAST);
    expect(said(-1, 0)).toEqual({ question: false, reply: false });
    expect(said(LAST, 1)).toEqual({ question: true, reply: true });
  });

  it("answers a question before the next one is asked, and never before it is asked", () => {
    for (const moment of film) {
      const [first, second] = [said(moment, 0), said(moment, 1)];
      if (first.reply) expect(first.question).toBe(true);
      if (second.question) expect(first.reply).toBe(true);
      if (second.reply) expect(second.question).toBe(true);
    }
  });

  it("answers each question on one model, and changes it once, between the two", () => {
    const models = MOMENTS.map(({ round, beat }, i) => ({ round, beat, model: modelInUse(i) }));
    for (const { round, beat, model } of models) {
      if (beat !== "change") expect(model).toBe(round);
    }
  });

  it("sends a question towards the model and its answer the same way back", () => {
    for (const round of [0, 1]) {
      const lights = MOMENTS.flatMap((m, i) => (m.round === round ? [lightAt(i)] : []));
      expect(lights.filter(Boolean)).toEqual([
        { wire: "chat", forth: true },
        { wire: "model", forth: true },
        { wire: "model", forth: false },
        { wire: "chat", forth: false },
      ]);
    }
  });

  it("keeps a thinking level that both models have", () => {
    for (const { levels } of MODELS_IN_USE) expect(levels).toContain(THINKING_LEVEL);
  });
});

describe.each(["zh", "en"] as const)("%s: the figure in the first paint", (locale) => {
  const s = adaptersStrings(locale);
  const html = renderToStaticMarkup(createElement(AdaptersCanvas, { locale, held: false }));

  it("is finished", () => {
    expect(html).not.toContain('data-said="false"');
    const shown = html.match(/<div class="spec" data-shown="true"[^>]*><p[^>]*>([^<]+)/g);
    expect(shown).toHaveLength(1);
    expect(shown![0]).toContain(MODELS_IN_USE[1].name);
  });

  it("names every vendor and says what it shows", () => {
    expect(html).toContain(`aria-label="${s.picture}"`);
    for (const name of Object.values(s.models)) expect(html).toContain(`>${name}</span>`);
  });

  it("has one tab stop, the chat app shown, and the others by their names", () => {
    expect(html.match(/role="tab"/g)).toHaveLength(CHAT_APPS.length);
    expect(html.match(/tabindex="0"/gi)).toHaveLength(1);
    for (const app of CHAT_APPS) expect(html).toContain(`aria-label="${s.apps[app]}"`);
    expect(html).not.toMatch(/<a /);
  });
});

describe("the algorithms on their board", () => {
  it("lets each chip go in and work once, with one chip out at a time", () => {
    const worked: number[] = [];
    let last: Progress | null = null;
    let out = chipOut(null);
    for (let at: Progress | null = { turn: 0, beat: "plug" }; at; at = nextProgress(at)) {
      // The chip that was out is the one that goes in and works.
      if (at.beat === "run") {
        expect(chipAtWork(at)).toBe(out);
        worked.push(chipAtWork(at)!);
      }
      if (at.beat === "lift") {
        out = chipOut(at);
        expect(out).not.toBe(chipAtWork(at));
      }
      last = at;
    }
    expect([...worked].sort((a, b) => a - b)).toEqual(RSI_TOOLKITS.map((_, i) => i));
    expect(last).toEqual(FINISHED);
    // It ends with the chip out that was out at first, so a second run would begin seamlessly.
    expect(out).toBe(chipOut(null));
  });

  const apart = (a: Box, b: Box) =>
    a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y;
  const turns = ([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point) =>
    Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const cross = (a: readonly Point[], b: readonly Point[]) =>
    a.slice(1).some((a2, i) =>
      b.slice(1).some((b2, j) => {
        const [a1, b1] = [a[i]!, b[j]!];
        return (
          turns(a1, a2, b1) * turns(a1, a2, b2) < 0 && turns(b1, b2, a1) * turns(b1, b2, a2) < 0
        );
      }),
    );

  it.each([320, 350, 374, 480, 679, 680, 720, 900, 976, 1184])("at %i px, has room", (width) => {
    const { hub, places, height } = layBoard(width);
    expect(places).toHaveLength(RSI_TOOLKITS.length);
    const boxes = [hub, ...places];
    for (const [i, box] of boxes.entries()) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      for (const other of boxes.slice(i + 1)) expect(apart(box, other)).toBe(true);
    }
    const traces = places.flatMap((place) => place.traces);
    for (const [i, trace] of traces.entries()) {
      for (const other of traces.slice(i + 1)) expect(cross(trace, other)).toBe(false);
      for (const { at } of wayAlong(trace)) {
        const dot = { x: at[0], y: at[1], width: 0, height: 0 };
        for (const box of boxes) expect(apart(dot, box)).toBe(true);
      }
      // A pin's length from the interface, and straight into it.
      const [x, y] = trace.at(-1)!;
      const beside = Math.max(hub.x - x, x - hub.x - hub.width);
      const above = Math.max(hub.y - y, y - hub.y - hub.height);
      expect(Math.max(beside, above)).toBeCloseTo(6);
    }
  });

  it.each(["zh", "en"] as const)("%s: named, linked to its paper, and finished", (locale) => {
    const html = renderToStaticMarkup(
      createElement(AlgorithmsScene, { locale, onPlaying: () => {} }),
    );
    for (const { name, paper } of RSI_TOOLKITS) {
      expect(html).toContain(`<strong>${name}</strong>`);
      if (!paper) continue;
      expect(html).toContain(`href="https://arxiv.org/abs/${paper.arxiv}"`);
      // It names where the paper was published, never its number.
      expect(html).not.toContain(`>${paper.arxiv}<`);
    }
    // One chip is out of its socket, all others are plugged in.
    expect(html.match(/<li[^>]*data-out="true"/g)).toHaveLength(1);
  });
});
