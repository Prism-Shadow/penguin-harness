/**
 * A run on a text that began before texts were measured by situations: its judges and its points stay
 * with it to the end, and with them the harder tasks it goes on to.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, onStage, prop, situations, SLOW, stage, TASK, total } from "./play";
import type { Chat, Script } from "./stage";

vi.setConfig(SLOW);
onStage();

const began = () => {
  const chat = stage.session();
  chat.send(TASK);
  chat.start();
  const file = path.join(chat.scratchpad, "EVOLVE.json");
  const run = JSON.parse(fs.readFileSync(file, "utf8"));
  delete run.cases[0].moments;
  fs.writeFileSync(file, JSON.stringify(run));
  return chat;
};
const finish = (chat: Chat, script: Script) => {
  chat.play(script);
  return chat.report();
};

describe("a run that began before there were situations", () => {
  it("ends as it began, in points", () => {
    const report = finish(began(), BETTER);
    expect(total(report)).toEqual([67, 83]);
    expect(situations(report)).toBeUndefined();
  });

  it("has the Agent tried on harder tasks, and the chart begins where it loses points", () => {
    const chat = began();
    const report = finish(chat, { ...BETTER, first: 16, without: [16, 8] });
    expect(report).toContain("The first result I showed you above stands.");
    expect(report).toContain("Your own result was already good (100 of 100 points)");
    expect(report).toContain("on a harder task of the same kind the Agent went from 67 to 83");
    expect(total(report)).toEqual([67, 83]);
    expect(prop(report, "task")).toBe("Another refund 2");
    expect(stage.version()).toBe(5);
  });

  it("has a try at a harder task made once more when it comes to nothing", () => {
    const chat = began();
    let lost = 0;
    const report = finish(chat, {
      ...BETTER,
      first: 16,
      without: [16, 8],
      act: ({ kind, dir }) => {
        const id = path.basename(dir).replace(/^task-/, "");
        const { step } = chat.current().jobs.find((j: { id: string }) => j.id === id);
        return kind === "work" && step === "case-2-without-1" && (lost += 1) === 1;
      },
    });
    expect(lost).toBe(2);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("is kept as it is when the Agent has nothing to lose on any of them", () => {
    const chat = began();
    const report = finish(chat, { first: 16, without: [16, 16, 16] });
    expect(prop(report, "outcome")).toBe("kept");
    expect(report).toContain("so were the Agent's on 3 harder tasks of the same kind");
    expect(stage.version()).toBe(4);
  });

  it("of a harder task is no news of its own, for the user has not asked for it", () => {
    const chat = began();
    finish(chat, { ...BETTER, first: 16, without: [16, 8] });
    expect(chat.said.join()).not.toContain('phase="verify"');
  });

  it("fewer of them than asked for still get the run to its end", () => {
    const chat = began();
    chat.room = 4;
    finish(chat, BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });
});
