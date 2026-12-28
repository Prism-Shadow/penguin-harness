/**
 * `penguin chat` creates its Session at the first message, never at startup: a chat opened and
 * left writes nothing on the server. Drives the real REPL over a fake stdin against the
 * in-process fake server — the one fake, at the HTTP boundary — feeding each line once the REPL
 * has drawn its prompt.
 *
 * - Starting and leaving — /exit, /quit, the end of the input, Ctrl-C twice on a terminal —
 *   makes no write request at all: no Session, no PATCH, no Task.
 * - The banner names the agent, the Workspace and the model the Session will have (the
 *   Project's default when the chat names none) and says it starts with the first message.
 * - A model that cannot run is said under the banner, before any message, with the `penguin
 *   config` command that fixes it: no default model, a model the Project does not configure, no
 *   API key (and the variable the server would read one from); a key that reaches it, or an
 *   endpoint called without one, says nothing. The first message is then refused in the CLI's
 *   words, the message kept and no Session left.
 * - The first message creates exactly one Session, carrying the flags and the thinking level
 *   held before it; later messages go to the same Session. (A model switched before it: see
 *   chat-switch-model.test.ts.)
 * - /compact and /clear before then say there is no conversation yet; a malformed /goal
 *   creates nothing either.
 * - When creating the Session fails, the message is kept and the next Enter sends it again:
 *   from a pipe as an empty line, on a terminal from the input line it is put back into.
 * - When the server refuses the first message (a goal without its plugin), the Session just
 *   created for it is deleted and the message kept; the next Enter creates a new one with the
 *   same flags and level and sends it there. A refused later message deletes nothing.
 */
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { registerChatCommand } from "../src/commands/chat.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer, type FakeSessionState } from "./fake-server.js";

const t = getMessages("en");

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  vi.stubEnv("FORCE_COLOR", "0");
  vi.stubEnv("TERM", "dumb");
  server = new FakeServer();
  uninstall = server.install();
});
afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Every request that could write: anything but a GET. */
const writes = () => server.requests.filter((r) => r.method !== "GET");
const creates = () =>
  server.requests.filter((r) => r.method === "POST" && r.path.endsWith("/sessions"));
const taskTexts = (s: FakeSessionState): string[] =>
  s.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text);

/**
 * Runs `penguin chat <argv>` over a piped stdin, writing each line once the REPL has drawn its
 * next `> ` prompt; `end` closes the input after the last one, as a pipe that runs dry does.
 */
async function driveChat(
  lines: string[],
  argv: string[] = [],
  opts: { end?: boolean } = {},
): Promise<string> {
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
    if (opts.end) {
      await Promise.race([waitForPrompt(lines.length + 1), done]);
      stdin.end();
    }
    await done;
    return chunks.join("");
  } finally {
    outSpy.mockRestore();
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
  }
}

/** `penguin chat` on a fake terminal: stdin claims a TTY, so it reads keys in raw mode. */
function startTerminalChat() {
  const stdin = new PassThrough() as PassThrough & {
    isTTY: boolean;
    setRawMode: (mode: boolean) => unknown;
  };
  stdin.isTTY = true;
  stdin.setRawMode = () => stdin;
  const realStdin = process.stdin;
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
  let printed = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
  const program = new Command();
  program.exitOverride();
  registerChatCommand(program.command("chat"), t);
  const done = program.parseAsync(["node", "penguin", "chat"]).finally(() => {
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
  });
  return {
    type: (keys: string): void => void stdin.write(keys),
    printed: (): string => printed,
    /** Resolves once `text` is printed after everything printed when this was called. */
    nextPrinted: (text: string): (() => Promise<void>) => {
      const from = printed.length;
      return () => vi.waitFor(() => expect(printed.slice(from)).toContain(text));
    },
    done,
  };
}

describe("starting penguin chat and leaving it", () => {
  const leavings: Array<[string, string[], boolean]> = [
    ["/exit", ["/exit"], false],
    ["/quit", ["/quit"], false],
    ["the end of its input", [], true],
  ];
  for (const [how, lines, end] of leavings) {
    it(`writes nothing on the server when left with ${how}`, async () => {
      await driveChat(lines, [], { end });
      expect(server.sessions.size).toBe(0);
      expect(writes()).toEqual([]);
    });
  }

  it("switches an installed mode on without creating a Session, creates it with the mode, and switches the mode off there", async () => {
    server.plugins.library = [{ name: "discuss", composerMode: true, composerCommand: "outline" }];
    server.plugins.agentHooks.set("default_project/default_agent", ["discuss"]);
    const bare = await driveChat(["/outline", "/exit"]);
    expect(bare).toContain(t.composerModeState("outline", true));
    expect(writes()).toEqual([]);
    await driveChat(["/outline first draft", "second draft", "/outline", "plain", "/exit"]);
    const [session] = [...server.sessions.values()];
    expect(taskTexts(session!)).toEqual(["first draft", "second draft", "plain"]);
    // The Session holds the modes, so the messages name none.
    expect(creates().at(-1)!.body).toMatchObject({ modes: ["discuss"] });
    expect(session!.patches).toEqual([{ modes: [] }]);
    expect(session!.tasks.every((task) => !("promptHooks" in task))).toBe(true);
  });

  it("turns off the mode the new one does not go with and says so, before there is a Session", async () => {
    const mode = (name: string, other: string) => ({
      name,
      composerMode: true as const,
      composerCommand: name,
      composerExcludes: [other],
    });
    server.plugins.library = [mode("loop", "split"), mode("split", "loop")];
    server.plugins.agentHooks.set("default_project/default_agent", ["loop", "split"]);
    const out = await driveChat(["/loop", "/split", "go", "/exit"]);
    expect(out).toContain(t.composerModeState("loop", false));
    expect(creates().at(-1)!.body).toMatchObject({ modes: ["split"] });
  });

  it("goes by the modes the conversation has, whoever switched them on", async () => {
    server.plugins.library = [{ name: "discuss", composerMode: true, composerCommand: "outline" }];
    server.plugins.agentHooks.set("default_project/default_agent", ["discuss"]);
    const held = server.addSession({ modes: ["discuss", "review"] });
    const out = await driveChat(["/outline", "/exit"], ["--resume", held.sessionId]);
    expect(out).toContain(t.composerModeState("outline", false));
    expect(held.modes).toEqual(["review"]);
  });

  it("writes nothing when left with Ctrl-C twice on a terminal", async () => {
    const tty = startTerminalChat();
    await vi.waitFor(() => expect(tty.printed()).toContain("> "));
    const question = tty.nextPrinted(t.confirmExit());
    tty.type("\x03");
    await question();
    tty.type("\x03");
    await tty.done;
    expect(server.sessions.size).toBe(0);
    expect(writes()).toEqual([]);
  });

  it("shows the agent, the Workspace and the model the conversation will have, and that it starts with the first message", async () => {
    const out = await driveChat(["/exit"]);
    expect(out).toContain("Agent: default_agent");
    expect(out).toContain(`Workspace: ${process.cwd()}`);
    // The Project's default model, read from the server, not created there.
    expect(out).toContain("Model: model-default");
    expect(out).toContain(t.chatNewConversation());
  });

  it("names the model it is given", async () => {
    const out = await driveChat(["/exit"], ["--model-id", "m-given", "--provider", "p-given"]);
    expect(out).toContain("Model: m-given");
  });
});

describe("a model that cannot run, said when the chat opens", () => {
  /** The banner's part of the output: everything before the first prompt's hints line. */
  const opening = (out: string) => out.slice(0, out.indexOf(t.chatHints()));
  const deepseekRow = (
    effective: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) => ({
    provider: "deepseek",
    modelId: "deepseek-flash",
    effective: { baseUrlSource: "none", clientTypeSource: "none", ...effective },
    isDefault: true,
    ...extra,
  });

  it("no default model: the commands that list the models and set one, then the CLI's refusal", async () => {
    server.defaultModel = null;
    const out = await driveChat(["hello", "/exit"]);
    expect(out).toContain(`Model: ${t.chatNoDefaultModel()}`);
    expect(opening(out)).toContain(
      t.chatNoticeNoDefaultModel(
        "penguin config model list",
        "penguin config model default --provider <group> --model-id <id>",
      ),
    );
    // The first message cannot create a Session: the CLI's own way out, and the message is kept.
    expect(out).toContain(t.client.noDefaultModel());
    expect(out).toContain(t.chatMessageKept());
    expect(server.sessions.size).toBe(0);
  });

  it("no API key: the command that sets the group's key and the variable the server reads", async () => {
    server.defaultModel = { provider: "deepseek", modelId: "deepseek-flash" };
    server.projectModels = [deepseekRow({ apiKeySource: "none" }, { envKey: "DEEPSEEK_API_KEY" })];
    const out = await driveChat(["hello", "/exit"], ["--project-id", "proj_x"]);
    expect(opening(out)).toContain(
      t.chatNoticeNoKey(
        "deepseek-flash (deepseek)",
        "penguin config model add --provider deepseek --api-key <key> --project-id proj_x",
        "DEEPSEEK_API_KEY",
      ),
    );
    // Refused in the CLI's words, never the Web App's Models page.
    expect(out).toContain(t.client.modelCredentialMissing());
    expect(out).not.toContain("Models page");
    expect(out).toContain(t.chatMessageKept());
    expect(server.sessions.size).toBe(0);
  });

  it("no API key on a model with an endpoint of its own: the command that sets the model's key", async () => {
    server.defaultModel = { provider: "deepseek", modelId: "deepseek-flash" };
    server.projectModels = [
      deepseekRow(
        {
          apiKeySource: "none",
          baseUrlSource: "model",
          baseUrl: "https://proxy.example.invalid/v1",
        },
        { credential: { baseUrl: "https://proxy.example.invalid/v1" } },
      ),
    ];
    const out = await driveChat(["/exit"]);
    expect(opening(out)).toContain(
      t.chatNoticeNoKey(
        "deepseek-flash (deepseek)",
        "penguin config model add --provider deepseek --model-id deepseek-flash --api-key <key>",
        undefined,
      ),
    );
  });

  it("a model the Project does not configure: the command that adds it", async () => {
    const out = await driveChat(["/exit"], ["--model-id", "m-given", "--provider", "p-given"]);
    expect(opening(out)).toContain(
      t.chatNoticeModelNotConfigured(
        "m-given (p-given)",
        "penguin config model list",
        "penguin config model add --provider p-given --model-id m-given",
      ),
    );
  });

  it("a model switched to before the first message is checked the same way", async () => {
    server.projectModels = [
      { ...server.defaultModel!, effective: { apiKeySource: "provider" } },
      deepseekRow({ apiKeySource: "none" }, { isDefault: false }),
    ];
    const out = await driveChat(["/switch-model deepseek deepseek-flash", "/exit"]);
    expect(opening(out)).not.toContain("API key");
    expect(out).toContain(
      t.chatNoticeNoKey(
        "deepseek-flash (deepseek)",
        "penguin config model add --provider deepseek --api-key <key>",
        undefined,
      ),
    );
  });

  it("says nothing when a key reaches the model, or its endpoint is called without one", async () => {
    server.defaultModel = { provider: "deepseek", modelId: "deepseek-flash" };
    server.projectModels = [deepseekRow({ apiKeySource: "env" }, { envKeyMasked: "sk-…abcd" })];
    expect(opening(await driveChat(["/exit"]))).not.toContain("API key");

    // An open vLLM server: its client calls the endpoint with no key.
    server.defaultModel = { provider: "vllm", modelId: "local-model" };
    server.projectProviders = {
      vllm: { baseUrl: "http://127.0.0.1:8000/v1", clientType: "openai-chat-vllm-adapter" },
    };
    server.projectModels = [
      {
        provider: "vllm",
        modelId: "local-model",
        effective: {
          apiKeySource: "none",
          baseUrl: "http://127.0.0.1:8000/v1",
          baseUrlSource: "provider",
          clientType: "openai-chat-vllm-adapter",
          clientTypeSource: "provider",
        },
        isDefault: true,
      },
    ];
    expect(opening(await driveChat(["/exit"]))).not.toContain("API key");
  });
});

describe("the first message", () => {
  it("creates exactly one Session, with the flags and the level held before it; later messages go to it", async () => {
    const out = await driveChat(
      ["/thinking high", "/thinking", "first", "second", "/exit"],
      ["--workspace", "/srv/ws", "--approve", "read-only"],
    );
    expect(out).toContain(t.thinkingHeld("high"));
    expect(out).toContain(t.thinkingCurrent("high"));
    expect(creates()).toHaveLength(1);
    expect(creates()[0]!.body).toMatchObject({
      workspace: path.resolve("/srv/ws"),
      approvalMode: "read-only",
      client: "cli",
    });
    const [only] = [...server.sessions.values()];
    expect(only!.patches).toEqual([{ thinkingLevel: "high" }]);
    expect(taskTexts(only!)).toEqual(["first", "second"]);
  });
});

describe("commands before the first message", () => {
  it("/compact and /clear say there is no conversation yet, and a malformed /goal creates nothing", async () => {
    const out = await driveChat(["/compact", "/clear", "/goal:abc fix it", "/exit"]);
    expect(out.split(t.chatNoConversation()).length - 1).toBe(2);
    expect(out).toContain(t.goalBudgetInvalid("abc"));
    expect(server.sessions.size).toBe(0);
    expect(writes()).toEqual([]);
  });
});

describe("a first message whose Session cannot be created", () => {
  it("is kept: from a pipe, an empty line sends it again", async () => {
    server.failSessionCreates = 1;
    const out = await driveChat(["hello", "", "/exit"]);
    expect(out).toContain("The server is restarting.");
    expect(out).toContain(t.chatMessageKept());
    expect(server.sessions.size).toBe(1);
    expect(taskTexts([...server.sessions.values()][0]!)).toEqual(["hello"]);
  });

  it("is dropped for a line typed instead, which is sent in its place", async () => {
    server.failSessionCreates = 1;
    await driveChat(["hello", "something else", "/exit"]);
    expect(taskTexts([...server.sessions.values()][0]!)).toEqual(["something else"]);
  });

  it("is put back in the input line on a terminal, and Enter sends it", async () => {
    server.failSessionCreates = 1;
    const tty = startTerminalChat();
    await vi.waitFor(() => expect(tty.printed()).toContain("> "));
    const kept = tty.nextPrinted(t.chatMessageKept());
    tty.type("hello\r");
    await kept();
    // The message is printed again after the notice: back in the input line, not yet sent.
    await vi.waitFor(() => {
      const printed = tty.printed();
      expect(printed.slice(printed.lastIndexOf(t.chatMessageKept()))).toContain("hello");
    });
    expect(server.sessions.size).toBe(0);
    const afterTurn = tty.nextPrinted("> ");
    tty.type("\r");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [only] = [...server.sessions.values()];
    await vi.waitFor(() => expect(taskTexts(only!)).toEqual(["hello"]));
    await afterTurn();
    tty.type("/exit\r");
    await tty.done;
  });
});

describe("a first message the server refuses", () => {
  const deletes = () => server.requests.filter((r) => r.method === "DELETE");

  it("deletes the Session it created and keeps the message; the next Enter starts over with the same settings", async () => {
    server.refuseTasks = ["goal_plugin_not_installed"];
    const out = await driveChat(
      ["/thinking high", "/goal fix it", "", "/exit"],
      ["--workspace", "/srv/ws", "--approve", "read-only"],
    );
    expect(out).toContain("Refused: goal_plugin_not_installed.");
    expect(out).toContain(t.chatMessageKept());
    // The refused Session is gone, not left as an empty conversation.
    const [first, second] = creates();
    expect(deletes()).toHaveLength(1);
    expect(server.sessions.size).toBe(1);
    // The second create carries what the first did, and its own level pin.
    expect(second!.body).toEqual(first!.body);
    const [only] = [...server.sessions.values()];
    expect(only!.patches).toEqual([{ thinkingLevel: "high" }]);
    expect(only!.tasks).toEqual([
      { input: [{ type: "text", text: "fix it" }], goal: { budget: -1 } },
    ]);
  });

  it("deletes nothing when a later message is refused", async () => {
    // The first task goes through and arms a refusal for the next: by then the Session ran.
    server.onTask = () => {
      server.refuseTasks = ["goal_plugin_not_installed"];
      return [];
    };
    const out = await driveChat(["first", "/goal fix it", "/exit"]);
    expect(out).toContain("Refused: goal_plugin_not_installed.");
    expect(deletes()).toEqual([]);
    expect(server.sessions.size).toBe(1);
    expect(out).not.toContain(t.chatMessageKept());
  });
});
