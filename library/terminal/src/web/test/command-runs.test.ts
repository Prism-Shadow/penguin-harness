/**
 * A command a reader runs from a reply (command-runs.ts), against a stand-in server.
 *
 * - Nothing starts without the reader's click: not a look, not a start out of nowhere.
 * - It starts once, with the very text, where the conversation is: on its machine when it has one.
 * - What he finds again after a reload is the one he started; an ended one shows its end and never
 *   runs again.
 * - A lost connection shows the screen anew; a server that no longer knows it says "lost".
 * - A refusal is said in words, also by a machine too old for it.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { S } from "@prismshadow/penguin-web/internal";
import type { ReplyTerminalEnd } from "@prismshadow/penguin-web-plugin";
import { commandRuns } from "../command-runs";
import type { SocketHandlers } from "../terminal-connection";
import { TerminalOpcode, decodeFrame, encodeFrame } from "../terminal-frames";

const sockets: { url: string; sent: string[]; handlers: SocketHandlers }[] = [];
vi.mock("../terminal-stream", () => ({
  openTerminalStream: (url: string, handlers: SocketHandlers) => {
    const socket = { url, sent: [] as string[], handlers };
    sockets.push(socket);
    return {
      send: (bytes: Uint8Array) =>
        socket.sent.push(decodeFrame(bytes.buffer as ArrayBuffer)?.text ?? ""),
      close: () => {},
    };
  },
}));

const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
let answer: (method: string, path: string) => { status: number; body?: unknown };
let clicked: boolean;

const terminal = (exit: unknown = null) => ({
  id: "t1",
  alive: exit === null,
  exit,
  command: "gh auth login",
});

beforeEach(() => {
  sockets.length = 0;
  calls.length = 0;
  clicked = true;
  answer = () => ({ status: 201, body: terminal() });
  vi.stubGlobal("navigator", {
    userActivation: {
      get isActive() {
        return clicked;
      },
    },
  });
  vi.stubGlobal("location", { protocol: "https:", host: "app.test", origin: "https://app.test" });
  vi.stubGlobal("fetch", (url: string | URL, init?: RequestInit) => {
    const { pathname, search } = new URL(String(url), "https://app.test");
    const method = init?.method ?? "GET";
    calls.push({
      method,
      path: pathname + search,
      ...(init?.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {}),
    });
    const { status, body } = answer(method, pathname);
    return Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), { status }),
    );
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function reader(machineId: string | null = null) {
  const shown: string[] = [];
  const ends: ReplyTerminalEnd[] = [];
  return {
    shown,
    ends,
    on: {
      output: (data: string) => void shown.push(data),
      end: (end: ReplyTerminalEnd) => void ends.push(end),
    },
    terminal: commandRuns({
      sessionId: "s1",
      machineId,
      userId: "ada",
      place: "~/site",
      replyKey: "r1",
    }),
  };
}
const AT = { key: "0", columns: 90, rows: 14 };
const frame = (opcode: TerminalOpcode, text: string) =>
  encodeFrame(opcode, text).buffer as ArrayBuffer;
const exit = (exitCode: number, signal: number | null = null) =>
  frame(TerminalOpcode.Exit, JSON.stringify({ exitCode, signal }));

it("starts nothing unless the reader has just clicked", async () => {
  clicked = false;
  const { terminal, on } = reader();
  await expect(terminal.start("gh auth login", AT, on)).rejects.toThrow(
    S.terminal.commandNeedsClick,
  );
  answer = () => ({ status: 200, body: { terminal: null, screen: false } });
  expect(await terminal.find("0", on)).toBeNull();
  expect(calls.map(({ method }) => method)).toEqual(["GET"]);
});

it("starts the very command where the conversation is, and carries keys, output and the end", async () => {
  const { terminal, on, shown, ends } = reader("box");
  const run = await terminal.start("gh auth login", AT, on);
  expect(calls).toEqual([
    {
      method: "POST",
      path: "/server/box/api/terminals/commands",
      body: { sessionId: "s1", key: "r1#0", command: "gh auth login", cols: 90, rows: 14 },
    },
  ]);
  expect(run.command).toBe("gh auth login");
  await vi.waitFor(() => expect(sockets).toHaveLength(1));
  const { handlers, sent } = sockets[0]!;
  run.write("y");
  handlers.onOpen();
  handlers.onMessage(frame(TerminalOpcode.Restore, "screen"));
  handlers.onMessage(frame(TerminalOpcode.Output, "Code: 1234"));
  expect(shown).toEqual(["screen", "Code: 1234"]);
  expect(sent.join("")).toContain("y");
  handlers.onMessage(exit(0));
  handlers.onClose();
  expect(ends).toEqual([{ reason: "exit", code: 0 }]);
});

it("finds after a reload what he started, and shows an ended one without running it again", async () => {
  const { terminal, on, ends } = reader();
  answer = () => ({ status: 200, body: { terminal: terminalEnded(3), screen: false } });
  const run = await terminal.find("0", on);
  expect(run?.command).toBe("gh auth login");
  await vi.waitFor(() => expect(ends).toEqual([{ reason: "exit", code: 3 }]));
  expect(sockets).toHaveLength(0);
  expect(calls.every(({ method }) => method === "GET")).toBe(true);
});
const terminalEnded = (exitCode: number, signal: number | null = null) =>
  terminal({ exitCode, signal, endedAt: 0, lastOutputLines: [] });

it("tells a stopped command from one that ended by itself", async () => {
  const { terminal, on, ends } = reader();
  const run = await terminal.start("sleep 60", AT, on);
  await vi.waitFor(() => expect(sockets).toHaveLength(1));
  run.stop();
  expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/api/terminals/t1" });
  sockets[0]!.handlers.onOpen();
  sockets[0]!.handlers.onMessage(exit(0, 1));
  expect(ends).toEqual([{ reason: "stopped", code: null }]);
});

it("comes back after a lost connection, and says lost when the server knows it no more", async () => {
  vi.useFakeTimers();
  const { terminal, on, shown, ends } = reader();
  await terminal.start("sleep 60", AT, on);
  await vi.advanceTimersByTimeAsync(0);
  answer = () => ({ status: 200, body: terminal200 });
  sockets[0]!.handlers.onOpen();
  sockets[0]!.handlers.onMessage(frame(TerminalOpcode.Restore, "before"));
  sockets[0]!.handlers.onClose();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(sockets).toHaveLength(2);
  sockets[1]!.handlers.onOpen();
  sockets[1]!.handlers.onMessage(frame(TerminalOpcode.Restore, "after"));
  expect(shown).toEqual(["before", "after"]);
  expect(ends).toEqual([]);

  answer = (_, path) =>
    path.endsWith("/commands")
      ? { status: 200, body: { terminal: null, screen: false } }
      : { status: 404, body: { error: { code: "terminal_not_found", message: "gone" } } };
  sockets[1]!.handlers.onClose();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(ends).toEqual([{ reason: "lost", code: null }]);
});
const terminal200 = terminal();

it("says a refusal in words", async () => {
  const { terminal, on } = reader("box");
  answer = () => ({ status: 409, body: { error: { code: "session_archived", message: "x" } } });
  await expect(terminal.start("ls", AT, on)).rejects.toThrow(S.errors.byCode.session_archived);
  answer = () => ({ status: 404 });
  await expect(terminal.start("ls", AT, on)).rejects.toThrow(S.terminal.commandsUnsupported);
});
