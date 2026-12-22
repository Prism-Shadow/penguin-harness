import { describe, expect, it } from "vitest";
import {
  check,
  createFallbackStream,
  evolutionView,
  formatDelta,
  formatValue,
  toFallbackMarkdown,
  type FloeEvolutionProps,
} from "../src/index.js";

describe("a reply where nothing draws components", () => {
  it("is untouched when it has no blocks", () => {
    const text = "Plain.\n\n```jsx\n<Card />\n```\n  \n";
    expect(toFallbackMarkdown(text)).toBe(text);
  });

  it("says everything a card holds, with figures as lines of a list", () => {
    const text = `Your trip:
<State nights={3} />
<Card title="Budget" subtitle="Two people">
  <Slider label="Nights" bind="nights" min={1} max={10} />
  <Stat label="Total" value={nights * 180} from={600} format="usd" source="hotel site" asOf="Dec 22" />
  <Progress label="Booked" value={3} max={4} />
  Good for {nights} nights.
</Card>`;
    expect(toFallbackMarkdown(text)).toBe(`Your trip:

**Budget** — Two people

- Nights: 3 (1–10)
- Total: **$600 → $540** (-$60) — hotel site, as of Dec 22
- Booked: 75% (3 / 4)

Good for 3 nights.`);
  });

  it("writes a chart as its table and steps as a numbered list, in the reply's language", () => {
    const text = `下面是本周的数据。
<Chart title="构建时间" x={["周一", "周二"]} series={[{name: "主干", values: [118, null], unit: "秒"}]} source="CI" />
<Steps>
<Step title="停止服务" state="done" />
<Step title="复制目录" state="active">先核对大小。</Step>
</Steps>
<Callout tone="warning">不要删除旧目录。</Callout>`;
    expect(toFallbackMarkdown(text)).toBe(`下面是本周的数据。

**构建时间**

|  | 主干（秒） |
| --- | ---: |
| 周一 | 118 |
| 周二 | – |

来源：CI

1. **停止服务**（已完成）
2. **复制目录**（进行中）
   先核对大小。

> **警告**
> 
> 不要删除旧目录。`);
  });

  it("asks in words what a control would ask", () => {
    const text = `<Choice label="Which store?" options={[{label: "SQLite", note: "one file"}, "Postgres"]} />
<Form title="Schedule">
<Select label="Region" options={["Tokyo", "Virginia"]} required />
</Form>`;
    expect(toFallbackMarkdown(text)).toBe(`**Which store?**

1. SQLite — one file
2. Postgres

Reply with a number or your own answer.

**Schedule**

- Region: (Tokyo / Virginia, required)

Reply with one line for each.`);
  });

  it("prints prose as it arrives and a block once it is complete", () => {
    const stream = createFallbackStream();
    expect(stream.push('Look:\n<Card title="A">\n')).toBe("Look:");
    expect(stream.push("text")).toBe("");
    expect(stream.push("\n</Card>\nDone")).toBe("\n\n**A**\n\ntext\n\nDone");
    expect(stream.end()).toBe("");
  });
});

describe("a run of Self-Evolution Mode", () => {
  const IMPROVED = `<Evolution phase="done" outcome="improved" agent={{from: 4, to: 5}} versions={["V1", "V2"]}
  scores={[{name: "Amount owed", values: [0, 40], max: 40}, {name: "Total", values: [60, 100], max: 100, total: true}]}
  causes={["Used the wrong floor"]}
  check={{name: "Beijing engineer", from: 60, to: 80, max: 100}}
  lesson={{kind: "skill", name: "settlement", summary: "Check local floors."}} />`;

  it("reads as one sentence, the points and what was learned", () => {
    expect(toFallbackMarkdown(IMPROVED, { lang: "en" }))
      .toBe(`**The Agent improved, V4 to V5, total score 60 to 100.**

| Criterion | V1 | V2 (adopted) | Change |
| --- | ---: | ---: | ---: |
| Total (100) | 60 | 100 | +40 |
| Amount owed (40) | 0 | 40 | +40 |

Second task of the same kind, Beijing engineer: 60 / 100 → 80 / 100 (+20)

Points were lost because:
- Used the wrong floor

Lesson saved to Skill \`settlement\`: Check local floors.`);
  });

  it("says that a run which did not score higher was rolled back", () => {
    const text = `<Evolution phase="done" outcome="rolled_back" agent={{from: 4, to: 4}} versions={["V1", "V2"]} scores={[{name: "Total", values: [60, 60], max: 100, total: true}]} />`;
    const printed = toFallbackMarkdown(text, { lang: "zh" });
    expect(printed).toContain("Agent 已回滚：没有新版本得分更高，仍为 V4，总分 60 → 60。");
    expect(printed).toContain("V2（未采用）");
  });

  it("says that the second task, not the first, was the reason for a rollback", () => {
    const text = `<Evolution phase="done" outcome="rolled_back" versions={["V1", "V2"]} scores={[{name: "Total", values: [60, 90], max: 100, total: true}]} check={{name: "Second case", from: 80, to: 60, max: 100}} />`;
    const printed = toFallbackMarkdown(text, { lang: "en" });
    expect(printed).toContain("the new version did worse on a second task");
    expect(printed).toContain(
      "Second task of the same kind, Second case: 80 / 100 → 60 / 100 (-20)",
    );
  });

  it("is followed by the message its button offers", () => {
    const text = `${IMPROVED}\n<Button send="The standard missed: ">Correct the standard</Button>`;
    expect(check(text)).toMatchObject({ ok: true, blocks: 2, problems: [] });
    expect(toFallbackMarkdown(text, { lang: "en" })).toMatch(
      /Check local floors\.\n\n- Correct the standard: “The standard missed: …”$/,
    );
  });

  it("says only what is known while it runs", () => {
    expect(
      toFallbackMarkdown('<Evolution phase="baseline" agent={{from: 4}} />', { lang: "en" }),
    ).toBe("**Self-Evolution Mode: the Agent is doing the task a first time.**");
  });

  const props = (over: Partial<FloeEvolutionProps>): FloeEvolutionProps => ({
    phase: "done",
    versions: ["V1", "V2", "V3"],
    scores: [
      { name: "Law", values: [20, 10, 40], max: 40, total: false },
      { name: "Total", values: [60, 50, 90], max: 100, total: true },
    ],
    causes: [],
    ...over,
  });

  it("marks the attempt it rejected before the one it accepted", () => {
    const view = evolutionView(props({ outcome: "improved" }));
    expect(view.points.map((each) => each.role)).toEqual(["baseline", "rejected", "adopted"]);
    expect(view.rows[0]).toMatchObject({ name: "Total", change: 30 });
    expect(view.rows[1]!.percents).toEqual([50, 25, 100]);
  });

  it("leaves the attempt being checked undecided", () => {
    const running = props({
      phase: "verify",
      scores: [{ name: "Total", values: [60, 50], max: 100, total: true }],
    });
    expect(evolutionView(running).points.map((each) => each.role)).toEqual([
      "baseline",
      "rejected",
      "pending",
    ]);
    expect(evolutionView(running).rows[0]!.values).toEqual([60, 50, null]);
  });
});

describe("figures", () => {
  it.each<[string | number, string | undefined, string]>([
    [1234.5, "usd", "$1,234.50"],
    [540, "usd", "$540"],
    [-60, "cny", "-¥60"],
    [1200, "chf", "CHF 1,200"],
    [42, "percent", "42%"],
    [1234567.891, "number", "1,234,567.89"],
    [2026, undefined, "2026"],
    [12000, undefined, "12,000"],
    [0.1 + 0.2, undefined, "0.3"],
    [0.0123, undefined, "0.012"],
    [-0.001, "integer", "0"],
    ["3 nights", "usd", "3 nights"],
  ])("%s as %s is %s", (value, format, text) => {
    expect(formatValue(value, format)).toBe(text);
  });

  it("signs a difference, and counts one between percentages in points", () => {
    expect(formatDelta(-60, "usd")).toBe("-$60");
    expect(formatDelta(5, "percent")).toBe("+5 pp");
    expect(formatDelta(0)).toBe("0");
  });
});
