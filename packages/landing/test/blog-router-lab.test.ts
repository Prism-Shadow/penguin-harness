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

  it("shows each group’s share and selects questions only hy4-flash got right", () => {
    const comparison = html.match(
      /<figure[^>]*data-figure="answer-pairs"[^>]*>.*?<\/figure>/s,
    )?.[0];
    expect(comparison?.match(/type="radio"/g)).toHaveLength(4);
    for (const [count, share] of [
      [156, "52%"],
      [26, "8.7%"],
      [61, "20.3%"],
      [57, "19%"],
    ] as const) {
      expect(comparison).toContain(`>${count}<span`);
      expect(comparison).toContain(`>${share}</span>`);
    }
    expect(comparison).toContain(lang === "zh" ? "这 26 道题" : "these 26 questions");
    expect(comparison).toContain(lang === "zh" ? "不到 0.01 元" : "&lt; CNY 0.01");
    expect(comparison).toContain("2.83");
  });

  it("shows the routing diagram and numbers the figures in reading order", () => {
    const flow = html.match(/<figure[^>]*data-figure="routing-flow"[^>]*>.*?<\/figure>/s)?.[0];
    expect(flow).toContain("<svg");
    expect(flow).toContain("Qwen3.5-0.8B");
    const captions = Array.from(html.matchAll(/<figcaption>(?:图|Figure) (\d+)/g), (match) =>
      Number(match[1]),
    );
    expect(captions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("follows the research brief through data, training, results and analysis", () => {
    const sections = body.split(/^## /m);
    expect(sections).toHaveLength(8);
    const [intro, request, data, plan, results, cases, summary, appendix] = sections;
    const figures = (section: string) =>
      [...section.matchAll(/data-figure="([^"]+)"/g)].map((match) => match[1]);
    const opening = intro!.split("\n---\n")[1]?.trimStart().split("\n")[0];
    expect(opening).toContain("AutoResearch");
    expect(figures(data!)).toEqual(["dataset"]);
    expect(data).toContain('class="callout-title"');
    for (const count of ["1,500", "6,000", "800", "200", "300"]) expect(data).toContain(count);
    expect(figures(plan!)).toEqual(["routing-flow", "training-config"]);
    const [, , , config, evaluation] = plan!.split(/^### 3\.\d+ /m);
    expect(config).toContain("s-lora16");
    expect(evaluation).toContain("AUC");
    expect(evaluation).toContain(
      lang === "zh"
        ? "验证集通过率降幅不超过 1 个百分点"
        : "validation pass rate within one percentage point",
    );
    expect(evaluation).toContain('class="callout-title"');
    expect(figures(evaluation!)).toEqual(["training-config"]);
    expect(intro).toContain("17.4%");
    expect(request).toContain('data-widget="router-lab-prompt"');
    expect(request! + data + plan).not.toContain("17.4%");
    expect(results?.match(/^### 4\.\d+/gm)).toEqual(["### 4.1", "### 4.2", "### 4.3", "### 4.4"]);
    const [overview, training, checkpoints, validation, test] = results!.split(/^### 4\.\d+ /m);
    expect(overview).toContain("800");
    expect(overview).toContain("Qwen3.5-0.8B");
    expect(overview).toContain(lang === "zh" ? "实验报告" : "experiment report");
    expect(figures(training!)).toEqual(["training-loss"]);
    expect(training).toContain("150");
    expect(checkpoints).toContain("125");
    expect(checkpoints).toContain("0.6975");
    expect(checkpoints).not.toContain("0.688");
    expect(plan! + training + checkpoints).not.toContain("0.192046");
    expect(figures(validation!)).toEqual(["validation-choice"]);
    expect(validation).toContain("0.192046");
    expect(validation).not.toContain("17.4%");
    expect(figures(test!)).toEqual(["test-cost", "source-savings"]);
    expect(test).toContain("0.192046");
    for (const amount of ["14.76", "12.20", "2.56", "17.4%"]) expect(test).toContain(amount);
    expect(test).toContain('class="callout-title"');
    expect(cases?.match(/^### 5\.\d+/gm)).toEqual(["### 5.1", "### 5.2"]);
    const [, comparison, limits] = cases!.split(/^### 5\.\d+ /m);
    expect(figures(comparison!)).toEqual(["answer-pairs"]);
    for (const value of ["213", "9.08", "0.03", "26", "16,384", "49"]) {
      expect(comparison).toContain(value);
    }
    expect(figures(limits!)).toEqual(["routing-limits"]);
    for (const value of ["61", "243", "81.0%", "35", "265", "217", "0.73"]) {
      expect(limits).toContain(value);
    }
    expect(cases).not.toContain("0.192046");
    for (const value of ["0.184456", "173/200", "6.57", "6.43"]) {
      expect(validation).toContain(value);
    }
    expect(appendix?.match(/^### /gm)).toHaveLength(3);
    expect(figures(appendix!)).toEqual(["agent-plugin", "learning-rate-example", "rerun-report"]);
    expect(appendix).toContain("Router-Lab-Manual-");
    expect(appendix).toContain("use-llamafactory-v0.4.0");
    expect(appendix).toContain(lang === "zh" ? "图 11" : "Figure 11");
    expect(appendix).toContain(lang === "zh" ? "图 12" : "Figure 12");
    expect(summary).toContain("AutoResearch");
    const repository =
      "https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab";
    expect(summary).toContain("](" + repository + ")");
    expect(appendix).not.toContain("](" + repository + ")");
    expect(appendix).toContain('data-widget="router-lab-prompt"');
  });

  it("shows all three theoretical allocations against the hy4 baseline", () => {
    const chart = html.match(/<figure[^>]*data-figure="routing-limits"[^>]*>.*?<\/figure>/s)?.[0];
    expect(chart).toContain(lang === "zh" ? "理论最优结果" : "Theoretical limits");
    expect(chart).toContain("14.76");
    expect(chart?.match(/<dl /g)).toHaveLength(3);
    const rows = chart!.split("</dl>");
    for (const [i, [flash, hy4, rate, cost, savings]] of [
      [239, 61, "81.0%", "2.88", "80.5%"],
      [300, 0, "60.7%", "0.04", "99.7%"],
      [265, 35, "72.3%", "0.73", "95.0%"],
    ].entries()) {
      for (const value of [`hy4-flash ${flash}`, `hy4 ${hy4}`, rate, cost, savings]) {
        expect(rows[i]).toContain(value);
      }
    }
  });

  it("marks four thresholds on the validation curve and starts at the lowest qualifying cost", () => {
    const validation = html.match(
      /<figure[^>]*data-figure="validation-choice"[^>]*>.*?<\/figure>/s,
    )?.[0];
    expect(validation).not.toContain("<input");
    expect(validation).not.toContain("<button");
    expect(validation).toContain('role="slider"');
    expect(validation).toContain('tabindex="0"');
    expect(validation).toMatch(/aria-valuetext="[^"]*0\.192046[^"]*170[^"]*6\.43/);
    const marked = Array.from(validation!.matchAll(/data-threshold="([^"]+)"/g), (m) => m[1]);
    expect(marked).toEqual(["0.00", "0.184456", "0.192046", "1.00"]);
    expect(validation?.match(/class="fig-marker"/g)).toHaveLength(sweep.length);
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
    const selection = body.split("### 2.1 ")[1]?.split("### 2.2 ")[0];
    const labeling = body.split("### 2.2 ")[1]?.split("### 2.3 ")[0];
    expect(selection).toContain('data-figure="dataset"');
    expect(selection).not.toContain("candidates.jsonl");
    expect(selection).not.toContain("answers.jsonl");
    for (const value of ["answers.jsonl", "6,000", "905", "60.3%", "1,092", "72.8%"]) {
      expect(labeling).toContain(value);
    }
  });

  it("shows test costs and savings by source", () => {
    const costs = html.match(/<figure[^>]*data-figure="test-cost"[^>]*>.*?<\/figure>/s)?.[0];
    expect(costs).toContain(lang === "zh" ? "模型分流" : "Model routing");
    expect(costs).not.toContain("LoRA");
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

  it("keeps the opening and appendix prompts identical and separately copyable", () => {
    const prompts = Array.from(
      html.matchAll(/<figure[^>]*data-widget="router-lab-prompt"[^>]*>(.*?)<\/figure>/gs),
      (match) => match[1],
    );
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toBe(prompts[0]);
    const prompt = prompts[0]!;
    expect(prompt.split("\n\n")).toHaveLength(3);
    expect(prompt).toContain(
      lang === "zh"
        ? "测试集通过率最多下降 2 个百分点"
        : "test pass rate no more than two percentage points",
    );
    expect(prompt).toContain(lang === "zh" ? "详细的实验报告" : "detailed experiment report");
    for (const detail of ["<button", "Hugging Face", "LoRA", "Qwen3.5-0.8B", "hy4-flash"]) {
      expect(prompt).toContain(detail);
    }
    expect(prompt).not.toMatch(/分流阈值|threshold/i);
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
