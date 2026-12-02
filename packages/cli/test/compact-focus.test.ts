/**
 * CLI `/compact [focus]` and `penguin session compact` tests (PRFC-0046).
 *
 * - Given an active chat Session:
 *   When the user enters `/compact` or `/compact <focus>`,
 *   Then bare `/compact` posts `{}` and `/compact <focus>` posts `{ focus }` to `/compact`
 *   instead of submitting `/compact <focus>` as a chat task.
 * - Given `penguin session compact [session_id] [--focus <text>] [--dry-run] [--json]`:
 *   When invoked against a running server,
 *   Then `--dry-run` calls `POST /compact/preview`, live compact sends `whenBusy: "queue"`,
 *   and queued responses report `queued: true` cleanly in both text and JSON modes.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { compactionBegin, compactionEnd } from "@prismshadow/penguin-core";
import { registerChatCommand } from "../src/commands/chat.js";
import { registerSessionCommand } from "../src/commands/session.js";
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

async function runSessionCmd(argv: string[]): Promise<{ stdout: string; stderr: string }> {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    outChunks.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    errChunks.push(String(chunk));
    return true;
  });
  try {
    const program = new Command();
    program.exitOverride();
    registerSessionCommand(program.command("session"), getMessages("en"));
    await program.parseAsync(["node", "penguin", "session", ...argv]);
    return { stdout: outChunks.join(""), stderr: errChunks.join("") };
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
  }
}

describe("CLI /compact [focus] and penguin session compact", () => {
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
      "/compact keep goals",
      "hello world",
      `/compact ${tooLongFocus}`,
      "/compact Retain schema migrations and edge cases",
      "/compact",
      "/exit",
    ]);

    const sessions = [...server.sessions.values()];
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.tasks).toHaveLength(1);
    expect(compactBodies).toEqual([{ focus: "Retain schema migrations and edge cases" }, {}]);
  });

  it("runs `penguin session compact --dry-run --json` against POST /compact/preview without calling POST /compact", async () => {
    const session = server.addSession({ sessionId: "20261202_120000_abcd1234" });
    const previewBodies: Record<string, unknown>[] = [];
    server.compactPreview = (_s, body) => {
      previewBodies.push(body);
      return {
        session_id: session.sessionId,
        project_id: "default_project",
        agent_id: "default_agent",
        model: { provider: "openai", model_id: "gpt-5", context_window: 200_000 },
        session_status: "idle",
        context_tokens: 95_000,
        session_turns: 6,
        resolved_policy: {
          mode: "summarize",
          max_context_length: "auto",
          effective_threshold: 160_000,
          threshold_source: "auto",
        },
        automatic_checkpoint: {
          would_trigger: false,
          reasons: [],
          hooks: [],
          stop_hooks_configured: [],
        },
        manual_compact_plan: {
          eligible: true,
          mode: "summarize",
          stage1_prune: {
            enabled: true,
            estimated_savings_tokens: 12_000,
            would_skip_llm_on_auto: false,
          },
          stage2_summarize: { would_run: true, target_model: "openai/gpt-5" },
          stage3_restore: { recent_files: true, scratchpad_plan: true, background_tasks: true },
        },
        warnings: [],
      };
    };

    const { stdout } = await runSessionCmd([
      "compact",
      "abcd1234",
      "--focus",
      "keep API contracts",
      "--dry-run",
      "--json",
    ]);
    const parsed = JSON.parse(stdout) as Record<string, unknown>;
    expect(parsed.session_id).toBe(session.sessionId);
    expect(previewBodies).toEqual([{ focus: "keep API contracts" }]);
  });

  it("sends whenBusy: 'queue' on live `penguin session compact` and prints queued JSON", async () => {
    const session = server.addSession({ sessionId: "20261202_120000_beef5678" });
    server.compact = "queue";

    const { stdout } = await runSessionCmd([
      "compact",
      "beef5678",
      "--focus",
      "preserve schema",
      "--json",
    ]);
    const parsed = JSON.parse(stdout) as { sessionId: string; queued: boolean };
    expect(parsed).toEqual({ sessionId: session.sessionId, queued: true });
  });
});
