/**
 * What a stop hook can ask for beyond the next Task: to be asked again after a while in which
 * nothing happened, and a Workspace of their own for the subagents its Task starts. A real Session
 * over a real Environment, with a scripted model and a clock the test turns.
 */
import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assistantText, toolCall, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import { Session, hasHookWake } from "../src/index.js";
import type { StopHookInput, StopHookResult } from "../src/index.js";
import type { LLMInterface, SubagentRunner } from "../src/interfaces/index.js";

const typeOf = (r: AmspRecord) => (r.payload as { type?: string }).type;
const textOf = (r: AmspRecord) => (r.payload as { text?: string }).text ?? "";
const reasons = (records: AmspRecord[]) =>
  records
    .filter((r) => typeOf(r) === "hook")
    .map((r) => (r.payload as { reason?: string }).reason ?? "");

let dir: string;
let sessions: Session[];
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "penguin-wake-"));
  fs.mkdirSync(path.join(dir, "scratchpad"));
  sessions = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(async () => {
  for (const session of sessions) await session.dispose();
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

type Answer = (input: StopHookInput) => StopHookResult | void;
interface Stage {
  session: Session;
  /** What the hook was told each time it was asked. */
  consults: StopHookInput[];
  /** How many requests the model got. */
  requests: () => number;
  /** The Workspaces subagents were started in; `undefined` for the Session's own. */
  started: (string | undefined)[];
  /** What streamed when the Session asked a hook again, as a host drives it. */
  woken: AmspRecord[][];
  say: (text: string) => Promise<AmspRecord[]>;
  /** Lets time pass, and what comes due with it. */
  wait: (seconds: number) => Promise<void>;
}

const drain = async (run: AsyncGenerator<AmspRecord, unknown>) => {
  const records: AmspRecord[] = [];
  for await (const record of run) records.push(record);
  return records;
};

/** A Session with one stop hook. The model starts a subagent when it is told to "start". */
function stage(answer: Answer): Stage {
  const consults: StopHookInput[] = [];
  const started: (string | undefined)[] = [];
  let requests = 0;
  const llm: LLMInterface = {
    async *streamGenerate({ newMessages }) {
      requests += 1;
      yield textOf(newMessages.at(-1)!).includes("start")
        ? toolCall({
            name: "run_subagent",
            arguments: JSON.stringify({ description: "d", prompt: "p", run_in_background: true }),
            toolCallId: `c${requests}`,
          })
        : assistantText("said");
      return { status: "completed" };
    },
  };
  const runner: SubagentRunner = {
    async spawn({ workspaceDir }) {
      started.push(workspaceDir);
      throw new Error("no subagent in this test");
    },
  };
  const environment = new Environment({
    workspaceDir: dir,
    toolConfig: {
      customTools: [
        { name: "run_subagent", description: "d", permission: "rw", maxOutputLength: 1000 },
      ],
      mcpServers: [],
    },
    services: { subagentRunner: runner },
  });
  const session = new Session({
    meta: {
      session_id: "s1",
      provider: "custom",
      model_id: "m1",
      model_context_window: 100000,
      system_prompt: "sp",
      agent_state: dir,
      workspace: dir,
      source: "user",
    },
    bootstrap: async () => ({ llm }),
    environment,
    imagesDir: path.join(dir, "scratchpad"),
    modelHasVision: false,
    hooks: {
      stop: [
        {
          name: "flow",
          run: async (input) => {
            consults.push(input);
            return answer(input);
          },
        },
      ],
    },
  });
  sessions.push(session);
  const opts = { approve: async () => "allow" as const };
  const woken: AmspRecord[][] = [];
  let busy: Promise<unknown> = Promise.resolve();
  session.onBackgroundNotice(() => {
    if (!session.hookWakeDue()) return;
    busy = drain(session.runHookWake(opts)).then((records) => void woken.push(records));
  });
  return {
    session,
    consults,
    requests: () => requests,
    started,
    woken,
    say: (text) => drain(session.run([userText(text)], opts)),
    wait: async (seconds) => {
      await vi.advanceTimersByTimeAsync(seconds * 1000);
      await busy;
    },
  };
}
const wakes = (s: Stage) => s.consults.filter((input) => input.wake).length;

describe("a stop hook that wants to be asked again", () => {
  it("is asked once the time is over, and its `continue` opens a Task", async () => {
    const s = stage(({ wake }) =>
      wake ? { decision: "continue", input: "go on", reason: "late" } : { wakeAfterS: 60 },
    );
    await s.say("hello");
    await s.wait(59);
    expect(wakes(s)).toBe(0);
    await s.wait(1);
    expect(s.woken[0]!.map(typeOf)).toEqual(
      expect.arrayContaining(["task_begin", "hook", "text", "task_end"]),
    );
    expect(s.woken[0]!.map(textOf)).toContain("go on");
    expect(s.requests()).toBe(2);
  });

  it("with nothing to do leaves no record and asks no model, and may ask for another time", async () => {
    const s = stage(() => ({ decision: "stop", wakeAfterS: 60 }));
    await s.say("hello");
    await s.wait(60);
    await s.wait(60);
    expect(wakes(s)).toBe(2);
    expect(s.woken).toEqual([[], []]);
    expect(s.requests()).toBe(1);
  });

  it("is not asked for the old time when a message came in between: that asks it anyway", async () => {
    const s = stage(() => ({ wakeAfterS: 60 }));
    await s.say("hello");
    await s.wait(50);
    await s.say("and this?");
    await s.wait(50);
    expect(wakes(s)).toBe(0);
    await s.wait(10);
    expect(wakes(s)).toBe(1);
  });

  it("is asked no sooner than after ten seconds, however short a time it names", async () => {
    const s = stage(() => ({ wakeAfterS: 0 }));
    await s.say("hello");
    await s.wait(9);
    expect(wakes(s)).toBe(0);
    await s.wait(1);
    expect(wakes(s)).toBe(1);
  });

  it.each<[string, StopHookResult]>([
    ["never has anything to do", { wakeAfterS: 10 }],
    ["always has something to do", { decision: "continue", input: "go on", wakeAfterS: 10 }],
  ])(
    "is asked twenty times in a row and then no more when it %s, until a message comes",
    async (_, answer) => {
      // Behind a Task it only asks for the next time, or that one Task would never end.
      const s = stage(({ wake }) => (wake ? answer : { wakeAfterS: 10 }));
      await s.say("hello");
      for (let i = 0; i < 30; i += 1) await s.wait(10);
      expect(wakes(s)).toBe(20);
      expect(s.session.hasOutstandingBackgroundWork()).toBe(false);
      await s.say("still there?");
      await s.wait(10);
      expect(wakes(s)).toBe(21);
    },
  );

  it("is asked by the next runtime of the Session when the server went down in between", async () => {
    await stage(() => ({ wakeAfterS: 60 })).say("hello");
    await sessions[0]!.dispose();
    expect(hasHookWake(path.join(dir, "scratchpad"))).toBe(true);
    vi.setSystemTime(Date.now() + 3600_000);
    const next = stage(() => ({ decision: "stop" }));
    await next.wait(0);
    expect(wakes(next)).toBe(1);
    expect(hasHookWake(path.join(dir, "scratchpad"))).toBe(false);
  });

  it("keeps a caller of a single final answer until it wants nothing more", async () => {
    let asked = 0;
    const s = stage(({ wake }) => {
      if (!wake) return asked === 0 ? { wakeAfterS: 60 } : undefined;
      asked += 1;
      return { decision: "continue", input: "the rest" };
    });
    s.session.onBackgroundNotice(() => {});
    const run = drain(
      s.session.runUntilQuiescent([userText("hello")], { approve: async () => "allow" }),
    );
    await s.wait(60);
    expect((await run).filter((r) => typeOf(r) === "task_begin")).toHaveLength(2);
    expect(s.requests()).toBe(2);
  });
});

describe("the Workspace a stop hook gives the subagents of its Task", () => {
  const scratchpad = () => path.join(dir, "scratchpad");
  /** One Task the hook opens, in which a subagent is started. */
  const startIn = async (folder: string) => {
    let asked = 0;
    const s = stage(() =>
      (asked += 1) === 1
        ? { decision: "continue", input: "start", subagentWorkspace: folder }
        : undefined,
    );
    return { s, records: await s.say("hello") };
  };

  it("is a folder of the Session's scratchpad, for that Task alone", async () => {
    const folder = path.join(scratchpad(), "copy");
    fs.mkdirSync(folder);
    const { s } = await startIn(folder);
    await s.say("start");
    expect(s.started).toEqual([fs.realpathSync.native(folder), undefined]);
  });

  it.each<[string, () => string]>([
    ["a folder outside", () => dir],
    ["a way out by `..`", () => `${scratchpad()}/copy/../..`],
    ["the scratchpad itself", () => scratchpad()],
    [
      "a link that leads out",
      () => {
        fs.symlinkSync(dir, path.join(scratchpad(), "link"), "junction");
        return path.join(scratchpad(), "link");
      },
    ],
    [
      "a folder that only begins with the same name",
      () => {
        fs.mkdirSync(path.join(dir, "scratchpad-2"));
        return path.join(dir, "scratchpad-2");
      },
    ],
    ["a relative path", () => "copy"],
    ["a folder that is not there", () => path.join(scratchpad(), "gone")],
    [
      "a file",
      () => {
        fs.writeFileSync(path.join(scratchpad(), "file"), "");
        return path.join(scratchpad(), "file");
      },
    ],
  ])("is refused when it is %s: no Task is opened and the reason is recorded", async (_, make) => {
    fs.mkdirSync(path.join(scratchpad(), "copy"));
    const { s, records } = await startIn(make());
    expect(s.started).toEqual([]);
    expect(s.requests()).toBe(1);
    expect(reasons(records).join()).toMatch(/no Workspace for its subagents/);
  });
});
