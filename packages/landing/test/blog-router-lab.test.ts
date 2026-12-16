import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vitest";
import sweep from "../src/blog-widgets/router-lab-sweep.json";
import replay from "../src/blog-widgets/router-lab-test.json";
import {
  bestThresholdIndex,
  validationAt,
  validationStops,
} from "../src/blog-widgets/router-lab-threshold";
import { blogAssetUrl } from "../src/lib/community-assets";
import { MD_COMPONENTS, REHYPE_PLUGINS, REMARK_PLUGINS } from "../src/pages/blog-post";

it("replays the validation grid, the qualifying minimum and the all-Flash plateau", () => {
  expect(validationStops).toEqual([
    0, 0.05, 0.1, 0.15, 0.192046, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.515833, 1,
  ]);
  for (const row of sweep) expect(validationAt(row.threshold)).toEqual(row);
  expect(validationAt(0.235318).hy4).toBe(100);
  expect(validationAt(0.235319).hy4).toBe(99);
  expect(validationAt(0.515832).hy4).toBe(1);
  for (const value of [0.515833, 0.73, 1]) {
    expect(validationAt(value)).toMatchObject({ hy4: 0, correct: 144, cost: 0.026694 });
  }
});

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

  it("shows the routing diagram and numbers the figures in reading order", () => {
    const flow = html.match(/<figure[^>]*data-figure="routing-flow"[^>]*>.*?<\/figure>/s)?.[0];
    expect(flow).toContain("<svg");
    expect(flow).toContain("Qwen3.5-0.8B");
    const captions = Array.from(html.matchAll(/<figcaption>(?:图|Figure) (\d+)/g), (match) =>
      Number(match[1]),
    );
    expect(captions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });

  it("follows the research brief through data, training, results and analysis", () => {
    const [intro, data, training, results, cases, summary, appendix] = body.split(
      /^## (?:\d+\. |附录|Appendix)/m,
    );
    const figures = (section: string) =>
      [...section.matchAll(/data-figure="([^"]+)"/g)].map((match) => match[1]);
    expect(intro).toContain("AutoResearch");
    expect(figures(data!)).toEqual(["dataset"]);
    for (const count of ["1,500", "6,000", "800", "200", "300"]) expect(data).toContain(count);
    expect(figures(training!)).toEqual(["routing-flow"]);
    expect(intro! + data + training).not.toContain("17.4%");
    const [, config, checkpoints, validation, test, runs] = results!.split(/^### 3\.\d+ /m);
    expect(figures(config!)).toEqual(["training-config"]);
    expect(figures(checkpoints!)).toEqual(["training-loss"]);
    expect(checkpoints).toContain("125");
    expect(training! + config + checkpoints).not.toContain("0.192046");
    expect(figures(validation!)).toEqual(["round-table", "validation-choice"]);
    expect(validation).toContain("0.192046");
    expect(validation).not.toContain("17.4%");
    expect(figures(test!)).toEqual(["test-cost", "source-savings"]);
    expect(test).toContain("0.192046");
    expect(test).toContain("17.4%");
    expect(figures(runs!)).toEqual(["run-tradeoffs"]);
    const [, tuning, comparison, thresholds] = cases!.split(/^### 4\.\d+ /m);
    expect(tuning).toContain("penguin-harness-llm-dev/pull/2");
    for (const value of ["0.0006", "0.487", "28.7%", "24.4%"]) expect(tuning).toContain(value);
    expect(figures(comparison!)).toEqual(["answer-pairs"]);
    for (const value of ["5.59", "243", "81.0%", "42.6%"]) expect(comparison).toContain(value);
    expect(figures(thresholds!)).toEqual(["validation-sweep", "routed-answers"]);
    expect(summary).toContain("26");
    expect(appendix?.match(/^### /gm)).toHaveLength(3);
    expect(figures(appendix!)).toEqual(["agent-plugin", "learning-rate-example", "rerun-report"]);
    expect(appendix).toContain("Router-Lab-Manual-");
    expect(appendix).toContain("use-llamafactory-v0.4.0");
  });

  it("selects a threshold from validation results before reporting any test costs", () => {
    const example = html.match(/<figure[^>]*data-figure="round-table"[^>]*>.*?<\/figure>/s)?.[0];
    for (const value of ["71.89%", "11.02%", "7.57%", "9.52%", "0.1823", "0.15", "0.20", "720"]) {
      expect(example).toContain(value);
    }
    const validation = html.match(
      /<figure[^>]*data-figure="validation-choice"[^>]*>.*?<\/figure>/s,
    )?.[0];
    expect(validation).toMatch(/type="range" min="0" max="1"[^>]*value="0.192046"/);
    expect(validation).toContain("hy4-flash (58)");
    expect(validation).toContain("hy4 (142)");
    expect(validation).toContain("170 / 200");
    expect(validation).toContain("6.43");
    expect(validation).not.toContain("12.20");
  });

  it("shows six sources and distinct validation and test results", () => {
    const chart = html.match(/<figure[^>]*data-figure="dataset"[^>]*>.*?<\/figure>/s)?.[0];
    expect(chart?.match(/aria-pressed=/g)).toHaveLength(6);
    expect(chart).toContain("1,500");
    for (const source of [
      "SuperGPQA",
      "WebInstruct",
      "Big-Math",
      "MMLU-Pro",
      "MATH-500",
      "AIME 2025",
    ]) {
      expect(chart).toContain(source);
    }
    expect(chart).toContain("905/1500");
    expect(chart).toContain("1092/1500");
    const widget = html.match(
      /<figure[^>]*data-figure="validation-sweep"[^>]*>.*?<\/figure>/s,
    )?.[0];
    expect(widget?.match(/type="range"/g)).toHaveLength(2);
    const rows = widget
      ?.split('type="range"')[0]
      ?.match(/<button [^>]*aria-pressed=[^>]*>.*?<\/button>/gs);
    expect(rows?.map((row) => row.match(/0\.\d{6}/)?.[0])).toEqual([
      "0.184456",
      "0.186945",
      "0.192046",
      "0.212763",
      "0.515833",
    ]);
    for (const [i, savings] of ["14.8%", "15.9%", "17.4%", "26.1%", "99.7%"].entries()) {
      expect(rows?.[i]).toContain(savings);
    }
    expect(rows?.[2]).toContain('aria-pressed="true"');
    expect(rows?.[4]).toContain("0.0428");
    expect(widget).toContain("6.43");
    expect(widget).toContain("12.20");
  });

  it("connects only the five Pareto-efficient runs in order of increasing test cost", () => {
    const trials = html.match(/<figure[^>]*data-figure="run-tradeoffs"[^>]*>.*?<\/figure>/s)?.[0];
    expect(trials?.match(/<option\b/g)).toHaveLength(14);
    const frontier = trials?.match(/<optgroup[^>]*>(.*?)<\/optgroup>/s)?.[1];
    expect(Array.from(frontier!.matchAll(/<option[^>]*>(.*?)<\/option>/g), (m) => m[1])).toEqual([
      "b1-l64-lr5e5-bal",
      "b1-l64-lr5e5-e2",
      "base-1",
      "b1-lora16",
      "t-bin2",
    ]);
    const points = trials?.match(/<polyline[^>]*points="([^"]+)"/)?.[1]?.split(" ");
    expect(points).toHaveLength(5);
    expect(trials).not.toContain('role="tooltip"');
    expect(trials?.match(/<svg.*?<\/svg>/s)?.[0]).not.toContain("11.80");
    expect(trials).toMatch(/<option selected="">s-lora16<\/option>/);
    expect(trials).toContain("212/300");
    expect(trials).toContain("LoRA r16");
    expect(trials).toContain("1e-4");
  });

  it("shows test costs and savings by source", () => {
    const costs = html.match(/<figure[^>]*data-figure="test-cost"[^>]*>.*?<\/figure>/s)?.[0];
    for (const amount of ["14.76", "12.20", "0.04"]) expect(costs).toContain(amount);
    const sources = html.match(/<figure[^>]*data-figure="source-savings"[^>]*>.*?<\/figure>/s)?.[0];
    expect(sources?.match(/<li>/g)).toHaveLength(6);
    expect(sources).toContain("WebInstruct");
    expect(sources).toContain("1.55");
  });

  it("reserves the space for each localized workbench screenshot before it loads", () => {
    const images = html.match(/<img\b[^>]*>/g) ?? [];
    expect(images).toHaveLength(5);
    for (const tag of images) {
      expect(tag).toContain(blogAssetUrl("router-lab-"));
      expect(tag).toContain("-" + lang + '.webp"');
      expect(tag).toMatch(/\balt="[^"]+"/);
      const width = tag.match(/\bwidth="(\d+)"/)?.[1];
      const height = tag.match(/\bheight="(\d+)"/)?.[1];
      expect(tag).toContain("aspect-ratio:" + width + "/" + height);
    }
  });

  it("keeps the original research brief and the published-data exercise separately copyable", () => {
    const prompts =
      html.match(/<figure[^>]*data-widget="router-lab-prompt"[^>]*>.*?<\/figure>/gs) ?? [];
    expect(prompts).toHaveLength(2);
    expect(prompts[0]?.split("\n\n")).toHaveLength(3);
    for (const detail of ["<button", "Hugging Face", "LoRA", "Qwen3.5-0.8B", "hy4-flash"]) {
      expect(prompts[0]).toContain(detail);
    }
    for (const detail of ["<button", "router-lab-manual-v1.3.2", "s-lora16", "LoRA", "300"]) {
      expect(prompts[1]).toContain(detail);
    }
    expect(prompts[1]).not.toContain("Hugging Face");
  });
});

describe("Router Lab threshold selection", () => {
  it("aligns the test readout with every validation threshold", () => {
    expect(sweep).toHaveLength(219);
    expect(replay.map((row) => row.threshold)).toEqual(sweep.map((row) => row.threshold));
    for (const [i, row] of replay.entries()) {
      expect(row.hy4).toBeLessThanOrEqual(replay[i - 1]?.hy4 ?? 300);
      expect(row.correct).toBeLessThanOrEqual(300);
      expect(row.cost).toBeGreaterThan(0);
    }
  });

  it("minimizes validation cost subject to the selected accuracy floor", () => {
    for (let floor = 144; floor <= 173; floor++) {
      const eligible = sweep.filter((row) => row.correct >= floor);
      const chosen = sweep[bestThresholdIndex(floor)]!;
      expect(chosen.correct).toBeGreaterThanOrEqual(floor);
      expect(chosen.cost).toEqual(Math.min(...eligible.map((row) => row.cost)));
    }
  });

  it.each([
    [173, 0.184456, 217, 12.568422],
    [172, 0.186945, 215, 12.418165],
    [170, 0.192046, 212, 12.196948],
    [166, 0.212763, 212, 10.910263],
    [144, 0.515833, 182, 0.042753],
  ] as const)(
    "replays the validation choice for a target of %i without optimizing on test",
    (target, threshold, correct, cost) => {
      expect(replay[bestThresholdIndex(target)]).toMatchObject({ threshold, correct, cost });
    },
  );
});
