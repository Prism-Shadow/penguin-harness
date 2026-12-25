/**
 * chat `/switch-model`: switches the Session's model in place over the server API. Drives
 * the real REPL over a fake stdin against the in-process fake server (same harness as
 * chat-clear.test.ts and chat-thinking.test.ts). The fake answers the contract's three
 * shapes — 202 streaming an ordinary manual compaction pair and then the switch's
 * `session_update` (followed, when no summary could be had, by the Trace handoff naming the
 * Session's file), 200 carrying the Session back for one that never ran, and 409 with a code
 * per refusal. The REPL renders the compaction like any other and learns the new model from
 * the Session it re-reads. Before the first message there is no Session to switch: the chat
 * holds the model for the Session that message creates.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import {
  buildModelSwitchMessage,
  compactionBegin,
  compactionEnd,
  sessionUpdate,
  userText,
} from "@prismshadow/penguin-core";
import { registerChatCommand } from "../src/commands/chat.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import type { FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");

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

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

/** Runs `penguin chat <argv>` end to end over a PassThrough stdin, feeding each line at the prompt (same driver as chat-clear.test.ts); returns stdout without colors. */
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
    registerChatCommand(program.command("chat"), t);
    const done = program.parseAsync(["node", "penguin", "chat", ...argv]);
    for (let i = 0; i < lines.length; i++) {
      await Promise.race([waitForPrompt(i + 1), done]);
      stdin.write(`${lines[i]}\n`);
    }
    await done;
    return stripAnsi(chunks.join(""));
  } finally {
    outSpy.mockRestore();
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
  }
}

const CURRENT = "model-default (prov-default)";
const TARGET = "anthropic/claude-opus-5 (openrouter)";
const SWITCH_LINE = "/switch-model openrouter anthropic/claude-opus-5";

/** The requests one session received, as `METHOD /path` strings, in order. */
function requestLog(sessionId: string): string[] {
  return server.requests
    .filter((r) => r.path.startsWith(`/api/sessions/${sessionId}`))
    .map((r) => `${r.method} ${r.path.slice(`/api/sessions/${sessionId}`.length) || "/"}`);
}

/** The Trace file the fake's handoff names. */
const TRACE_FILE = "/data/traces/2026-10-29/session_001.jsonl";

/**
 * A 202 switch, streamed as core streams it. `summary`: a plain manual pair, then the switch's
 * main-session `session_update` naming the target. `handoff`: no summary could be had, so the
 * compaction still completes but carries the error pair, and the `session_update` is followed
 * by the Trace handoff naming this Session's file. `fatal`: the
 * target's context could not be opened, so the compaction ends `fatal` and nothing follows.
 * `aborted`: stopped, nothing follows. The fake moves the Session's model only when a new
 * context was opened (`summary`, `handoff`).
 */
function streamedSwitch(
  outcome: "summary" | "handoff" | "fatal" | "aborted",
  errorMessage?: string,
) {
  return (session: FakeSessionState, target: { provider: string; modelId: string }) => {
    const completed = outcome === "summary" || outcome === "handoff";
    return {
      completed,
      messages: [
        compactionBegin({ reason: "manual", mode: "summarize", context: 5000, turns: 2 }),
        compactionEnd({
          reason: "manual",
          mode: "summarize",
          status: completed ? "completed" : outcome,
          ...(outcome === "handoff" ? { errorCode: "rejected" as const } : {}),
          ...(errorMessage !== undefined ? { errorMessage } : {}),
        }),
        ...(completed
          ? [sessionUpdate({ provider: target.provider, model_id: target.modelId })]
          : []),
        ...(outcome === "handoff"
          ? [
              userText(
                buildModelSwitchMessage({ sessionId: session.sessionId, tracePath: TRACE_FILE }),
              ),
            ]
          : []),
      ],
    };
  };
}

describe("chat /switch-model: parsing and display (no request)", () => {
  it("bare /switch-model shows the current model and usage; bad arity prints the usage error", async () => {
    const out = await driveChat(["/switch-model", "/switch-model openrouter", "/exit"]);
    expect(out).toContain(t.switchModelCurrent(CURRENT));
    expect(out).toContain(t.error(t.switchModelUsage()));
    expect(server.requests.some((r) => r.path.endsWith("/switch-model"))).toBe(false);
  });

  it("the hints line teaches /switch-model", async () => {
    const out = await driveChat(["/exit"]);
    expect(out).toContain("/switch-model <provider> <model_id>");
  });
});

describe("chat /switch-model: 202 streams the switch", () => {
  it("completed: renders the switch, refreshes the Session and runs later turns on the new model", async () => {
    server.switchModel = streamedSwitch("summary");
    const out = await driveChat([
      "hello",
      SWITCH_LINE,
      "/switch-model",
      "/clear",
      "after the clear",
      "/exit",
    ]);

    const [first, replacement] = [...server.sessions.values()];
    // The POST carried the pair as the API spells it.
    const post = server.requests.find((r) => r.path.endsWith("/switch-model"));
    expect(post?.method).toBe("POST");
    expect(post?.body).toEqual({ provider: "openrouter", modelId: "anthropic/claude-opus-5" });
    // The compaction renders as any manual compaction does, then the model line — from the
    // Session re-read after the stream, not from anything the stream says.
    const start = out.indexOf(t.compactionStart("summarize", "manual"));
    const stop = out.indexOf(t.compactionStop("summarize", "completed"));
    const done = out.indexOf(t.switchModelDone(CURRENT, TARGET));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(stop).toBeGreaterThan(start);
    expect(done).toBeGreaterThan(stop);
    // The Session was re-read after the switch, and the local copy follows it: bare
    // /switch-model shows the new model and /clear carries it to the replacement Session.
    const log = requestLog(first!.sessionId);
    expect(log.slice(log.indexOf("POST /switch-model"))).toContain("GET /");
    expect(out).toContain(t.switchModelCurrent(TARGET));
    expect(replacement!.provider).toBe("openrouter");
    expect(replacement!.modelId).toBe("anthropic/claude-opus-5");
  });

  it("a summary the provider refused hands over by Trace path: the completion line with its reason and what to correct, the line naming the file, then the model line", async () => {
    server.switchModel = streamedSwitch("handoff", "the summary does not fit");
    const out = await driveChat(["hello", SWITCH_LINE, "/switch-model", "/exit"]);
    const completed = out.indexOf(
      t.compactionStop("summarize", "completed", undefined, "the summary does not fit", {
        room: true,
      }),
    );
    const handover = out.indexOf(t.switchModelHandedOver(TRACE_FILE));
    const done = out.indexOf(t.switchModelDone(CURRENT, TARGET));
    expect(completed).toBeGreaterThanOrEqual(0);
    expect(handover).toBeGreaterThan(completed);
    expect(done).toBeGreaterThan(handover);
    expect(out).toContain(t.switchModelCurrent(TARGET));
  });

  it("a chat that resumed a Session and sent nothing yet still reads the handoff as the switch's, not as a Prompt", async () => {
    // No session_meta reaches the live view before the switch: it streams its session_update
    // and the handoff, and the next context's meta waits for the next message.
    const existing = server.addSession();
    server.switchModel = streamedSwitch("handoff", "the summary does not fit");
    const out = await driveChat([SWITCH_LINE, "/exit"], ["--resume", existing.sessionId]);
    expect(out).toContain(t.switchModelHandedOver(TRACE_FILE));
    expect(out).not.toContain("> [model_switch_from]");
    expect(out).toContain(t.switchModelDone(CURRENT, TARGET));
  });

  it("a switch whose new context cannot be opened prints the failed line and keeps the model", async () => {
    server.switchModel = streamedSwitch("fatal", "the target's configuration could not be read");
    const out = await driveChat(["hello", SWITCH_LINE, "/switch-model", "/exit"]);
    expect(out).toContain(
      t.compactionStop(
        "summarize",
        "fatal",
        undefined,
        "the target's configuration could not be read",
      ),
    );
    expect(out).not.toContain(t.switchModelHandedOver(TRACE_FILE));
    expect(out).not.toContain(t.switchModelDone(CURRENT, TARGET));
    expect(out).toContain(t.switchModelCurrent(CURRENT));
  });

  it("a stopped switch prints no model line, and the Session stays on its model", async () => {
    server.switchModel = streamedSwitch("aborted");
    const out = await driveChat(["hello", SWITCH_LINE, "/switch-model", "/exit"]);
    expect(out).not.toContain(t.switchModelDone(CURRENT, TARGET));
    expect(out).not.toContain(t.switchModelHandedOver(TRACE_FILE));
    expect(out).toContain(t.switchModelCurrent(CURRENT));
  });
});

describe("chat /switch-model: a 200 carries the switched Session back inline", () => {
  it("prints the model line without watching a stream; the Session is the one the response carries", async () => {
    server.switchModel = "inline";
    const out = await driveChat(["hello", SWITCH_LINE, "/switch-model", "/exit"]);
    expect(out).toContain(t.switchModelDone(CURRENT, TARGET));
    expect(out).not.toContain("[compaction]");
    expect(out).toContain(t.switchModelCurrent(TARGET));
    const session = [...server.sessions.values()][0]!;
    const log = requestLog(session.sessionId);
    // The response is the refresh: nothing is read again.
    expect(log.slice(log.indexOf("POST /switch-model"))).not.toContain("GET /");
  });

  it("follows the id the response carries: a Session the server rebuilt answers to a new one from here on", async () => {
    server.switchModel = "inline-rebuilt";
    const out = await driveChat(["hello", SWITCH_LINE, "again", "/exit"]);
    expect(out).toContain(t.switchModelDone(CURRENT, TARGET));
    const [rebuilt] = [...server.sessions.values()];
    // The next turn went to the id that answers now, on the model switched to.
    expect(requestLog(rebuilt!.sessionId)).toContain("POST /tasks");
    expect(rebuilt!.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text)).toEqual([
      "hello",
      "again",
    ]);
    expect(rebuilt!.modelId).toBe("anthropic/claude-opus-5");
  });
});

describe("chat /switch-model before the first message", () => {
  it("holds the model for the Session the first message creates: no switch request, the create names it", async () => {
    const out = await driveChat([SWITCH_LINE, "/switch-model", "hello", "/exit"]);
    expect(out).toContain(t.switchModelHeld(TARGET));
    // Bare /switch-model shows what the conversation will start on.
    expect(out).toContain(t.switchModelCurrent(TARGET));
    expect(server.requests.some((r) => r.path.endsWith("/switch-model"))).toBe(false);
    const creates = server.requests.filter(
      (r) => r.method === "POST" && r.path.endsWith("/sessions"),
    );
    expect(creates).toHaveLength(1);
    expect(creates[0]!.body).toMatchObject({
      provider: "openrouter",
      modelId: "anthropic/claude-opus-5",
    });
    const [only] = [...server.sessions.values()];
    expect(only!.modelId).toBe("anthropic/claude-opus-5");
  });
});

describe("chat /switch-model: 409 refusals print one localized line each", () => {
  const cases: Array<[string, string]> = [
    ["task_in_progress", t.switchModelBusy()],
    ["compacting", t.switchModelBusy()],
    ["same_model", t.switchModelSame(TARGET)],
    [
      "model_not_configured",
      t.switchModelNotConfigured(
        TARGET,
        "penguin config model list",
        "penguin config model add --provider openrouter --model-id anthropic/claude-opus-5",
      ),
    ],
    ["model_unavailable", t.switchModelUnavailable(TARGET, "Refused: model_unavailable.")],
  ];
  for (const [code, line] of cases) {
    it(code, async () => {
      server.switchModel = { refuse: code };
      const out = await driveChat(["hello", SWITCH_LINE, "/switch-model", "/exit"]);
      expect(out).toContain(`${line}\n`);
      expect(out).not.toContain(t.switchModelDone(CURRENT, TARGET));
      // Still on the original model; no refresh was needed.
      expect(out).toContain(t.switchModelCurrent(CURRENT));
      const session = [...server.sessions.values()][0]!;
      expect(requestLog(session.sessionId)).not.toContain("GET /");
    });
  }

  it("an unknown 409 code prints the server's error", async () => {
    server.switchModel = { refuse: "something_new" };
    const out = await driveChat(["hello", SWITCH_LINE, "/exit"]);
    expect(out).toContain(
      t.error(t.client.httpError(409, "something_new", "Refused: something_new.")),
    );
  });
});

describe("chat --resume with model flags", () => {
  it("is still rejected, pointing at /switch-model inside the chat", async () => {
    const existing = server.addSession();
    const prevExitCode = process.exitCode;
    try {
      const out = await driveChat(
        [],
        ["--resume", existing.sessionId, "--provider", "openrouter", "--model-id", "x"],
      );
      expect(out).toContain(t.error(t.resumeNoOverride()));
      expect(t.resumeNoOverride()).toContain("/switch-model");
      expect(process.exitCode).toBe(1);
      expect(server.requests).toHaveLength(0);
    } finally {
      process.exitCode = prevExitCode;
    }
  });

  it("renders a resumed history's in-place Trace handoff as the switch line even without leading session_meta", async () => {
    const sid = "session-2026-08-25-11-00-00-beef0001";
    const existing = server.addSession({ sessionId: sid });
    server.history = [userText(buildModelSwitchMessage({ sessionId: sid, tracePath: TRACE_FILE }))];
    const out = await driveChat(["/exit"], ["--resume", existing.sessionId]);
    expect(out).toContain(t.switchModelHandedOver(TRACE_FILE));
    expect(out).not.toContain("> [model_switch_from]");
  });
});
