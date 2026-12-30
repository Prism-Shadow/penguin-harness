/** How the Harness Map writes a scenario: the buttons in its steps, and its three numbers. */
import { describe, expect, it } from "vitest";
import type { Measure } from "../../docs/map/src/types";
import { changeOf, valueOf, writerOf } from "../src/lib/map/metrics";
import { stepParts } from "../src/lib/map/step-text";

const buttons = (step: string) =>
  stepParts(step)
    .filter(({ is }) => is === "button")
    .map(({ text }) => text);

describe("a step", () => {
  it("shows the words of a button as one, in either language", () => {
    expect(buttons("打开应用中心，点「导入评测集」，再点「开始」。")).toEqual([
      "导入评测集",
      "开始",
    ]);
    expect(buttons('Click "Import benchmark", then \u201cStart\u201d.')).toEqual([
      "Import benchmark",
      "Start",
    ]);
  });

  it("keeps a text to type in its quotation marks, and every other word", () => {
    const step = 'Type "Make an app that keeps my accounts by month" and click "Send".';
    expect(buttons(step)).toEqual(["Send"]);
    expect(
      stepParts(step)
        .map(({ text }) => text)
        .join(""),
    ).toBe(step.replace('"Send"', "Send"));
    expect(buttons("填：顾客留言：“订单没有收到。”点「开始」。")).toEqual(["开始"]);
  });
});

describe("a number", () => {
  const measure = (usd: number): Measure => ({
    version: "1",
    date: "2026-01-01",
    quality: 0.9166,
    usd,
    seconds: 1234.4,
    of: 4,
    runs: [],
  });
  const write = (metric: Parameters<typeof valueOf>[0], one: Measure, all = [one]) =>
    writerOf(metric, all, (n) => `${n} s`)(valueOf(metric, one));

  it("is written with its unit", () => {
    expect(write("quality", measure(0))).toBe("92%");
    expect(write("speed", measure(0))).toBe("1,234 s");
    expect(write("cost", measure(0.171))).toBe("$0.17");
  });

  it("keeps small costs apart, all of them to the same digits", () => {
    const all = [measure(0.031), measure(0.04)];
    expect(all.map((one) => write("cost", one, all))).toEqual(["$0.031", "$0.040"]);
  });

  it("tells whether the newest version is better, by what the number stands for", () => {
    const change = (metric: Parameters<typeof valueOf>[0], ...all: Measure[]) =>
      changeOf(
        metric,
        all,
        writerOf(metric, all, (n) => `${n} s`),
      );
    const [dear, cheap] = [measure(0.21), measure(0.15)];
    expect(change("cost", dear, cheap)).toEqual({ is: "better", by: "\u2212$0.06" });
    expect(change("cost", cheap, dear)).toEqual({ is: "worse", by: "+$0.06" });
    const [low, high] = [
      { ...dear, quality: 0.5 },
      { ...dear, quality: 0.75 },
    ];
    expect(change("quality", low, high)).toEqual({ is: "better", by: "+25%" });
    expect(change("speed", dear, { ...dear, seconds: 1234.1 })?.is).toBe("same");
    expect(change("speed", dear)).toBeNull();
  });
});
