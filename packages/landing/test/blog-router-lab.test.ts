import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { blogAssetUrl } from "../src/lib/community-assets";
import { MD_COMPONENTS, REHYPE_PLUGINS, REMARK_PLUGINS } from "../src/pages/blog-post";

describe.each(["zh", "en"])("Router Lab (%s)", (lang) => {
  const body = readFileSync(join(__dirname, "../content/blog/router-lab." + lang + ".md"), "utf8");
  const html = renderToStaticMarkup(
    createElement(
      Markdown,
      {
        components: MD_COMPONENTS,
        remarkPlugins: REMARK_PLUGINS,
        rehypePlugins: REHYPE_PLUGINS,
      },
      body,
    ),
  );

  it("renders the four outcome groups and the initial costs for jointly correct answers", () => {
    const comparison = html.match(
      /<figure[^>]*data-figure="answer-pairs"[^>]*>.*?<\/figure>/s,
    )?.[0];
    expect(comparison?.match(/type="radio"/g)).toHaveLength(4);
    for (const count of [156, 26, 61, 57]) {
      expect(comparison).toContain(`>${count}</span>`);
    }
    expect(comparison).toContain("0.03");
    expect(comparison).toContain("3.48");
  });

  it("shows the routing diagram and numbers the eight figures in reading order", () => {
    const flow = html.match(/<figure[^>]*data-figure="routing-flow"[^>]*>.*?<\/figure>/s)?.[0];
    expect(flow).toContain("<svg");
    expect(flow).toContain("Qwen3.5-0.8B");
    const captions = Array.from(html.matchAll(/<figcaption>(?:图|Figure) (\d+)/g), (match) =>
      Number(match[1]),
    );
    expect(captions).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("presents the test comparison before the breakdown and validation sweep", () => {
    const [methods, walkthrough, results = "", cases] = body.split(/^## [345]\. /m);
    expect(methods).toContain('data-figure="routing-flow"');
    expect(methods).not.toContain("17.4%");
    expect(walkthrough).toContain("s-lora16.yaml");
    expect(walkthrough).toContain("04_evaluate.sh");
    const sections = results.split(/^### 4\.\d+ /m).slice(1);
    expect(sections[0]).toContain('data-figure="test-cost"');
    expect(sections[0]).toContain("17.4%");
    expect(sections[1]).toContain('data-figure="answer-pairs"');
    expect(sections[1]).toContain('data-figure="routed-answers"');
    expect(sections[2]).toContain('data-figure="source-savings"');
    expect(sections[3]).toContain('data-figure="validation-sweep"');
    expect(sections[4]).toContain('data-figure="run-tradeoffs"');
    expect(cases).toContain('data-figure="two-routes"');
    expect(cases).not.toMatch(/^## /m);
  });

  it("shows the training runs, test costs and savings by source", () => {
    const trials = html.match(/<figure[^>]*data-figure="run-tradeoffs"[^>]*>.*?<\/figure>/s)?.[0];
    expect(trials?.match(/<option\b/g)).toHaveLength(14);
    expect(trials).toContain("s-lora16");
    expect(trials).toContain("212/300");
    const costs = html.match(/<figure[^>]*data-figure="test-cost"[^>]*>.*?<\/figure>/s)?.[0];
    for (const amount of ["14.76", "12.20", "0.04"]) expect(costs).toContain(amount);
    const sources = html.match(/<figure[^>]*data-figure="source-savings"[^>]*>.*?<\/figure>/s)?.[0];
    expect(sources?.match(/<li>/g)).toHaveLength(6);
    expect(sources).toContain("WebInstruct");
    expect(sources).toContain("1.55");
  });

  it("reserves the space for each localized workbench screenshot before it loads", () => {
    const images = html.match(/<img\b[^>]*>/g) ?? [];
    expect(images).toHaveLength(14);
    for (const tag of images) {
      expect(tag).toContain(blogAssetUrl("router-lab-"));
      expect(tag).toContain("-" + lang + '.webp"');
      expect(tag).toMatch(/\balt="[^"]+"/);
      const width = tag.match(/\bwidth="(\d+)"/)?.[1];
      const height = tag.match(/\bheight="(\d+)"/)?.[1];
      expect(tag).toContain("aspect-ratio:" + width + "/" + height);
    }
  });

  it("renders separate copy buttons for training and evaluation", () => {
    const prompts =
      html.match(/<figure[^>]*data-widget="router-lab-prompt"[^>]*>.*?<\/figure>/gs) ?? [];
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(prompt).toContain("<button");
      expect(prompt).toContain("router-lora-1");
    }
    expect(prompts[0]).toContain("router_train.json");
    expect(prompts[1]).toContain("300");
  });
});
