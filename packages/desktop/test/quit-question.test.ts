/**
 * Quitting while something runs (src/quit-question.ts; main.ts asks the server and shows the box).
 *
 * - Given nothing in progress, or an answer that is not a count (an older server's, a broken one),
 *   there is nothing to ask about.
 * - Given work in progress, the box names what stops and nothing else, in the app's language, and
 *   every way of not deciding (Return, Escape, closing it) stays.
 * - Given an attempt to quit, it is held until the person agrees, and then made once more; the
 *   attempt after an agreed one is asked about again.
 * - Given the person stays, no quit follows, and a later attempt asks afresh.
 * - Given more attempts while the question is open, there is still one question.
 * - Given a question that cannot be shown, the app stays and can be asked again.
 */
import { describe, expect, it } from "vitest";
import {
  QUIT_LEAVE,
  QUIT_STAY,
  quitGate,
  quitQuestion,
  workInProgress,
} from "../src/quit-question.js";

describe("what a quit would cut off", () => {
  it("is nothing when the server counts nothing, or does not count", () => {
    for (const answer of [
      { chats: 0, messages: 0, commands: 0 },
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
    });
  });
});

describe("the question", () => {
  it("names what stops, and only that", () => {
    const box = quitQuestion("en", "App", { chats: 1, messages: 2, commands: 0 }, "quit");
    expect(box.detail?.split("\n")).toHaveLength(2);
    expect(box.detail).toMatch(/1 chat is .*\n2 messages are /);
    expect(quitQuestion("zh", "App", { chats: 3, messages: 0, commands: 0 }, "quit").detail).toBe(
      "3 个对话仍在运行，会停在当前位置。",
    );
  });

  it("stays unless leaving is chosen", () => {
    for (const leaving of ["quit", "update"] as const) {
      const box = quitQuestion("en", "App", { chats: 1, messages: 0, commands: 0 }, leaving);
      expect([box.defaultId, box.cancelId]).toEqual([QUIT_STAY, QUIT_STAY]);
      expect(box.buttons).toHaveLength(2);
      expect(box.buttons?.[QUIT_LEAVE]).toMatch(leaving === "quit" ? /^Quit$/ : /^Restart/);
    }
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
