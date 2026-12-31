import { describe, expect, it, vi } from "vitest";
import { PassThrough, Readable, Writable } from "node:stream";
import { toolCall } from "@prismshadow/penguin-core";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { makeApprove, promptApproval, resolveApprovalMode } from "../src/cli/approval.js";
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

describe("promptApproval", () => {
  it('returns "allow" when the user types "y"', async () => {
    const { stream, text } = collector();
    const decision = await promptApproval({
      input: Readable.from(["y\n"]),
      output: stream,
      t,
    });
    expect(decision).toBe("allow");
    // Output is exactly the approval prompt itself — no input echo, no repeated tool-call rendering.
    expect(text()).toBe("? Approve this tool call? [y/N] ");
  });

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

  it.each(["\n", "maybe\ny\n"])(
    "denies on %j from a pipe, where nobody reads it",
    async (lines) => {
      const { stream, text } = collector();
      expect(await promptApproval({ input: Readable.from([lines]), output: stream, t })).toBe(
        "deny",
      );
      expect(text()).toBe(t.approvePrompt(false));
    },
  );

  it("closes without a decision once nobody waits for the answer", async () => {
    const closed = new AbortController();
    const decision = promptApproval({
      input: new PassThrough(),
      output: collector().stream,
      t,
      closed: closed.signal,
    });
    closed.abort();
    expect(await decision).toBeUndefined();
  });

  /** A terminal on both sides. */
  const terminal = () => {
    const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => input });
    const { stream, text } = collector();
    return { input, output: Object.assign(stream, { isTTY: true }), text };
  };

  it.each(["\r", "y\r"])("allows on %j only once the question could be read", async (answer) => {
    const { input, output, text } = terminal();
    input.write(answer); // typed before the question
    const decided = vi.fn();
    void promptApproval({ input, output, t }).then(decided);
    await vi.waitFor(() => expect(text()).toContain("[Y/n]"));
    for (let i = 1; i <= 3; i++) {
      input.write(answer);
      await vi.waitFor(() => expect(text().split(t.approveTooSoon())).toHaveLength(i + 1));
      await new Promise((resolve) => setTimeout(resolve, 300)); // a held key: each time anew
    }
    expect(decided).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 750));
    input.write(answer);
    await vi.waitFor(() => expect(decided).toHaveBeenCalledWith("allow"));
  });

  it("asks again on other text at a terminal, and denies on n at once", async () => {
    const { input, output, text } = terminal();
    const decision = promptApproval({ input, output, t });
    await vi.waitFor(() => expect(text()).toContain(t.approvePrompt()));
    input.write("maybe\rn\r");
    expect(await decision).toBe("deny");
    expect(text()).not.toContain(t.approveTooSoon());
  });

  it("denies on Enter where the question can't be seen: the output goes to a file", async () => {
    const { input } = terminal();
    const { stream, text } = collector();
    const decision = promptApproval({ input, output: stream, t });
    await vi.waitFor(() => expect(text()).toBe(t.approvePrompt(false)));
    input.write("\r");
    expect(await decision).toBe("deny");
  });

  it("denies on a Ctrl-C pressed while a terminal's earlier input is thrown away", async () => {
    const { input, output, text } = terminal();
    input.write("y\n\x03");
    expect(await promptApproval({ input, output, t })).toBe("deny");
    expect(text()).toBe("");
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
