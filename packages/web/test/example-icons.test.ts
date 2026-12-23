/**
 * Every example of every "Create with AI" dialog, and every suggested schedule, wears an icon of
 * the app set that is its own: a drawing named by its key (`idea/<key>`), or the icon of the thing
 * it is about, a plugin's here or a model service's own mark (library/model provider-mark.test.ts).
 * None falls back to the default app icon.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_ICON_FILES } from "@prismshadow/penguin-kit";
import { AiExamples } from "@prismshadow/penguin-library-agent/web/ai-create/ai-create-panel";
import {
  scheduleExamples,
  scheduleSuggestions,
} from "@prismshadow/penguin-library-session/web/schedules/schedule-suggestions";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

const keys = (examples: readonly { key: string }[]) => examples.map((example) => example.key);

/** The surfaces whose examples are ideas, by their examples' keys. */
const IDEAS = {
  agents: keys(en.agent.aiExamples),
  vault: keys(en.vault.aiAddExamples),
  apps: Object.keys(en.appCenter.aiCreateExamples),
};

const drawn = (examples: { key: string; label: string; prompt: string; icon?: ReactNode }[]) => {
  const html = renderToStaticMarkup(
    createElement(AiExamples, { examples, value: "", onChange: () => undefined }),
  );
  return [...html.matchAll(/<img[^>]* src="([^"]+)"/g)].map((match) => match[1]!);
};

describe("an example's icon", () => {
  it.each(Object.entries(IDEAS))("is a drawing of its own on every card of %s", (_surface, all) => {
    const icons = drawn(all.map((key) => ({ key, label: key, prompt: key })));
    expect(icons).toHaveLength(all.length);
    all.forEach((key, i) => expect(icons[i]).toContain(`idea--${key}.`));
  });

  it("is the schedule's own in both places that suggest schedules", () => {
    for (const mode of ["session", "agent"] as const) {
      const suggested = scheduleSuggestions(mode).map((s) => s.icon.replace("/", "--"));
      for (const stem of suggested) expect(APP_ICON_FILES).toHaveProperty(stem);
      expect(new Set(suggested).size).toBe(suggested.length);
      drawn(scheduleExamples(mode)).forEach((src, i) => expect(src).toContain(`${suggested[i]}.`));
    }
  });

  it("is the plugin's drawing on an import example", () => {
    for (const { key } of en.plugins.importExamples)
      expect(APP_ICON_FILES).toHaveProperty([`@penguinharness--${key}`]);
  });

  it("covers both languages' lists alike", () => {
    expect(keys(zh.agent.aiExamples)).toEqual(IDEAS.agents);
    expect(keys(zh.vault.aiAddExamples)).toEqual(IDEAS.vault);
    expect(Object.keys(zh.appCenter.aiCreateExamples)).toEqual(IDEAS.apps);
    expect(keys(zh.plugins.importExamples)).toEqual(keys(en.plugins.importExamples));
  });
});
