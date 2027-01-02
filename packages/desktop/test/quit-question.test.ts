/**
 * Quitting while something runs (src/quit-question.ts and src/server-work.ts; main.ts shows the box).
 *
 * - Given nothing in progress, or an answer that is not a count (an older server's, a broken one),
 *   there is nothing to ask about.
 * - Given work in progress, the box names what stops and nothing else, in the app's language, and
 *   every way of not deciding (Return, Escape, closing it) stays.
 * - Given a server that does not say what is running (no answer in time, a refusal, or no credential
 *   to ask with), the box comes all the same and says so; given that no server listens any more,
 *   there is nothing to lose and no box.
 * - Given nothing in progress, the app leaves without a question; given a log-out, a restart or a
 *   shutdown of the system, it does whatever is running, and a question already open goes away.
 * - Given a log-out that was called off, a later quit is asked about again.
 * - Given an attempt to quit, it is held until the person agrees, and then made once more; the
 *   attempt after an agreed one is asked about again.
 * - Given the person stays, no quit follows, and a later attempt asks afresh.
 * - Given more attempts while the question is open, there is still one question.
 * - Given a question that cannot be shown, the app stays and can be asked again.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  QUIT_LEAVE,
  QUIT_STAY,
  SYSTEM_LEAVES_MS,
  leaveQuestion,
  quitGate,
  quitQuestion,
  workInProgress,
} from "../src/quit-question.js";
import type { Work } from "../src/quit-question.js";
import { serverWork } from "../src/server-work.js";

describe("what a quit would cut off", () => {
  it("is nothing when the server counts nothing, or does not count", () => {
    for (const answer of [
      { chats: 0, messages: 0, commands: 0, terminals: 0, programs: [] },
      {},
      null,
      "chats",
      { chats: "2" },
      { chats: -1, messages: 0.5 },
    ])
      expect(workInProgress(answer), JSON.stringify(answer)).toBeNull();
  });

  it("is something as soon as one count is not zero", () => {
    expect(workInProgress({ chats: 0, messages: 1 })).toEqual({
      chats: 0,
      messages: 1,
      commands: 0,
      terminals: 0,
      programs: [],
    });
  });
});

describe("asking the server", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const asked = (answer: () => Promise<Response>, credential: string | null = "session=1") => {
    vi.stubGlobal("fetch", answer);
    return serverWork("http://localhost:1", credential);
  };

  it("takes a count for what it says", async () => {
    const chats = { chats: 1, messages: 0, commands: 0, terminals: 0, programs: [] };
    expect(await asked(async () => Response.json(chats))).toEqual(chats);
    expect(await asked(async () => Response.json({ ...chats, chats: 0 }))).toBeNull();
  });

  it("does not take silence, a refusal or a missing credential for nothing", async () => {
    const late = new DOMException("no answer in time", "TimeoutError");
    expect(await asked(() => Promise.reject(late))).toBe("unknown");
    expect(await asked(async () => new Response(null, { status: 503 }))).toBe("unknown");
    expect(await asked(async () => Response.json({}), null)).toBe("unknown");
  });

  it("finds nothing to lose where no server listens", async () => {
    const refused = new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
    expect(await asked(() => Promise.reject(refused))).toBeNull();
  });
});

describe("the question", () => {
  it("says it when the server gave no answer", () => {
    const box = quitQuestion("en", "App", "unknown", "quit");
    expect(box.detail).toBe("App doesn't answer right now. A chat may still be working.");
    expect(box.message).not.toBe(
      quitQuestion(
        "en",
        "App",
        { chats: 1, messages: 0, commands: 0, terminals: 0, programs: [] },
        "quit",
      ).message,
    );
    expect(box.defaultId).toBe(QUIT_STAY);
  });

  it("names what stops, and only that", () => {
    const box = quitQuestion(
      "en",
      "App",
      { chats: 1, messages: 2, commands: 0, terminals: 0, programs: [] },
      "quit",
    );
    expect(box.detail?.split("\n")).toHaveLength(2);
    expect(box.detail).toMatch(/1 chat is .*\n2 messages are /);
    expect(
      quitQuestion(
        "zh",
        "App",
        { chats: 3, messages: 0, commands: 0, terminals: 0, programs: [] },
        "quit",
      ).detail,
    ).toBe("3 个对话仍在运行，会停在当前位置。");
  });

  it("says where the messages that wait will be", () => {
    const detail = (locale: "en" | "zh", messages: number) =>
      quitQuestion(
        locale,
        "App",
        { chats: 0, messages, commands: 0, terminals: 0, programs: [] },
        "quit",
      ).detail;
    expect(detail("en", 1)).toBe(
      "1 message is waiting to be sent. It will be back in its message box.",
    );
    expect(detail("en", 2)).toBe(
      "2 messages are waiting to be sent. They will be back in their message boxes.",
    );
    expect(detail("zh", 2)).toBe(
      "2 条消息还在等待发送。不会自动发出，下次打开对话时会回到输入框。",
    );
  });

  it("names the programs running in terminals, two at most", () => {
    const detail = (locale: "en" | "zh", terminals: number, ...programs: string[]) =>
      quitQuestion(
        locale,
        "App",
        { chats: 0, messages: 0, commands: 0, terminals, programs },
        "quit",
      ).detail;
    expect(detail("en", 1, "node")).toBe(
      "A program is running in a terminal: node. The terminal will be closed.",
    );
    expect(detail("en", 1, "node", "vim")).toBe(
      "Programs are running in a terminal: node and vim. The terminal will be closed.",
    );
    expect(detail("en", 2, "node", "node", "vim", "top")).toBe(
      "Programs are running in 2 terminals: node, vim and 2 more. The terminals will be closed.",
    );
    expect(detail("zh", 1, "node")).toBe("1 个终端里还有程序在运行（node），终端会被关闭。");
    expect(detail("zh", 2, "node", "vim", "top")).toBe(
      "2 个终端里还有程序在运行（node、vim 等 3 个），终端会被关闭。",
    );
    expect(detail("en", 1, `a\u0007${"b".repeat(60)}`)).toContain(`: a${"b".repeat(39)}…. `);
  });

  it("takes the server's answer, and an older server's, which counts no terminals", () => {
    expect(workInProgress({ chats: 0, messages: 0, commands: 0 })).toBeNull();
    expect(workInProgress({ terminals: 1, programs: ["node"] })).toEqual({
      chats: 0,
      messages: 0,
      commands: 0,
      terminals: 1,
      programs: ["node"],
    });
  });

  it("stays unless leaving is chosen", () => {
    for (const leaving of ["quit", "update"] as const) {
      const box = quitQuestion(
        "en",
        "App",
        { chats: 1, messages: 0, commands: 0, terminals: 0, programs: [] },
        leaving,
      );
      expect([box.defaultId, box.cancelId]).toEqual([QUIT_STAY, QUIT_STAY]);
      expect(box.buttons).toHaveLength(2);
      expect(box.buttons?.[QUIT_LEAVE]).toMatch(leaving === "quit" ? /^Quit$/ : /^Restart/);
    }
  });
});

describe("leaving", () => {
  const running = { chats: 1, messages: 0, commands: 0, terminals: 0, programs: [] };
  /** One app's leavings: what the server says, and the box, which stays open until it is answered. */
  function app(work: Work) {
    const seen = { asked: [] as Work[], now: 0 };
    const leave = leaveQuestion(() => seen.now);
    let answer!: (leaves: boolean) => void;
    const agrees = () =>
      leave.agrees({
        work: async () => work,
        ask: (found, gone) => {
          seen.asked.push(found);
          return new Promise((resolve) => {
            answer = resolve;
            // As Electron's box does: taken away, it answers with its cancel button.
            gone.addEventListener("abort", () => resolve(false));
          });
        },
      });
    return { seen, leave, agrees, answer: (leaves: boolean) => answer(leaves) };
  }

  it("asks when something runs, and when nobody knows", async () => {
    for (const work of [running, "unknown"] as const) {
      const { seen, agrees, answer } = app(work);
      const left = agrees();
      await vi.waitFor(() => expect(seen.asked).toEqual([work]));
      answer(false);
      expect(await left).toBe(false);
    }
  });

  it("asks nothing when nothing runs", async () => {
    const { seen, agrees } = app(null);
    expect(await agrees()).toBe(true);
    expect(seen.asked).toEqual([]);
  });

  it("does not hold up the system's own", async () => {
    const { seen, leave, agrees } = app("unknown");
    leave.systemLeaves();
    expect(await agrees()).toBe(true);
    expect(seen.asked).toEqual([]);
  });

  it("takes the open question away when the system leaves", async () => {
    const { seen, leave, agrees } = app(running);
    const left = agrees();
    await vi.waitFor(() => expect(seen.asked).toHaveLength(1));
    leave.systemLeaves();
    expect(await left).toBe(true);
  });

  it("asks again after a log-out that was called off", async () => {
    const { seen, leave, agrees, answer } = app(running);
    leave.systemLeaves();
    seen.now += SYSTEM_LEAVES_MS;
    const left = agrees();
    await vi.waitFor(() => expect(seen.asked).toHaveLength(1));
    answer(true);
    expect(await left).toBe(true);
  });
});

describe("an attempt to quit", () => {
  /** The gate with the person's answers to come, and what followed. */
  function app() {
    const seen = { questions: 0, quits: 0, logged: 0 };
    let answer!: (leave: boolean) => void;
    let fail!: (err: Error) => void;
    const mayLeave = quitGate({
      agrees: () => {
        seen.questions += 1;
        return new Promise((resolve, reject) => {
          answer = resolve;
          fail = reject;
        });
      },
      // What Electron does with app.quit(): the attempt comes round again.
      quit: () => {
        if (mayLeave()) seen.quits += 1;
      },
      log: () => void (seen.logged += 1),
    });
    const settled = () => new Promise((resolve) => setImmediate(resolve));
    return {
      seen,
      mayLeave,
      answer: (leave: boolean) => (answer(leave), settled()),
      fail: () => (fail(new Error("no box")), settled()),
    };
  }

  it("is held until it is agreed to, then goes through once", async () => {
    const { seen, mayLeave, answer } = app();
    expect(mayLeave()).toBe(false);
    await answer(true);
    expect(seen).toMatchObject({ questions: 1, quits: 1 });
    expect(mayLeave()).toBe(false);
    expect(seen.questions).toBe(2);
  });

  it("ends with the person who stays, and can be made again", async () => {
    const { seen, mayLeave, answer } = app();
    mayLeave();
    await answer(false);
    expect(seen.quits).toBe(0);
    expect(mayLeave()).toBe(false);
    expect(seen.questions).toBe(2);
  });

  it("asks once, however often it is made while the question is open", () => {
    const { seen, mayLeave } = app();
    expect([mayLeave(), mayLeave(), mayLeave()]).toEqual([false, false, false]);
    expect(seen.questions).toBe(1);
  });

  it("is off, not stuck, when the question cannot be shown", async () => {
    const { seen, mayLeave, fail } = app();
    mayLeave();
    await fail();
    expect(seen).toMatchObject({ quits: 0, logged: 1 });
    mayLeave();
    expect(seen.questions).toBe(2);
  });
});
