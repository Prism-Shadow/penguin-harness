import { describe, expect, it, vi } from "vitest";
import { PassThrough, Readable, Writable } from "node:stream";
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
import { sessionruntimeEn } from "../src/cli/session-runtime.messages.js";

/** The approval helpers' bundle in English: the locale plus the session-runtime group that carries the approval prompt. */
const t: ApprovalMessages = { language: "en", ...sessionruntimeEn };

/** An in-memory writable stream that collects everything written to output. */
function collector(): { stream: Writable; text: () => string } {
  let buf = "";
  const stream = new Writable({
    write(chunk, _enc, cb) {
      buf += chunk.toString();
      cb();
    },
  });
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

/** What a terminal sends, one line of it. */
const typed = (line: string) => Object.assign(Readable.from([line]), { isTTY: true });

describe("promptApproval", () => {
  it('returns "allow" when the user types "y"', async () => {
    const { stream, text } = collector();
    const decision = await promptApproval({
      input: typed("y\n"),
      output: stream,
      t,
    });
    expect(decision).toBe("allow");
    // Output is exactly the approval prompt itself — no input echo, no repeated tool-call rendering.
    expect(text()).toBe("? Approve this tool call? [Y/n] ");
  });

  it('returns "allow" on empty input (Enter) — tool approval defaults to yes', async () => {
    const { stream } = collector();
    const decision = await promptApproval({
      input: typed("\n"),
      output: stream,
      t,
    });
    expect(decision).toBe("allow");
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

  it('returns "allow" for unrelated input (tool approval defaults to yes)', async () => {
    const { stream } = collector();
    const decision = await promptApproval({
      input: typed("maybe\n"),
      output: stream,
      t,
    });
    expect(decision).toBe("allow");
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

  it('returns "deny" for every later call of a run whose input has ended', async () => {
    const input = Readable.from([]);
    const { stream } = collector();
    const decisions = [];
    for (let call = 0; call < 3; call++) {
      decisions.push(await promptApproval({ input, output: stream, t }));
    }
    expect(decisions).toEqual(["deny", "deny", "deny"]);
  });
});

/**
 * The question goes while it stands on the terminal: another surface answered it, or its run was
 * stopped. What its reader was typing must decide neither it nor the one that follows.
 */
describe("a question that is taken back", () => {
  /** A terminal that stays open, and a question on it. */
  const terminal = () => {
    const keys = Object.assign(new PassThrough(), {
      isTTY: true,
      isRaw: false,
      setRawMode(raw: boolean) {
        keys.isRaw = raw;
        return keys;
      },
    });
    const { stream, text } = collector();
    const ask = (over: { signal?: AbortSignal; swapped?: boolean } = {}) =>
      promptApproval({ input: keys, output: stream, t, ...over });
    const asks = (n: number, keysShown: string) =>
      vi.waitFor(() => expect(text().split(keysShown).length - 1).toBe(n), 5_000);
    return { keys, text, ask, asks };
  };

  it("answers null and leaves the terminal as it was", async () => {
    const { keys, ask, asks } = terminal();
    const gone = new AbortController();
    const question = ask({ signal: gone.signal });
    await asks(1, "[Y/n]");
    keys.write("y");
    gone.abort();
    expect(await question).toBeNull();
    expect(keys.isRaw).toBe(false);
    expect(await ask({ signal: gone.signal })).toBeNull();
  });

  it("hands none of its keys to the next one, which Enter alone does not allow", async () => {
    const { keys, text, ask, asks } = terminal();
    const next = ask({ swapped: true });
    keys.write("y\r");
    await delay(SETTLE_MS / 2);
    keys.write("y\r");
    expect(text()).toBe("");
    await asks(1, "[y/n]");
    keys.write("\r");
    await asks(2, "[y/n]");
    expect(text()).toContain(t.approveUnclear());
    keys.write("no, the other file\r");
    await asks(3, "[y/n]");
    keys.write("y\r");
    expect(await next).toBe("allow");
  });

  it("takes a no and Ctrl-C at the next one for a no", async () => {
    const { keys, ask, asks } = terminal();
    const next = ask({ swapped: true });
    await asks(1, "[y/n]");
    keys.write("n\r");
    expect(await next).toBe("deny");
    const third = ask({ swapped: true });
    keys.write("\x03");
    expect(await third).toBe("deny");
  });

  it("changes nothing behind a pipe", async () => {
    const { stream, text } = collector();
    const input = Readable.from(["y\n"]);
    expect(await promptApproval({ input, output: stream, t, swapped: true })).toBe("allow");
    expect(text()).toContain("[y/N]");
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
