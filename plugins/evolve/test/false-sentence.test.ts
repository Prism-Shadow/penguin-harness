/** What becomes of a sentence that the judges of a better answer hold for false. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, details, onStage, prop, SLOW, stage, TASK } from "./play";
import type { Chat, Script } from "./stage";

vi.setConfig(SLOW);
onStage({ scored: true });

/** Such a sentence costs points, and the answer is far better all the same. */
const FAR: Script = { ...BETTER, first: 4, rounds: [16], with: 16 };
const FALSE: Script = { ...FAR, adds: "False: the shop pays the parcel." };
const DISPUTED: Script = { ...FAR, adds: "Disputed: the shop pays the parcel." };
const PARCEL = /the shop pays the parcel/;
const TITLES = ["Check a disputed statement", "Correct a wrong statement", "Check the correction"];

/** How often each of the three extra parts was done. */
const extra = (chat: Chat) =>
  ["look", "mend", "recheck"].map(
    (part) =>
      chat.current().jobs.filter((j: any) => j.step === `${part}-1` && j.state === "done").length,
  );

describe("a sentence both judges of a better answer hold for false", () => {
  it("is corrected and looked at again before the gain counts, and never reaches the user", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, FALSE);
    expect(extra(chat)).toEqual([0, 1, 1]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.said.join("\n")).toContain("quality 16 improved");
    expect(chat.said.join("\n")).not.toMatch(PARCEL);
    expect(details(report)).toContain("one statement was found to be wrong. It was corrected");
    expect(stage.records().at(-1)!.confirmations).toMatchObject([
      { step: "round-1", passed: true, wrong: 1, corrected: true },
    ]);
  });

  it("is in nothing the lesson is written from", () => {
    const read: string[] = [];
    const chat = stage.session();
    chat.evolve(TASK, {
      ...FALSE,
      act: ({ kind, dir }) => {
        if (kind === "lesson")
          read.push(fs.readFileSync(path.join(dir, "after/answer.md"), "utf8"));
      },
    });
    expect(read.at(-1)).toContain("improved");
    expect(read.at(-1)).not.toMatch(PARCEL);
  });

  it("keeps the gain from counting when it is still wrong after the correction", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...FALSE, mendsBadly: true, rounds: [16, null] });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(prop(report, "best")).toBe("First try");
    expect(prop(report, "rejected")[0].reason).toMatch(/found to be wrong/);
    expect(chat.said.join("\n")).not.toMatch(/the shop pays|the parcel is free/);
    expect(chat.said.join("\n")).not.toContain("quality 16");
    expect(stage.version()).toBe(4);
  });

  it("does not reach a user who stops the run while it is being corrected", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.current().cases[0].mending, FALSE);
    chat.stopByHand([...chat.working.keys()].slice(-1));
    expect(chat.current().status).toBe("stopped");
    expect(chat.said.at(-1)).toMatch(/the first result above stands/);
    expect(chat.said.join("\n")).not.toMatch(PARCEL);
  });

  it("is corrected also in a gain that was too small to stop at", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...FALSE, rounds: [9, 4] });
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.said.join("\n")).toContain("quality 9 improved");
    expect(chat.said.join("\n")).not.toMatch(PARCEL);
  });

  it("goes back to whoever corrects it when more than that place was changed", () => {
    const told: string[] = [];
    stage.session().evolve(TASK, {
      ...FALSE,
      concludes: () => "60. The fee is 5",
      act: ({ kind, dir }) => {
        if (kind !== "mend" || told.length > 0) return;
        const file = path.join(dir, "answer.md");
        const [first] = fs.readFileSync(file, "utf8").split("False:");
        for (const text of [fs.readFileSync(file, "utf8"), first!.replace("The fee is 5.", "")]) {
          fs.writeFileSync(file, text);
          fs.writeFileSync(path.join(dir, "log.json"), '{"also":[],"added":[]}');
          told.push(stage.check(dir).text);
        }
        fs.copyFileSync(path.join(dir, "before/answer.md"), file);
      },
    });
    expect(told[0]).toMatch(/"False: the shop pays the parcel\." still stands there/);
    expect(told[1]).toMatch(/they were changed: "The fee is 5\."/);
  });

  it("of the first result is named to a user who keeps that one", () => {
    const chat = stage.session();
    const first = "The fee is none.\nFalse: the shop pays the parcel";
    const report = chat.evolve(TASK, {
      ...BETTER,
      confirms: [-12],
      concludes: (kind) => (kind === "work" ? first : "60"),
      rounds: [12, null],
    });
    expect(prop(report, "best")).toBe("First try");
    expect(report).toMatch(/^The first result .* stands\. Both judges found this statement/m);
    expect(report).toContain('to be wrong: "False: the shop pays the parcel."');
  });
});

describe("a first result the user keeps", () => {
  /** The judges who look into a gain turn it down, however often they are asked. */
  const keeps = (line: string, more: Script = {}): Script => ({
    ...BETTER,
    rounds: [12, 16],
    confirms: [-12],
    concludes: (_, nth) => (nth === 0 ? `60.\n${line}` : "60"),
    ...more,
  });

  it("is said to hold a doubted sentence where one of two judges marked it, not a wrong one", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, keeps("Disputed: the shop pays the parcel"));
    expect(prop(report, "best")).toBe("First try");
    expect(report).toMatch(
      /^One of two reviewers doubted this statement in the first result: "Disputed: the shop pays the parcel\."\.$/m,
    );
    expect(report).not.toContain("Both judges found");
    expect(extra(chat)).toEqual([0, 0, 0]);
  });

  it("has wrong and doubted sentences told apart, in Chinese as well", () => {
    const report = stage
      .session()
      .evolve("顾客退回三件商品，应退多少？", keeps("Disputed: 店家付运费。\nFalse: 店家付税"));
    expect(prop(report, "best")).toBe("初版");
    expect(report).toMatch(/两名评委都认为初版里这句话是错的：“False: 店家付税\.”。$/m);
    expect(report).toMatch(/^两名评委中有一名对初版里的这句话存疑：“Disputed: 店家付运费。”。$/m);
  });

  it("is still said to be wrong in what an earlier pair of judges found and a later one missed", () => {
    let judges = 0;
    const chat = stage.session();
    const report = chat.evolve(
      TASK,
      keeps("False: the shop pays the parcel", {
        act: ({ kind, dir }) => {
          if (kind !== "judge" || ++judges <= 2) return;
          for (const letter of fs.readdirSync(dir).filter((name) => /^[A-H]$/.test(name))) {
            const file = path.join(dir, letter, "answer.md");
            fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("False:", "Now:"));
          }
        },
      }),
    );
    expect(chat.current().cases[0].confirmations.length).toBeGreaterThan(1);
    expect(report.match(/Both judges found/g)).toHaveLength(1);
    expect(report).toContain('to be wrong: "False: the shop pays the parcel."');
  });
});

describe("a sentence only one of the two judges holds for false", () => {
  it("stays when a third reader finds it right", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, DISPUTED);
    expect(extra(chat)).toEqual([1, 0, 0]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.said.join("\n")).toMatch(PARCEL);
    expect(details(report)).toContain("a third reader checked it and found it right");
  });

  it("is corrected when the third finds it wrong, too", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...DISPUTED, stands: false });
    expect(extra(chat)).toEqual([1, 1, 1]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.said.join("\n")).not.toMatch(PARCEL);
  });

  it("is not in an answer shown as better before the third has decided", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => chat.current().jobs.some((j: any) => j.step === "look-1"), DISPUTED);
    expect(chat.said.join("\n")).not.toMatch(PARCEL);
    expect(chat.said.join("\n")).not.toContain("confirmed");
  });

  it("is wrong when the third found nothing that bears it out", () => {
    const chat = stage.session();
    chat.evolve(TASK, {
      ...DISPUTED,
      act: ({ kind, dir }) => {
        if (kind !== "look" || fs.existsSync(path.join(dir, "before"))) return;
        const row = { stands: true, why: "It sounds right.", source: "none", ref: "" };
        fs.writeFileSync(path.join(dir, "look.json"), JSON.stringify({ 1: row }));
        stage.check(dir);
        return true;
      },
    });
    expect(extra(chat)).toEqual([1, 1, 1]);
    expect(chat.said.join("\n")).not.toMatch(PARCEL);
  });
});

it("an answer nobody finds fault with is confirmed without any of that", () => {
  const chat = stage.session();
  const report = chat.evolve(TASK, { ...BETTER, adds: "Claim: the parcel is late." });
  expect(prop(report, "outcome")).toBe("improved");
  expect(chat.started.filter((title) => TITLES.includes(title))).toEqual([]);
});
