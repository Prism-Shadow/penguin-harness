/**
 * The window under the headline of the home page.
 *
 * - Given either language, when the page is first painted, then the window is already at work: the
 *   person's sentence, the app beside the chat and the question put to it are there, the loop is
 *   on its first step, and nothing of the outcome is given away yet.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteLocaleProvider, SiteThemeProvider } from "@prismshadow/penguin-ui/site";
import { expect, it, vi } from "vitest";
import { HeroStage } from "../src/sections/hero-stage/hero-stage";

it.each([
  ["zh", "写一个退票客服机器人，按最新的退票规则回答", "明天的演出能退吗？"],
  ["en", "Write a refund support bot that follows the latest refund rules", "Can I return"],
])("is already at work at first paint in %s", (locale, sentence, question) => {
  vi.stubGlobal("localStorage", { getItem: () => locale });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  const html = renderToStaticMarkup(
    createElement(SiteLocaleProvider, {
      onLocale: () => {},
      children: createElement(SiteThemeProvider, null, createElement(HeroStage)),
    }),
  );
  vi.unstubAllGlobals();
  expect(html).toContain(sentence);
  expect(html).toContain(question);
  const loop = /<ol[^>]*>(.*?)<\/ol>/.exec(html)![1]!;
  const states = [...loop.matchAll(/data-state="(\w+)"/g)].map((step) => step[1]);
  expect(states[0]).toBe("now");
  expect(new Set(states.slice(1))).toEqual(new Set(["ahead"]));
  expect(html).toContain('class="bot-version" data-second="false"');
});
