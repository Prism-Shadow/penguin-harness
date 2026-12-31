/**
 * The home page's section on deep adaptation (src/sections/adapters).
 * - Given the conversation's film, when it plays, then every question is answered, each reply
 *   follows its question, and the model changes between the two and never inside one.
 * - Given either language, when the figure is rendered, then it stands finished from the first
 *   paint: both exchanges said, the second model shown, and every vendor there by name.
 * - Given the chat apps, when the figure is rendered, then they are one tab stop, each by name.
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
    for (const { name, paper } of RSI_TOOLKITS) {
      expect(html).toContain(`<strong>${name}</strong>`);
      if (!paper) continue;
      expect(html).toContain(`href="https://arxiv.org/abs/${paper.arxiv}"`);
      // It names where the paper was published, never its number.
      expect(html).not.toContain(`>${paper.arxiv}<`);
    }
    expect(html.match(/>v3</g)).toHaveLength(EVOLVING_APPS.length);
  });
});
