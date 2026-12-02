/**
 * CLI `/compact [focus]` command tests.
 *
 * - Given an active chat Session:
 *   When the user enters `/compact` or `/compact <focus>`,
 *   Then bare `/compact` posts `{}` and `/compact <focus>` posts `{ focus }` to `/compact`
 *   instead of submitting `/compact <focus>` as a chat task.
 * - Given a `/compact <focus>` input exceeding 4,000 characters or invoked before any Session
 *   exists:
 *   When entered in the REPL,
 *   Then the CLI rejects it locally without sending a chat message or starting a compaction.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { compactionBegin, compactionEnd } from "@prismshadow/penguin-core";
import { registerChatCommand } from "../src/commands/chat.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "./fake-server.js";

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

async function driveChat(lines: string[], argv: string[] = []): Promise<string> {
  const stdin = new PassThrough();
  const realStdin = process.stdin;
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
  const chunks: string[] = [];
  let promptCount = 0;
  const waiters: Array<() => void> = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    const text = String(chunk);
    chunks.push(text);
    if (text === "> ") promptCount++;
    for (const wake of waiters.splice(0)) wake();
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  const waitForPrompt = (n: number): Promise<void> =>
    new Promise((resolve) => {
      const check = (): void => {
        if (promptCount >= n) resolve();
        else waiters.push(check);
      };
      check();
    });
  try {
    const program = new Command();
    program.exitOverride();
    registerChatCommand(program.command("chat"), getMessages("en"));
    const done = program.parseAsync(["node", "penguin", "chat", ...argv]);
    for (let i = 0; i < lines.length; i++) {
      await Promise.race([waitForPrompt(i + 1), done]);
      stdin.write(`${lines[i]}\n`);
    }
    await done;
    return chunks.join("");
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
  }
}

describe("CLI /compact [focus]", () => {
  it("forwards optional focus to POST /compact and rejects focus > 4000 chars or pre-session /compact <focus>", async () => {
    const compactBodies: Record<string, unknown>[] = [];
    server.compact = (_session, body) => {
      compactBodies.push(body);
      return [
        compactionBegin({ reason: "manual", mode: "summarize", context: 200, turns: 1 }),
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      ];
    };

    const tooLongFocus = "x".repeat(4001);
    await driveChat([
      // Pre-session `/compact keep goals` must NOT create a session or send a chat message!
      "/compact keep goals",
      "hello world",
      `/compact ${tooLongFocus}`,
      "/compact Retain schema migrations and edge cases",
      "/compact",
      "/exit",
    ]);

    const sessions = [...server.sessions.values()];
    expect(sessions).toHaveLength(1);
    // Only "hello world" was sent as a chat task!
    expect(sessions[0]!.tasks).toHaveLength(1);
    expect(compactBodies).toEqual([{ focus: "Retain schema migrations and edge cases" }, {}]);
  });
});
