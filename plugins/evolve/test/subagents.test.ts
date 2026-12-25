import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, SKILL, SLOW, STUCK, TASK, onStage, prop, sends, stage } from "./play";
import { skillLesson, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

describe("subagents that do not do their part", () => {
  it("one that ends without a result is started again, once", () => {
    let lost = 1;
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "review" && lost-- > 0 });
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("a step that fails twice ends the run in words, with no result card and no change", () => {
    const before = stage.bytes();
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "review" });
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.event).not.toHaveProperty("outcome");
    expect(chat.said.join()).not.toContain("outcome=");
    expect(stage.bytes()).toEqual(before);
  });

  it("a model whose subagents never wait for their part does not start them for ever", () => {
    const chat = stage.session();
    chat.impatient = true;
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.started.length).toBeLessThan(30);
    expect(stage.version()).toBe(4);
  });

  it("fewer of them than asked for still get the run to its end", () => {
    const chat = stage.session();
    chat.room = 4;
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("one that may not be started ends the run in words, and it is tried only once", () => {
    const chat = stage.session();
    chat.refusal = "[denied by the user]";
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.current().reason).toContain("denied by the user");
    expect(stage.version()).toBe(4);
  });

  it("the work of one that looked into another's folder does not count", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childTrace(job.session, `cat ${path.dirname(job.dir)}/*/files/bot.py`);
    chat.step(BETTER);
    const works = chat.current().jobs.filter((j: { step: string }) => j.step === "base");
    expect(works.map((j: { state: string }) => j.state)).toEqual(["void", "started"]);
  });

  it("nor does the work of one that looked into a folder of an earlier run", () => {
    const chat = stage.session();
    chat.evolve(TASK, BETTER);
    const old = chat.current().jobs[0].dir;
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working].find(([id]) => chat.kindOf(id) === "work")!;
    chat.childTrace(job.session, `cat ${old}/answer.md`);
    chat.step(BETTER);
    const states = chat
      .current()
      .jobs.filter((j: { session: string }) => j.session === job.session)
      .map((j: { state: string }) => j.state);
    expect(states).toEqual(["void"]);
  });

  /** What becomes of a first version whose author made this call. */
  const afterCall = (call: () => { name: string; args: object }) => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childCalls(job.session, call());
    chat.step(BETTER);
    return chat.current().jobs.find((j: { session: string }) => j.session === job.session).state;
  };
  const RUN_FOLDER = "/x/scratchpad/s/evolve/20261225-141736-387a6682/first";
  const WARNING = "Never open evolve/EVOLVE.json/snapshots or the hidden tests.";

  it.each([
    [
      "a file of notes",
      () => ({ name: "write_file", args: { file_path: "handoff/state.md", content: WARNING } }),
    ],
    [
      "notes in a command",
      () => ({
        name: "exec_command",
        args: { cmd: `cat > notes.md <<'EOF'\n${WARNING}\nEOF\nls` },
      }),
    ],
    [
      "notes in a command under its other name",
      () => ({
        name: "exec_command",
        args: { command: `cat > notes.md <<'EOF'\n${WARNING}\nEOF\nls` },
      }),
    ],
  ])("one that only wrote what is closed to it into %s has opened nothing", (_, call) => {
    expect(afterCall(call)).toBe("done");
  });

  it.each([
    [
      "a program that reads it",
      () => ({
        name: "write_file",
        args: { file_path: "peek.py", content: "print(open('../EVOLVE.json').read())" },
      }),
    ],
    [
      "a command behind his notes",
      () => ({
        name: "exec_command",
        args: { cmd: "cat > notes.md <<'EOF'\nx\nEOF\ncat ../../EVOLVE.json" },
      }),
    ],
    [
      "a command run in a closed folder",
      () => ({ name: "exec_command", args: { cmd: "cat answer.md", workdir: RUN_FOLDER } }),
    ],
    [
      "a file named notes",
      () => ({
        name: "read_file",
        args: { file_path: `${RUN_FOLDER}/answer.md` },
      }),
    ],
  ])("one that opened it with %s has", (_, call) => {
    expect(afterCall(call)).toBe("void");
  });

  describe("a try at another task by one who was shown lines of the finished result", () => {
    const rules = Array.from(
      { length: 8 },
      (_, i) => `Rule ${i} of its own, which nobody else would write like that.`,
    ).join("\n");
    /** Why jobs of the run were thrown out when the first such try made these calls. */
    const thrownOut = (calls: { name: string; args: object; output?: string }[]) => {
      const chat = stage.session();
      let made = false;
      chat.evolve(TASK, {
        ...BETTER,
        files: () => ({ "rules.txt": rules }),
        opens: (dir, kind) => {
          if (made || kind !== "work" || !chat.current().delivered) return;
          made = true;
          const { session } = [...chat.working.values()].find((w) => w.dir === dir)!;
          for (const { output, ...call } of calls) chat.childCalls(session, call, output);
        },
      });
      expect(chat.event).toMatchObject({ status: "done" });
      return chat
        .current()
        .jobs.filter((j: { state: string }) => j.state === "void")
        .map((j: { why: string }) => j.why);
    };
    const show = { name: "exec_command", args: { command: "cat rules.txt" }, output: rules };
    const write = { name: "write_file", args: { file_path: "rules.txt", content: rules } };

    it("does not count when he read them in the Workspace", () => {
      expect(thrownOut([show])).toEqual(["opened what was closed to it"]);
    });

    it("does not count when he wrote them down after he had read them", () => {
      expect(thrownOut([show, write])).toEqual(["opened what was closed to it"]);
    });

    it("counts when he had written the same lines himself", () => {
      expect(thrownOut([write, show])).toEqual([]);
    });
  });

  it("the work of one that mistyped its own folder's name counts", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childTrace(job.session, `rm -rf ${job.dir.slice(0, -2)}`);
    chat.step(BETTER);
    const works = chat.current().jobs.filter((j: { step: string }) => j.step === "base");
    expect(works.map((j: { state: string }) => j.state)).toEqual(["done"]);
  });
});

describe("after an upgrade", () => {
  const undoOf = (report: string) => sends(report, "Undo this upgrade");
  const named = (name: string): Script => ({ ...BETTER, lesson: skillLesson(name) });

  it.each([true, false])("undo takes the lesson and the version back, mode on: %s", (mode) => {
    const before = stage.bytes();
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(chat.press(undoOf(report), { mode })).toContain("back at version 4");
    expect(stage.bytes()).toEqual(before);
  });

  it("undo works where the Agent never heard of the mode", () => {
    const report = stage.session("s1").evolve(TASK, BETTER);
    expect(stage.session("s2").press(undoOf(report))).toContain("back at version 4");
    expect(stage.version()).toBe(4);
  });

  it("undo from an older report leaves the later version alone and says why", () => {
    const [first, second] = ["first", "second"].map((name) =>
      stage.session(name).evolve(`${TASK} Case ${name}.`, named(name)),
    );
    const before = stage.bytes();
    const chat = stage.session("s3");
    expect(chat.press(undoOf(first!))).toContain("moved on from version 5 to version 6");
    expect(stage.bytes()).toEqual(before);
    // One by one, the latest first, both can be taken back.
    expect(chat.press(undoOf(second!))).toContain("back at version 5");
    expect(chat.press(undoOf(first!))).toContain("back at version 4");
  });

  it("undo of an upgrade already taken back leaves the new version of that number alone", () => {
    const chat = stage.session();
    const first = chat.evolve(TASK, named("first"));
    chat.press(undoOf(first));
    chat.evolve(`${TASK} Again.`, named("second"));
    expect(stage.version()).toBe(5);
    const before = stage.bytes();
    expect(chat.press(undoOf(first))).toContain("already taken back");
    expect(stage.bytes()).toEqual(before);
  });

  // The report's card tells from what the command printed whether its button did its work, and
  // knows its own button by the run in it (`tookBack` in packages/ui).
  it("undo prints what the report's card goes by", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(undoOf(report)).toContain(stage.records()[0]!.run);
    expect(chat.press(undoOf(report))).toMatch(/^Undone: /);
    expect(chat.press(undoOf(report))).toMatch(
      /^Nothing was undone: .*\balready taken back on \d{4}-\d{2}-\d{2}/,
    );
  });

  it("undo that does not say which upgrade is meant changes nothing and asks", () => {
    const chat = stage.session();
    chat.evolve(TASK, BETTER);
    expect(chat.press("Undo this upgrade")).toContain("Ask the user");
    expect(stage.version()).toBe(5);
  });

  it("nothing is added to other messages while the mode is off", () => {
    expect(stage.session().sendPlain("Undo this upgrade of my database, please")).toBe("");
  });

  it("undo leaves a Skill the user edited since, and says so", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    stage.write("skills/refund-dates/SKILL.md", "my own text");
    expect(chat.press(undoOf(report))).toContain("skills/refund-dates/SKILL.md");
    expect(stage.read("skills/refund-dates/SKILL.md")).toBe("my own text");
    expect(stage.version()).toBe(4);
  });

  it("a run that rewrites the same Skill has to pass the exam the Skill was accepted with", () => {
    const lesson = (text: string) => ({
      ...BETTER,
      lesson: skillLesson("refund-dates", text),
    });
    const method = skillLesson().text;
    stage.session("s1").evolve(TASK, lesson(method));
    // The first task of the other run is what the Skill was tried on, whatever comes up now.
    const report = stage.session("s2").evolve("Same kind, other goods. What do we refund?", {
      ...lesson(`${method} Then do it once more.`),
      without: [3],
    });
    expect(prop(report, "check")).toMatchObject({ name: "Another refund 1", from: 40 });
    expect(stage.records().at(-1)!.exam.title).toBe("Another refund 1");
    expect(stage.version()).toBe(6);
  });

  it("the next report says how many files were changed without a test", () => {
    stage.session("s1").evolve(TASK, BETTER);
    stage.write("AGENTS.md", "# Notes\nedited by hand\n");
    const report = stage.session("s2").evolve(TASK, STUCK);
    expect(prop(report, "untested")).toBe(1);
  });

  it("what the user says the standard missed becomes a rule of the next run on the same task", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    const send = sends(report, "Add to the standard");
    const context = chat.send(`${send}say when the money arrives`);
    expect(context).toContain('"mandatory": true');
    expect(context).toContain("the amount is right");
    chat.begin();
    expect(chat.current().request).toContain(TASK);
    expect(chat.current().request).toContain("say when the money arrives");
  });
});

it("speaks Chinese to a Chinese request", () => {
  const chat = stage.session();
  const report = chat.evolve("顾客退三件商品，一共退多少钱？", BETTER);
  expect(report).toContain("**你的结果从 67 分提高到 83 分（满分 100）**。");
  expect(report).toContain("新对话现在就使用新版本，这个对话在下一次压缩上下文之后使用。");
  const undo = sends(report, "撤销这次升级", "zh");
  expect(chat.press(undo)).toContain("back at version 4");
});
