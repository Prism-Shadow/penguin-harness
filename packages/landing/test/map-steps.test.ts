/** How the Harness Map writes a scenario's steps: the words of a button. */
import { describe, expect, it } from "vitest";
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

  it("shows a command between backticks as code, whatever stands in it", () => {
    const step = 'Run `npm test -- --name "a, b"` and press "Stop".';
    expect(stepParts(step).filter(({ is }) => is)).toEqual([
      { text: 'npm test -- --name "a, b"', is: "code" },
      { text: "Stop", is: "button" },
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
