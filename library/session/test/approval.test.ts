/**
 * The approval question of the one-off commands (`penguin run`, `penguin session input`) and the
 * modes that decide whether it is asked.
 *
 * - Given a line that clearly says yes or no, in English or Chinese, then that is the decision;
 *   Enter alone does what the prompt's capital says. Before there was time to read the question a
 *   yes, typed or by Enter alone, allows nothing and the question comes again; a no counts.
 * - Given any other line, then nothing is decided: the person is told so and asked again, and the
 *   input ending there denies.
 * - Given an input that is no terminal, then each line answers one question and any but a clear yes
 *   denies; an input that has ended denies every later call. An input its writer keeps open holds
 *   the process only while a question is open.
 * - Given a terminal holding keys typed before the question, then they answer nothing, at the first
 *   question of a run as at the later ones; a Ctrl-C among them denies, and the answer typed after
 *   the question counts.
 * - Given several lines that come at once, then none of them answers, whatever they say, and none
 *   is left over for the question that follows; there, Enter alone answers nothing.
 * - Given a question that is taken back while it stands there (another surface answered it, or its
 *   run was stopped), then it answers null, also behind a pipe, whose next line stays for the next
 *   question; what its reader was typing answers neither it nor the one that follows, which takes a
 *   typed yes only.
 * - Given a value for what Enter alone does, then the keys the prompt offers and the reading of an
 *   empty line follow it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PassThrough, Readable, Writable, type WritableOptions } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { toolCall } from "@prismshadow/penguin-core";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import {
  makeApprove,
  promptApproval,
  resolveApprovalMode,
  SETTLE_MS,
} from "../src/cli/approval.js";
import type { ApprovalMessages } from "../src/cli/approval.js";
import { approvalAnswer, confirmed, type BareEnter } from "../src/cli/approval-answer.js";
import { sessionruntimeEn } from "../src/cli/session-runtime.messages.js";

/** The approval helpers' bundle in English: the locale plus the session-runtime group that carries the approval prompt. */
const t: ApprovalMessages = { language: "en", ...sessionruntimeEn };

/** An in-memory writable stream that collects everything written to output; `screen` makes it a terminal, where readline edits the line. */
function collector(screen = false): { stream: Writable; text: () => string } {
  let buf = "";
  const write: WritableOptions["write"] = (chunk, _enc, cb) => {
    buf += chunk.toString();
    cb();
  };
  const stream = Object.assign(
    new Writable({ write }),
    screen ? { isTTY: true, columns: 100 } : {},
  );
  return { stream, text: () => buf };
}

// mock_read_only_tool is only used for approval-mode tests, not a real tool; its permission is read-only ("r").
const readTool = (): AmspRecord<ToolCallPayload> =>
  toolCall({ name: "mock_read_only_tool", arguments: '{"path":"a"}', toolCallId: "r1" });
const writeTool = (): AmspRecord<ToolCallPayload> =>
  toolCall({ name: "exec_command", arguments: '{"cmd":"rm x"}', toolCallId: "w1" });

const perms: Record<string, "r" | "rw"> = {
  mock_read_only_tool: "r",
  exec_command: "rw",
};
const toolPermission = (name: string): "r" | "rw" | undefined => perms[name];

/** How far the clock is ahead: the time to read a question is a gap on it, and no test waits for one. */
let ahead = 0;
/** The person has looked at what is on the screen. */
const look = (): void => {
  ahead += SETTLE_MS;
};

beforeEach(() => {
  ahead = 0;
  const now = Date.now;
  vi.spyOn(Date, "now").mockImplementation(() => now() + ahead);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A terminal that already holds `held`: the keys pressed while nothing was reading. */
function terminal(held = "") {
  const input = Object.assign(new PassThrough(), {
    isTTY: true,
    isRaw: false,
    setRawMode(raw: boolean) {
      input.isRaw = raw;
      return input;
    },
  });
  if (held !== "") input.write(held);
  return input;
}

/** Asks on a terminal where each question gets the next of `lines`, once it was read there. */
async function answered(lines: string[], { stream, text } = collector()) {
  const input = terminal();
  const questions = () => text().split("? Approve this tool call?").length - 1;
  const decision = promptApproval({ input, output: stream, t });
  for (const [at, line] of lines.entries()) {
    await vi.waitFor(() => expect(questions()).toBe(at + 1));
    look();
    input.write(line);
  }
  return { decision: await decision, text: text() };
}

describe("promptApproval", () => {
  it('returns "allow" when the user types "y"', async () => {
    const { decision, text } = await answered(["y\n"]);
    expect(decision).toBe("allow");
    // Output is exactly the approval prompt itself — no input echo, no repeated tool-call rendering.
    expect(text).toBe("? Approve this tool call? [Y/n] ");
  });

  it('returns "allow" on empty input (Enter) — tool approval defaults to yes', async () => {
    expect((await answered(["\n"])).decision).toBe("allow");
  });

  it.each(["\n", "maybe\n", "Review the notes\n"])(
    "denies on %j from an input that is no terminal: only a yes approves there",
    async (line) => {
      const { stream, text } = collector();
      const decision = await promptApproval({ input: Readable.from([line]), output: stream, t });
      expect(decision).toBe("deny");
      expect(text()).toBe("? Approve this tool call? [y/N] ");
    },
  );

  it('returns "allow" for "yes" (case-insensitive, trimmed)', async () => {
    const { stream } = collector();
    const decision = await promptApproval({
      input: Readable.from(["  YES  \n"]),
      output: stream,
      t,
    });
    expect(decision).toBe("allow");
  });

  it('returns "deny" when the user types "n"', async () => {
    const { stream } = collector();
    const decision = await promptApproval({
      input: Readable.from(["n\n"]),
      output: stream,
      t,
    });
    expect(decision).toBe("deny");
  });

  it("asks again after a line that is neither yes nor no, and decides by the next clear one", async () => {
    const { decision, text } = await answered(["wait\n", "nein\n", "n\n"]);
    expect(decision).toBe("deny");
    const again = `${t.approveUnclear()}\n${t.approvePrompt("ask")}`;
    expect(text).toBe(`${t.approvePrompt()}${again}${again}`);
  });

  it("denies when the input ends after an unclear line", async () => {
    const { stream, text } = collector();
    const input = terminal();
    const decision = promptApproval({ input, output: stream, t });
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
    input.write("stop\n");
    await vi.waitFor(() => expect(text()).toContain(t.approveUnclear()));
    input.end();
    expect(await decision).toBe("deny");
  });

  it('returns "deny" when the input stream ends (EOF) instead of hanging', async () => {
    const { stream } = collector();
    const decision = await promptApproval({
      input: Readable.from([]),
      output: stream,
      t,
    });
    expect(decision).toBe("deny");
  });

  it('returns "deny" immediately on subsequent calls after EOF without writing a prompt', async () => {
    const input = Readable.from([]);
    const first = collector();
    expect(await promptApproval({ input, output: first.stream, t })).toBe("deny");

    const second = collector();
    expect(await promptApproval({ input, output: second.stream, t })).toBe("deny");
    expect(second.text()).toBe("");
  });

  it('returns "deny" when the input stream is destroyed mid-prompt or already destroyed', async () => {
    const input = new PassThrough();
    const first = collector();
    const pending = promptApproval({ input, output: first.stream, t });
    input.destroy();
    expect(await pending).toBe("deny");

    const second = collector();
    expect(await promptApproval({ input, output: second.stream, t })).toBe("deny");
    expect(second.text()).toBe("");
  });
});

describe("promptApproval on a pipe", () => {
  it("takes one line for each question, however the lines arrive", async () => {
    const input = new PassThrough();
    const ask = () => promptApproval({ input, output: collector().stream, t });
    // Three answers at once, the last without its line break and in two pieces.
    input.write("y\nok\ny\r\n\u6279");
    expect([await ask(), await ask(), await ask()]).toEqual(["allow", "deny", "allow"]);
    const last = ask();
    input.end("\u51c6");
    expect(await last).toBe("allow");
    expect(await ask()).toBe("deny");
  });

  it("lets go of a pipe that stays open once the question is answered, each time", async () => {
    let held = true;
    const pipe = Object.assign(new PassThrough(), {
      ref: () => void (held = true),
      unref: () => void (held = false),
    });
    const { stream, text } = collector();
    for (const [at, line] of ["y\n", "n\n"].entries()) {
      const decision = promptApproval({ input: pipe, output: stream, t });
      await vi.waitFor(() => expect(text().split("[y/N]")).toHaveLength(at + 2));
      expect(held).toBe(true);
      pipe.write(line);
      expect(await decision).toBe(at === 0 ? "allow" : "deny");
      expect(held).toBe(false);
    }
  });
});

describe("promptApproval on a terminal", () => {
  it("takes nothing typed before a question for its answer, at the first and at every later one", async () => {
    const input = terminal();
    for (const early of ["git status\ny\n", "y\n", "\n", "y"]) {
      const { stream, text } = collector();
      input.write(early);
      const decision = promptApproval({ input, output: stream, t });
      await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
      input.write("n\n");
      expect(await decision).toBe("deny");
      expect(text()).toBe(t.approvePrompt());
    }
  });

  it.each([
    ["with a blank line in it", "no, the other file\n\nand keep the first\n"],
    ["that begins with a blank line", "\nkeep the first\n"],
    ["with a yes in it", "x\ny\nz"],
    ["that begins with a yes", "y\nand the second, too"],
    ["with the ends a terminal sends", "one\r\rtwo\r"],
    ["marked by the terminal", "\x1b[200~one\n\ntwo\x1b[201~"],
  ])("takes no line of a paste %s for an answer", async (_what, paste) => {
    const { decision, text } = await answered([paste, "\n", "n\n"], collector(true));
    expect(decision).toBe("deny");
    expect(text.split(t.approveUnclear())).toHaveLength(3);
    expect(text.split(t.approvePrompt("ask"))).toHaveLength(3);
  });

  it("takes a paste that arrives in pieces for one", async () => {
    const { stream, text } = collector(true);
    const input = terminal();
    const decision = promptApproval({ input, output: stream, t });
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
    input.write("no, the other\n");
    setImmediate(() => input.write("\ny\n"));
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt("ask")));
    expect(text().split(t.approveUnclear())).toHaveLength(2);
    look();
    input.write("y\n");
    expect(await decision).toBe("allow");
  });

  it("denies when the terminal goes away under the question, and every later call", async () => {
    const input = terminal();
    const { stream, text } = collector();
    const decision = promptApproval({ input, output: stream, t });
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
    input.destroy();
    expect(await decision).toBe("deny");
    expect(await promptApproval({ input, output: stream, t })).toBe("deny");
    expect(text()).toBe(t.approvePrompt());
  });

  it("denies on a Ctrl-C pressed as the question was about to come", async () => {
    const { stream, text } = collector();
    expect(await promptApproval({ input: terminal("\x03"), output: stream, t })).toBe("deny");
    expect(text()).toBe("");
  });
});

describe("a question on a terminal nobody has read yet", () => {
  it.each(["\r", "y\r", "批准\r"])("is not allowed by %j, and comes again", async (yes) => {
    const input = terminal();
    const { stream, text } = collector();
    const decision = promptApproval({ input, output: stream, t });
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
    input.write(yes);
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt("ask")));
    expect(text()).toContain(t.approveTooSoon());
    // Neither has anybody read it there yet.
    input.write("y\r");
    await vi.waitFor(() => expect(text().split(t.approvePrompt("ask"))).toHaveLength(3));
    look();
    input.write("y\r");
    expect(await decision).toBe("allow");
  });

  it("takes a no at once", async () => {
    const input = terminal();
    const { stream, text } = collector();
    const decision = promptApproval({ input, output: stream, t });
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
    input.write("n\r");
    expect(await decision).toBe("deny");
  });
});

describe("a question that is taken back", () => {
  /** A terminal and the questions on it. */
  const open = () => {
    const keys = terminal();
    const { stream, text } = collector();
    const ask = (over: { signal?: AbortSignal; swapped?: boolean } = {}) =>
      promptApproval({ input: keys, output: stream, t, ...over });
    const asks = (n: number, keysShown: string) =>
      vi.waitFor(() => expect(text().split(keysShown).length - 1).toBe(n), 5_000);
    return { keys, text, ask, asks };
  };

  it("answers null and leaves the terminal as it was", async () => {
    const { keys, text, ask, asks } = open();
    const gone = new AbortController();
    const question = ask({ signal: gone.signal });
    await asks(1, "[Y/n]");
    keys.write("y");
    gone.abort();
    expect(await question).toBeNull();
    expect(keys.isRaw).toBe(false);
    const before = text();
    expect(await ask({ signal: gone.signal })).toBeNull();
    expect(text()).toBe(before);
  });

  it("answers null when it goes behind its line, while the rest of a paste is waited for", async () => {
    const { keys, ask, asks } = open();
    const gone = new AbortController();
    const question = ask({ signal: gone.signal });
    await asks(1, "[Y/n]");
    keys.write("y\r");
    gone.abort();
    expect(await question).toBeNull();
  });

  it("hands none of its keys to the next one, which Enter alone does not allow", async () => {
    const { keys, text, ask, asks } = open();
    const next = ask({ swapped: true });
    keys.write("y\r");
    await delay(SETTLE_MS / 2);
    keys.write("y\r");
    expect(text()).toBe("");
    await asks(1, "[y/n]");
    look();
    keys.write("\r");
    await asks(2, "[y/n]");
    expect(text()).toContain(t.approveUnclear());
    look();
    keys.write("y\r");
    expect(await next).toBe("allow");
  });

  it("takes a no and Ctrl-C at the next one for a no", async () => {
    const { keys, ask, asks } = open();
    const next = ask({ swapped: true });
    await asks(1, "[y/n]");
    keys.write("n\r");
    expect(await next).toBe("deny");
    const third = ask({ swapped: true });
    keys.write("\x03");
    expect(await third).toBe("deny");
  });

  it("goes behind a pipe too, and leaves the pipe's next line to the next question", async () => {
    const pipe = new PassThrough();
    const { stream, text } = collector();
    const gone = new AbortController();
    const question = promptApproval({ input: pipe, output: stream, t, signal: gone.signal });
    await vi.waitFor(() => expect(text()).toContain("[y/N]"));
    gone.abort();
    expect(await question).toBeNull();
    pipe.write("y\n");
    expect(await promptApproval({ input: pipe, output: stream, t, swapped: true })).toBe("allow");
  });
});

describe("approvalAnswer", () => {
  it.each(["y", "Y", "yes", "  YES \n", "ｙ", "是", "批准"])("allows on %j", (line) => {
    expect(approvalAnswer(line)).toBe("allow");
  });

  it.each(["n", "NO", "否", "不", "拒绝", "不批准"])("denies on %j", (line) => {
    expect(approvalAnswer(line)).toBe("deny");
  });

  it.each(["nein", "nope", "stop", "wait", "q", "N.", "yep, but not that file", "y n", "是吗"])(
    "decides nothing on %j",
    (line) => {
      expect(approvalAnswer(line)).toBeNull();
    },
  );

  it.each<[BareEnter, ReturnType<typeof approvalAnswer>, string]>([
    ["allow", "allow", "[Y/n]"],
    ["deny", "deny", "[y/N]"],
    ["ask", null, "[y/n]"],
  ])(
    "with Enter alone set to %s, reads it so and offers the keys that say so",
    (value, decision, keys) => {
      expect(approvalAnswer("", value)).toBe(decision);
      expect(t.approvePrompt(value)).toContain(keys);
      // Only the empty line follows the value.
      expect(approvalAnswer("hm", value)).toBeNull();
    },
  );
});

describe("confirmed", () => {
  it("takes only a clear yes for one", () => {
    expect(["y", "yes", "是"].map(confirmed)).toEqual([true, true, true]);
    expect(["", "n", "nope", "maybe"].map(confirmed)).toEqual([false, false, false, false]);
  });
});

describe("resolveApprovalMode", () => {
  it("maps --approve values; defaults to allow-all", () => {
    expect(resolveApprovalMode("allow-all", t)).toBe("allow-all");
    expect(resolveApprovalMode("read-only", t)).toBe("read-only");
    expect(resolveApprovalMode("deny-all", t)).toBe("deny-all");
    expect(resolveApprovalMode("always-ask", t)).toBe("always-ask");
    expect(resolveApprovalMode("READ-ONLY", t)).toBe("read-only");
    expect(resolveApprovalMode(undefined, t)).toBe("allow-all");
  });
});

describe("makeApprove permission modes", () => {
  it("allow-all → allows everything", async () => {
    const approve = makeApprove({
      mode: "allow-all",
      toolPermission,
      interactivePrompt: async () => "deny",
    });
    expect(await approve(readTool())).toBe("allow");
    expect(await approve(writeTool())).toBe("allow");
  });

  it("deny-all → rejects everything", async () => {
    const approve = makeApprove({
      mode: "deny-all",
      toolPermission,
      interactivePrompt: async () => "allow",
    });
    expect(await approve(readTool())).toBe("deny");
    expect(await approve(writeTool())).toBe("deny");
  });

  it("read-only → auto-allows read-only tools, prompts for the rest", async () => {
    let prompted = 0;
    const approve = makeApprove({
      mode: "read-only",
      toolPermission,
      interactivePrompt: async () => {
        prompted += 1;
        return "deny";
      },
    });
    // Read-only tools are auto-allowed without prompting.
    expect(await approve(readTool())).toBe("allow");
    expect(prompted).toBe(0);
    // Read-write tools are handed off to the interactive prompt (denied here).
    expect(await approve(writeTool())).toBe("deny");
    expect(prompted).toBe(1);
  });

  it("always-ask → always delegates to the interactive prompt", async () => {
    let prompted = 0;
    const approve = makeApprove({
      mode: "always-ask",
      toolPermission,
      interactivePrompt: async () => {
        prompted += 1;
        return "allow";
      },
    });
    expect(await approve(readTool())).toBe("allow");
    expect(await approve(writeTool())).toBe("allow");
    expect(prompted).toBe(2);
  });
});
