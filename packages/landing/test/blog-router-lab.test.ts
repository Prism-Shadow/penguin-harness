import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vitest";
import sweep from "../src/blog-widgets/router-lab-sweep.json";
import replay from "../src/blog-widgets/router-lab-test.json";
import { bestThresholdIndex } from "../src/blog-widgets/router-lab-threshold";
import { blogAssetUrl } from "../src/lib/community-assets";
import { S, setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { MD_COMPONENTS, REHYPE_PLUGINS, REMARK_PLUGINS } from "../src/pages/blog-post";

describe.each(["zh", "en"])("Router Lab (%s)", (lang) => {
  const body = readFileSync(join(__dirname, "../content/blog/router-lab." + lang + ".md"), "utf8");
  const previous = S;
  setActiveStrings(lang === "zh" ? zh : en);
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
  setActiveStrings(previous);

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
    const sections = body.split(/^## /m);
    expect(sections).toHaveLength(7);
    const [intro, data, plan, results, cases, summary, appendix] = sections;
    const figures = (section: string) =>
      [...section.matchAll(/data-figure="([^"]+)"/g)].map((match) => match[1]);
    const opening = intro!.split("\n---\n")[1]?.trimStart().split("\n")[0];
    expect(opening).toContain("AutoResearch");
    expect(figures(data!)).toEqual(["dataset"]);
    expect(data).toContain('class="callout-title"');
    for (const count of ["1,500", "6,000", "800", "200", "300"]) expect(data).toContain(count);
    expect(figures(plan!)).toEqual(["routing-flow", "training-config"]);
    const [, , , config, evaluation] = plan!.split(/^### 2\.\d+ /m);
    expect(config).toContain("s-lora16");
    expect(evaluation).toContain("AUC");
    expect(evaluation).toContain('class="callout-title"');
    expect(figures(evaluation!)).toEqual(["training-config"]);
    expect(intro! + data + plan).not.toContain("17.4%");
    expect(results?.match(/^### 3\.\d+/gm)).toEqual(["### 3.1", "### 3.2", "### 3.3", "### 3.4"]);
    const [, training, checkpoints, validation, test] = results!.split(/^### 3\.\d+ /m);
    expect(figures(training!)).toEqual(["training-loss"]);
    expect(training).toContain("150");
    expect(checkpoints).toContain("125");
    expect(checkpoints).toContain("0.688");
    expect(plan! + training + checkpoints).not.toContain("0.192046");
    expect(figures(validation!)).toEqual(["round-table", "validation-choice"]);
    expect(validation).toContain("0.192046");
    expect(validation).not.toContain("17.4%");
    expect(figures(test!)).toEqual(["test-cost", "source-savings"]);
    expect(test).toContain("0.192046");
    expect(test).toContain("17.4%");
    expect(test).toContain('class="callout-title"');
    expect(cases?.match(/^### 4\.\d+/gm)).toEqual(["### 4.1", "### 4.2"]);
    const [, comparison, thresholds] = cases!.split(/^### 4\.\d+ /m);
    expect(figures(comparison!)).toEqual(["answer-pairs"]);
    for (const value of ["5.59", "243", "81.0%", "2.88", "87", "239"])
      expect(comparison).toContain(value);
    expect(figures(thresholds!)).toEqual([
      "threshold-comparison",
      "routed-answers",
      "equal-pass-cost",
    ]);
    expect(thresholds).toContain("0.184456");
    for (const value of ["0.182261", "0.184456", "173/200", "6.69", "6.57"]) {
      expect(validation).toContain(value);
    }
    expect(appendix?.match(/^### /gm)).toHaveLength(3);
    expect(figures(appendix!)).toEqual(["agent-plugin", "learning-rate-example", "rerun-report"]);
    expect(appendix).toContain("Router-Lab-Manual-");
    expect(appendix).toContain("use-llamafactory-v0.4.0");
    expect(appendix).toContain(lang === "zh" ? "图 14" : "Figure 14");
    expect(appendix).toContain(lang === "zh" ? "图 15" : "Figure 15");
    expect(summary).toContain("AutoResearch");
    const repository =
      "https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab";
    expect(summary).toContain("](" + repository + ")");
    expect(appendix).not.toContain("](" + repository + ")");
    expect(appendix?.match(/data-widget="router-lab-prompt"[^>]*>(.*?)<\/figure>/s)?.[1]).toContain(
      repository,
    );
  });

  it("compares test results and theoretical costs for 217 correct answers", () => {
    const chart = html.match(/<figure[^>]*data-figure="equal-pass-cost"[^>]*>.*?<\/figure>/s)?.[0];
    expect(chart).toContain("72.3%");
    expect(chart).toContain(lang === "zh" ? "根据逐题记录推算" : "Theoretical costs");
    for (const [assignment, cost, savings] of [
      ["hy4-flash 0 · hy4 300", "14.76", ""],
      ["hy4-flash 80 · hy4 220", "12.57", "14.8%"],
      ["hy4-flash 213 · hy4 87", "5.71", "61.3%"],
      ["hy4-flash 265 · hy4 35", "0.73", "95.0%"],
    ] as const) {
      expect(chart).toContain(assignment);
      expect(chart).toContain(cost);
      if (savings) expect(chart).toContain(savings);
    }
  });

  it("selects a threshold from validation results before reporting any test costs", () => {
    const example = html.match(/<figure[^>]*data-figure="round-table"[^>]*>.*?<\/figure>/s)?.[0];
    for (const value of ["71.89%", "11.02%", "7.57%", "9.52%", "0.1823", "0.15", "0.20", "720"]) {
      expect(example).toContain(value);
    }
    const validation = html.match(
      /<figure[^>]*data-figure="validation-choice"[^>]*>.*?<\/figure>/s,
    )?.[0];
    const options = [...validation!.matchAll(/<input[^>]*type="radio"[^>]*value="([^"]+)"[^>]*>/g)];
    expect(options.map((match) => match[1])).toEqual([
      "0.00",
      "0.15",
      "0.184456",
      "0.192046",
      "0.20",
      "0.25",
    ]);
    expect(options[3]?.[0]).toContain("checked");
    expect(validation).not.toContain('type="range"');
    expect(validation).not.toContain("<button");
    expect(validation).toContain("hy4-flash (58)");
    expect(validation).toContain("hy4 (142)");
    expect(validation).toContain("170 / 200");
    expect(validation).toContain("6.43");
    expect(validation).not.toContain("12.20");
  });

  it("shows six dataset shares in the ring chart", () => {
    const chart = html.match(/<figure[^>]*data-figure="dataset"[^>]*>.*?<\/figure>/s)?.[0];
    const labels = chart?.match(/<button [^>]*aria-pressed="false"[^>]*>.*?<\/button>/gs);
    expect(chart?.match(/<path [^>]*fill="currentColor"/g)).toHaveLength(6);
    expect(labels).toHaveLength(6);
    const distribution = [
      ["SuperGPQA", 450, "30%"],
      ["WebInstruct", 345, "23%"],
      ["Big-Math", 300, "20%"],
      ["MMLU-Pro", 225, "15%"],
      ["MATH-500", 150, "10%"],
      ["AIME 2025", 30, "2%"],
    ] as const;
    for (const [i, [source, count, share]] of distribution.entries()) {
      expect(labels?.[i]).toContain(source);
      expect(labels?.[i]).toContain(`>${count}`);
      expect(labels?.[i]).toContain(`>${share}</span>`);
    }
    for (const value of ["1,500", "905/1500", "60.3%", "1092/1500", "72.8%"]) {
      expect(chart).toContain(value);
    }
  });

  it("separates question selection from scoring and labeling", () => {
    const selection = body.split("### 1.1 ")[1]?.split("### 1.2 ")[0];
    const labeling = body.split("### 1.2 ")[1]?.split("### 1.3 ")[0];
    expect(selection).toContain('data-figure="dataset"');
    expect(selection).not.toContain("candidates.jsonl");
    expect(selection).not.toContain("answers.jsonl");
    for (const value of ["answers.jsonl", "6,000", "905", "60.3%", "1,092", "72.8%"]) {
      expect(labeling).toContain(value);
    }
  });

  it("shows distinct validation and test results for each pass rate target", () => {
    const widget = html.match(
      /<figure[^>]*data-figure="threshold-comparison"[^>]*>.*?<\/figure>/s,
    )?.[0];
    expect(widget).not.toContain('type="range"');
    expect(widget).not.toContain("<svg");
    const rows = widget?.match(/<button [^>]*aria-pressed=[^>]*>.*?<\/button>/gs);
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
    expect(rows?.[0]).toContain('aria-pressed="true"');
    expect(rows?.[4]).toContain("0.0428");
    expect(widget).toContain("173/200");
    expect(widget).toContain("217/300");
    expect(widget).toContain("6.57");
    expect(widget).toContain("12.57");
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

  it("keeps the sample research brief and the published-data exercise separately copyable", () => {
    const prompts =
      html.match(/<figure[^>]*data-widget="router-lab-prompt"[^>]*>.*?<\/figure>/gs) ?? [];
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(prompt).toContain(lang === "zh" ? "2 个百分点" : "two percentage points");
    }
    expect(prompts[0]?.split("\n\n")).toHaveLength(3);
    expect(prompts[0]).toContain(lang === "zh" ? "详细的实验报告" : "detailed experiment report");
    expect(prompts[1]).toContain(lang === "zh" ? "等我确认" : "Wait for my confirmation");
    for (const detail of ["<button", "Hugging Face", "LoRA", "Qwen3.5-0.8B", "hy4-flash"]) {
      expect(prompts[0]).toContain(detail);
    }
    for (const detail of ["<button", "router-lab-manual-v1.3.2", "s-lora16", "LoRA", "300"]) {
      expect(prompts[1]).toContain(detail);
    }
    expect(prompts[0]).not.toMatch(/分流阈值|threshold/i);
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

  it("breaks the six-way tie at 173 correct using validation cost", () => {
    const highest = Math.max(...sweep.map((row) => row.correct));
    const ties = sweep.filter((row) => row.correct === highest);
    expect(highest).toBe(173);
    expect(ties).toHaveLength(6);
    expect(ties).toContainEqual({ threshold: 0.182261, hy4: 152, correct: 173, cost: 6.69484 });
    expect(sweep[bestThresholdIndex(highest)]).toEqual({
      threshold: 0.184456,
      hy4: 148,
      correct: 173,
      cost: 6.568509,
    });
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
