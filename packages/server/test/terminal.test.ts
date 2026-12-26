/**
 * Terminal tests: the pure pieces (restore rendering, mode tracking, size ownership, output
 * coalescing) plus one end-to-end pass over the HTTP control plane with a real pty.
 *
 * The restore tests are where the value is — they encode the promise that a reattaching
 * client can rebuild the exact screen, which is what a browser refresh depends on.
 * Wrapped URLs must still reflow separately from the next command, even when a wide glyph
 * starts a continuation or a TUI erased some of the cells. At the right margin the next
 * live byte must wrap exactly as it would on the original terminal.
 *
 * The control plane also promises that each shell is filed under the conversation that
 * opened it (`sessionId`, null for none), which only its own user can change, through PATCH:
 * that label is what keeps one conversation's terminals out of another's dock.
 */
import { sessionRow } from "./fixtures/session.js";
import { describe, expect, it, vi, afterEach } from "vitest";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import xterm from "@xterm/headless";
import { createTestApp, loginAdmin, apiClient, makeTempRoot, removeTempRoot } from "./helpers.js";
import { TerminalManager, MAX_TERMINALS_PER_USER } from "../src/terminal/manager.js";
import { expandHomePath } from "@prismshadow/penguin-library-terminal/session";
import { repairSpawnHelpers } from "@prismshadow/penguin-library-terminal/spawn-helper";
import { TerminalInputModeTracker } from "@prismshadow/penguin-library-terminal/input-mode";
import { TerminalOutputCoalescer } from "@prismshadow/penguin-library-terminal/output-coalescer";
import {
  MAX_COALESCE_WINDOW_MS,
  MAX_HIGH_WATER_BYTES,
  MIN_COALESCE_WINDOW_MS,
  MIN_HIGH_WATER_BYTES,
  RoundTripEstimator,
  SocketDrainMeter,
  coalesceWindowFor,
} from "@prismshadow/penguin-library-terminal/link-quality";
import {
  applyTerminalSize,
  releaseTerminalSize,
} from "@prismshadow/penguin-library-terminal/size-ownership";
import { captureLines, renderRestoreAnsi } from "@prismshadow/penguin-library-terminal/snapshot";
import { resolveKeys } from "@prismshadow/penguin-library-terminal/routes";
import {
  TerminalStreamOpcode,
  decodeTerminalFrame,
  encodeTerminalFrame,
  parseResizePayload,
} from "@prismshadow/penguin-library-terminal/frames";

const { Terminal } = xterm;

/** Real ptys only on POSIX — see terminal-stream.test.ts for the Windows CI rationale. */
const describePty = describe.skipIf(process.platform === "win32");

/** A headless terminal fed with `input`, standing in for one whose pty produced it. */
function terminalWith(input: string, cols = 40, rows = 6) {
  const terminal = new Terminal({ cols, rows, scrollback: 100, allowProposedApi: true });
  terminal.write(input);
  return terminal;
}

/** Replays an ANSI stream into a fresh terminal — i.e. does what an attaching client does. */
async function replay(ansi: string, cols = 40, rows = 6): Promise<string[]> {
  const terminal = new Terminal({ cols, rows, scrollback: 100, allowProposedApi: true });
  // xterm parses writes asynchronously; read only once the parser has drained.
  await new Promise<void>((resolve) => terminal.write(ansi, resolve));
  return captureLines(terminal).lines;
}

function flush(terminal: xterm.Terminal): Promise<void> {
  return new Promise((resolve) => terminal.write("", resolve));
}

describe("restore rendering", () => {
  it("replays into an identical screen", async () => {
    const source = terminalWith("first line\r\nsecond line\r\n$ ");
    await flush(source);

    const restored = await replay(renderRestoreAnsi(source));

    expect(restored).toEqual(captureLines(source).lines);
    expect(restored[0]).toBe("first line");
    expect(restored[2]).toBe("$ ");
  });

  it("reflows a restored URL across soft wraps and keeps the next command on its own line", async () => {
    const url = "https://example.com/projects/terminal/pull/42";
    const source = terminalWith(url + "\r\n$ pwd", 12);
    await flush(source);
    const target = terminalWith(renderRestoreAnsi(source), 12);
    await flush(target);

    target.resize(64, 6);
    expect(captureLines(target).lines.slice(0, 2)).toEqual([url, "$ pwd"]);
  });

  it("preserves an early wrap before a wide character without appending spaces", async () => {
    const source = terminalWith("1234567\x1b[34m界x\x1b[0m", 8);
    await flush(source);
    const target = terminalWith(renderRestoreAnsi(source), 8);
    await flush(target);

    expect(target.buffer.active.getLine(1)?.isWrapped).toBe(true);
    expect(captureLines(target).lines.slice(0, 2)).toEqual(["1234567", "界x"]);
  });

  it("keeps edited and empty continuation rows in place on a resync with autowrap disabled", async () => {
    // A TUI clears one continuation, erases the tail of the next, then disables autowrap.
    const source = terminalWith(
      "12345678abcdefghABCDEFGHij\x1b[2;1H\x1b[8X\x1b[3;5H\x1b[K\x1b[4;3H\x1b[?7l",
      8,
    );
    await flush(source);
    const target = terminalWith(
      "\x1b[?7l" + renderRestoreAnsi(source, { inputModePreamble: "\x1b[?7l" }),
      8,
    );
    await flush(target);

    expect(captureLines(target).lines.slice(0, 4)).toEqual(["12345678", "", "ABCD", "ij"]);
    expect([1, 2, 3].map((y) => target.buffer.active.getLine(y)?.isWrapped)).toEqual([
      true,
      true,
      true,
    ]);
    expect(target.modes.wraparoundMode).toBe(false);
  });

  it.each(["12345678", "123456界"])(
    "wraps subsequent live output after an exact-width line (%s)",
    async (line) => {
      const source = terminalWith(line, 8);
      await flush(source);
      const target = terminalWith(renderRestoreAnsi(source), 8);
      await flush(target);

      target.write("!");
      await flush(target);
      expect(captureLines(target).lines.slice(0, 2)).toEqual([line, "!"]);
      expect(target.buffer.active.getLine(1)?.isWrapped).toBe(true);
    },
  );

  it("keeps colours and attributes", async () => {
    const source = terminalWith("\x1b[1;32mgreen bold\x1b[0m plain \x1b[41mred bg\x1b[0m");
    await flush(source);

    const ansi = renderRestoreAnsi(source);

    // Colours survive as SGR runs, not as plain text.
    expect(ansi).toMatch(/\x1b\[0;1;38;5;\d+m/);
    expect(ansi).toMatch(/48;5;\d+m/);
    expect((await replay(ansi))[0]).toBe("green bold plain red bg");
  });

  it("restores the cursor position, not just the text", async () => {
    // Three lines of output, then the cursor parked mid-line on row 2.
    const source = terminalWith("aaa\r\nbbb\r\nccc");
    source.write("\x1b[2;2H");
    await flush(source);

    const target = new Terminal({ cols: 40, rows: 6, allowProposedApi: true });
    target.write(renderRestoreAnsi(source));
    await flush(target);

    expect(target.buffer.active.cursorY).toBe(source.buffer.active.cursorY);
    expect(target.buffer.active.cursorX).toBe(source.buffer.active.cursorX);
  });

  it("carries scrollback so the reattached client can scroll back", async () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line-${i}`).join("\r\n");
    const source = terminalWith(lines);
    await flush(source);

    const restored = await replay(renderRestoreAnsi(source, { scrollbackLines: 50 }));

    expect(restored).toContain("line-0");
    expect(restored.at(-1)).toBe("line-19");
  });

  it("caps scrollback when asked to", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line-${i}`).join("\r\n");
    const source = terminalWith(lines);
    await flush(source);

    const restored = await replay(renderRestoreAnsi(source, { scrollbackLines: 3 }));

    expect(restored).not.toContain("line-0");
    expect(restored.at(-1)).toBe("line-29");
  });

  it("re-enters the alternate buffer for a full-screen program", async () => {
    const source = terminalWith("shell scrollback\r\n\x1b[?1049h\x1b[Hfull screen app");
    await flush(source);

    const ansi = renderRestoreAnsi(source);

    expect(ansi).toContain("\x1b[?1049h");
    expect((await replay(ansi))[0]).toBe("full screen app");
    // The alternate buffer has no scrollback of its own; the shell's is not mixed in.
    expect(await replay(ansi)).not.toContain("shell scrollback");
  });

  it("does not stack two screens when a client reattaches twice", async () => {
    const source = terminalWith("only once\r\n$ ");
    await flush(source);

    const ansi = renderRestoreAnsi(source);
    const twice = (await replay(ansi + ansi)).filter((line) => line === "only once");

    expect(twice).toHaveLength(1);
  });
});

describe("input mode tracker", () => {
  it("replays modes the program turned on", () => {
    const tracker = new TerminalInputModeTracker();
    tracker.feed("\x1b[?2004h\x1b[?1h");

    const preamble = tracker.preamble();

    expect(preamble).toContain("2004");
    expect(preamble).toContain("1;"); // application cursor keys, alongside bracketed paste
    expect(preamble.endsWith("h")).toBe(true);
  });

  it("replays modes the program turned off", () => {
    const tracker = new TerminalInputModeTracker();
    tracker.feed("\x1b[?25l"); // hidden cursor

    expect(tracker.preamble()).toBe("\x1b[?25l");
  });

  it("emits nothing when everything is at its default", () => {
    const tracker = new TerminalInputModeTracker();
    tracker.feed("plain output\r\n\x1b[1;32mcoloured\x1b[0m");

    expect(tracker.preamble()).toBe("");
  });

  it("handles a sequence split across two pty chunks", () => {
    const tracker = new TerminalInputModeTracker();
    tracker.feed("output\x1b[?20");
    tracker.feed("04h");

    expect(tracker.isEnabled(2004)).toBe(true);
  });

  it("tracks the last transition when a mode flips repeatedly", () => {
    const tracker = new TerminalInputModeTracker();
    tracker.feed("\x1b[?1049h\x1b[?1049l\x1b[?1000h\x1b[?1000l");

    expect(tracker.preamble()).toBe("");
  });
});

describe("size ownership", () => {
  const initial = { ownerId: null, cols: 80, rows: 24 };

  it("gives ownership to a claim", () => {
    const decision = applyTerminalSize(initial, {
      connectionId: "a",
      cols: 100,
      rows: 30,
      intent: "claim",
    });

    expect(decision.apply).toBe(true);
    expect(decision.state.ownerId).toBe("a");
  });

  it("transfers ownership on a claim even when the size is unchanged", () => {
    const owned = { ownerId: "a", cols: 80, rows: 24 };

    const decision = applyTerminalSize(owned, {
      connectionId: "b",
      cols: 80,
      rows: 24,
      intent: "claim",
    });

    expect(decision.state.ownerId).toBe("b");
    expect(decision.apply).toBe(false); // nothing to resize, but the owner moved
  });

  it("ignores an update from a connection that does not own the size", () => {
    const owned = { ownerId: "a", cols: 80, rows: 24 };

    const decision = applyTerminalSize(owned, {
      connectionId: "background-tab",
      cols: 40,
      rows: 10,
      intent: "update",
    });

    expect(decision.apply).toBe(false);
    expect(decision.state).toEqual(owned);
  });

  it("releases ownership only for the owning connection", () => {
    const owned = { ownerId: "a", cols: 80, rows: 24 };

    expect(releaseTerminalSize(owned, "b").ownerId).toBe("a");
    expect(releaseTerminalSize(owned, "a").ownerId).toBe(null);
  });
});

describe("output coalescer", () => {
  afterEach(() => vi.useRealTimers());

  it("flushes the first chunk immediately", () => {
    vi.useFakeTimers();
    const flushed: string[] = [];
    const coalescer = new TerminalOutputCoalescer((data) => flushed.push(data), 5);

    coalescer.push("a");

    expect(flushed).toEqual(["a"]); // no timer advance: a keystroke echo pays nothing
  });

  it("merges a burst into one flush", () => {
    vi.useFakeTimers();
    const flushed: string[] = [];
    const coalescer = new TerminalOutputCoalescer((data) => flushed.push(data), 5);

    coalescer.push("a");
    coalescer.push("b");
    coalescer.push("c");
    vi.advanceTimersByTime(5);

    expect(flushed).toEqual(["a", "bc"]);
  });

  it("reads its window per burst, so a link that slows down widens it", () => {
    vi.useFakeTimers();
    const flushed: string[] = [];
    let window = 5;
    const coalescer = new TerminalOutputCoalescer(
      (data) => flushed.push(data),
      () => window,
    );

    coalescer.push("a"); // leading edge
    window = 40; // the round trip grew between bursts
    coalescer.push("b");
    vi.advanceTimersByTime(5);
    expect(flushed).toEqual(["a"]); // still merging: the window is 40ms now
    vi.advanceTimersByTime(35);

    expect(flushed).toEqual(["a", "b"]);
  });

  it("flushes pending output on demand so ordering is preserved", () => {
    vi.useFakeTimers();
    const flushed: string[] = [];
    const coalescer = new TerminalOutputCoalescer((data) => flushed.push(data), 5);

    coalescer.push("a");
    coalescer.push("b");
    coalescer.flush();

    expect(flushed).toEqual(["a", "b"]);
  });
});

describe("link quality", () => {
  it("keeps the LAN window until a round trip is measured", () => {
    expect(coalesceWindowFor(null)).toBe(MIN_COALESCE_WINDOW_MS);
    expect(coalesceWindowFor(8)).toBe(MIN_COALESCE_WINDOW_MS);
  });

  it("widens the window with the round trip, up to the ceiling", () => {
    expect(coalesceWindowFor(80)).toBe(20);
    expect(coalesceWindowFor(200)).toBe(50);
    expect(coalesceWindowFor(2000)).toBe(MAX_COALESCE_WINDOW_MS);
  });

  it("smooths the round trip so one stalled reply cannot swing the window", () => {
    const rtt = new RoundTripEstimator();
    rtt.sample(200);
    rtt.sample(2000); // one reply behind a garbage-collecting tab

    expect(rtt.roundTripMs).toBeLessThan(700);
    expect(rtt.windowMs()).toBeLessThanOrEqual(MAX_COALESCE_WINDOW_MS);
  });

  it("ignores a round trip a clock change made negative", () => {
    const rtt = new RoundTripEstimator();
    rtt.sample(-5);

    expect(rtt.roundTripMs).toBeNull();
  });

  it("allows the full byte budget while the stream never waits on the socket", () => {
    let now = 0;
    const meter = new SocketDrainMeter(() => now);
    for (let i = 0; i < 10; i++) {
      now += 300;
      meter.note(1000, 0); // delivered, with nothing waiting behind it
    }

    expect(meter.bytesPerSecond).toBeNull();
    expect(meter.highWaterBytes()).toBe(MAX_HIGH_WATER_BYTES);
  });

  it("turns a slow delivery rate into a smaller allowance", () => {
    let now = 0;
    const meter = new SocketDrainMeter(() => now);
    // 25kB leaves every 500ms with a backlog behind it throughout: a 50kB/s link.
    for (let i = 0; i < 40; i++) {
      now += 500;
      meter.note(25_000, 400_000);
    }

    expect(meter.bytesPerSecond).toBeGreaterThan(40_000);
    expect(meter.bytesPerSecond).toBeLessThan(60_000);
    // A LAG bound now: well under the megabyte, which on this link would be twenty seconds.
    expect(meter.highWaterBytes()).toBe(MIN_HIGH_WATER_BYTES);
  });

  it("never drops the allowance below the floor the low-water mark needs", () => {
    let now = 0;
    const meter = new SocketDrainMeter(() => now);
    for (let i = 0; i < 20; i++) {
      now += 500;
      meter.note(10, 400_000); // a trickle, with the viewer far behind
    }

    expect(meter.highWaterBytes()).toBe(MIN_HIGH_WATER_BYTES);
  });
});

describe("frame codec", () => {
  it("round-trips an output frame", () => {
    const frame = decodeTerminalFrame(
      encodeTerminalFrame({ opcode: TerminalStreamOpcode.Output, payload: "hi" }),
    );

    expect(frame?.opcode).toBe(TerminalStreamOpcode.Output);
    expect(new TextDecoder().decode(frame?.payload)).toBe("hi");
  });

  it("rejects malformed frames instead of throwing", () => {
    expect(decodeTerminalFrame(new Uint8Array([0x01]))).toBeNull();
    expect(decodeTerminalFrame(new Uint8Array([0x7f, 0x00, 0x41]))).toBeNull();
  });

  it("rejects a resize payload that is not a usable size", () => {
    const bad = decodeTerminalFrame(
      encodeTerminalFrame({ opcode: TerminalStreamOpcode.Resize, payload: '{"cols":0,"rows":24}' }),
    );

    expect(parseResizePayload(bad!)).toBeNull();
  });
});

describe("key tokens", () => {
  it("maps named keys and control chords", () => {
    expect(resolveKeys("Enter", false)).toBe("\r");
    expect(resolveKeys("C-c", false)).toBe("\x03");
    expect(resolveKeys("Up", false)).toBe("\x1b[A");
  });

  it("sends literal text as-is when asked", () => {
    expect(resolveKeys("Enter", true)).toBe("Enter");
    expect(resolveKeys("ls -la", false)).toBe("ls -la");
  });
});

describePty("terminal API", () => {
  /** Polls the capture endpoint until the shell has produced what we are waiting for. */
  async function waitForLine(
    read: () => Promise<string[]>,
    match: RegExp,
    timeoutMs = 15000,
  ): Promise<string[]> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const lines = await read();
      if (lines.some((line) => match.test(line))) return lines;
      if (Date.now() > deadline)
        throw new Error(`Timed out waiting for ${match}; got: ${lines.join("|")}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  it("creates, drives, captures and kills a terminal", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);

      const created = await api.post("/api/terminals", { cwd: "~", cols: 80, rows: 24 });
      expect(created.status).toBe(201);
      const terminal = (await created.json()) as { id: string; cwd: string; alive: boolean };
      expect(terminal.alive).toBe(true);

      const read = async (): Promise<string[]> => {
        const res = await api.get(`/api/terminals/${terminal.id}/capture`);
        return ((await res.json()) as { lines: string[] }).lines;
      };

      await api.post(`/api/terminals/${terminal.id}/keys`, {
        keys: "echo penguin-terminal-ok",
        literal: true,
      });
      await api.post(`/api/terminals/${terminal.id}/keys`, { keys: "Enter" });
      const lines = await waitForLine(read, /^penguin-terminal-ok$/);
      expect(lines.some((line) => line === "penguin-terminal-ok")).toBe(true);

      const listed = await api.get("/api/terminals");
      expect(((await listed.json()) as { terminals: unknown[] }).terminals).toHaveLength(1);

      expect((await api.delete(`/api/terminals/${terminal.id}`)).status).toBe(204);
    } finally {
      await t.cleanup();
    }
  });

  it("does not expose one user's terminal to another", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const adminApi = apiClient(t.app, admin.cookie);
      const created = await adminApi.post("/api/terminals", { cwd: "~" });
      const terminal = (await created.json()) as { id: string };

      const { provisionUser } = await import("./helpers.js");
      const other = await provisionUser(t.app, "someoneelse");
      const otherApi = apiClient(t.app, other.cookie);

      // 404, not 403: a terminal id belonging to someone else must not be confirmable.
      expect((await otherApi.get(`/api/terminals/${terminal.id}`)).status).toBe(404);
      expect(
        ((await (await otherApi.get("/api/terminals")).json()) as { terminals: unknown[] })
          .terminals,
      ).toHaveLength(0);
    } finally {
      await t.cleanup();
    }
  });

  it("counts and closes only the selected child Session's live PTYs", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);
      const project = "default_project";
      const parent = "test-resource-parent";
      const child = "test-resource-child";
      t.deps.sessionsRepo.insert(sessionRow(parent));
      t.deps.sessionsRepo.insert(sessionRow(child));
      t.deps.sessionsRepo.setListing([child], "archived", new Date().toISOString());
      t.deps.sessionSources.set(child, "subagent");
      const path = `/api/terminals/projects/${project}/session-resources`;
      expect(await (await api.get(path)).json()).toEqual({ counts: {} });
      const start = async (sessionId: string) => {
        const result = await api.post("/api/terminals", { sessionId, cwd: t.root });
        expect(result.status).toBe(201);
        return ((await result.json()) as { id: string }).id;
      };
      const kept = await start(parent);
      await start(child);
      expect(await (await api.get(path)).json()).toEqual({ counts: { [parent]: 1, [child]: 1 } });
      expect(
        await (
          await api.post(path + "/close", { sessionIds: [child, child, "not-a-session"] })
        ).json(),
      ).toEqual({
        results: [
          { sessionId: child, closed: 1 },
          { sessionId: "not-a-session", closed: 0, error: "session_not_found" },
        ],
      });
      expect(await (await api.get(path)).json()).toEqual({ counts: { [parent]: 1 } });
      expect(await (await api.post(path + "/close", { sessionIds: [child] })).json()).toEqual({
        results: [{ sessionId: child, closed: 0 }],
      });
      expect((await api.get(`/api/terminals/${kept}`)).status).toBe(200);
      expect(t.deps.sessionsRepo.findById(child)?.archivedAt).toBeTruthy();
    } finally {
      await t.cleanup();
    }
  });

  it("requires Project membership and only manages the caller's shells within shared Sessions", async () => {
    const t = await createTestApp();
    try {
      const { provisionUser } = await import("./helpers.js");
      const owner = apiClient(t.app, (await provisionUser(t.app, "pty_owner")).cookie);
      const member = apiClient(t.app, (await provisionUser(t.app, "pty_member")).cookie);
      const projectId = "pty_owner-shared";
      expect((await owner.post("/api/projects", { projectId, name: "Shared" })).status).toBe(201);
      const sessionId = "shared-shell-room";
      t.deps.sessionsRepo.insert(sessionRow(sessionId, { projectId }));
      const path = `/api/terminals/projects/${projectId}/session-resources`;
      const options = { sessionId, cwd: t.root };
      expect((await owner.post("/api/terminals", options)).status).toBe(201);
      expect((await member.get(path)).status).toBe(404);
      expect((await member.post("/api/terminals", options)).status).toBe(404);
      expect((await member.post(path + "/close", { sessionIds: [sessionId] })).status).toBe(404);
      expect(
        (await owner.post(`/api/projects/${projectId}/members`, { userId: "pty_member" })).ok,
      ).toBe(true);
      expect(await (await member.get(path)).json()).toEqual({ counts: {} });
      expect((await member.post("/api/terminals", options)).status).toBe(201);
      expect(
        await (await member.post(path + "/close", { sessionIds: [sessionId] })).json(),
      ).toEqual({ results: [{ sessionId, closed: 1 }] });
      expect(await (await owner.get(path)).json()).toEqual({ counts: { [sessionId]: 1 } });
    } finally {
      await t.cleanup();
    }
  });

  it("opens a Session's first shell once across clients and reuses it at the limit", async () => {
    const t = await createTestApp();
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const project = "/api/terminals/projects/default_project/session-resources";
      for (const id of ["first-room", "second-room"]) {
        t.deps.sessionsRepo.insert(sessionRow(id, { workspace: t.root }));
      }
      expect((await api.put("/api/admin/settings", { terminalMaxOpen: 1 })).status).toBe(200);
      expect(await (await api.get(project)).json()).toEqual({ counts: {} });
      const open = (room: string) => api.post(project + "/" + room + "/open", {});
      const replies = await Promise.all([open("first-room"), open("first-room")]);
      expect(replies.map((res) => res.status)).toEqual([200, 200]);
      const [first, again] = await Promise.all(
        replies.map(
          async (res) => (await res.json()) as { id: string; cwd: string; sessionId: string },
        ),
      );
      expect(first).toMatchObject({ cwd: await fs.realpath(t.root), sessionId: "first-room" });
      expect(again!.id).toBe(first!.id);
      expect((await open("second-room")).status).toBe(429);
      expect((await open("missing")).status).toBe(404);
      expect(
        (await api.post(project.replace("default_project", "other") + "/first-room/open", {}))
          .status,
      ).toBe(404);
      expect(
        await (await api.post(project + "/close", { sessionIds: ["first-room"] })).json(),
      ).toEqual({
        results: [{ sessionId: "first-room", closed: 1 }],
      });
      expect((await open("second-room")).status).toBe(200);
      expect(await (await api.get(project)).json()).toEqual({ counts: { "second-room": 1 } });
    } finally {
      await t.cleanup();
    }
  });

  it("reaps session-scoped Dock terminals on Session, archived-batch, Agent, and Project delete while keeping unrelated terminals alive", async () => {
    const t = await createTestApp();
    try {
      const { provisionUser } = await import("./helpers.js");
      const adminApi = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const api = apiClient(t.app, (await provisionUser(t.app, "pty_reaper")).cookie);
      expect((await adminApi.put("/api/admin/settings", { terminalMaxOpen: 6 })).status).toBe(200);
      const projectId = "pty_reaper-reap";
      const keepProjectId = "pty_reaper-keep";
      expect((await api.post("/api/projects", { projectId, name: "Reap Project" })).status).toBe(
        201,
      );
      expect(
        (await api.post("/api/projects", { projectId: keepProjectId, name: "Keep Project" }))
          .status,
      ).toBe(201);
      const agentId = "agent_reap";
      expect(
        (await api.post(`/api/projects/${projectId}/agents`, { agentId, name: "Reap Agent" }))
          .status,
      ).toBe(201);

      const directSessionId = "sess-direct-reap";
      const archivedSessionId = "sess-archived-reap";
      const agentSessionId = "sess-agent_reap";
      const projectSessionId = "sess-proj-reap";
      const otherProjectSessionId = "sess-other-keep";
      t.deps.sessionsRepo.insert(
        sessionRow(directSessionId, { projectId, agentId: "default_agent", workspace: t.root }),
      );
      t.deps.sessionsRepo.insert(
        sessionRow(archivedSessionId, { projectId, agentId: "default_agent", workspace: t.root }),
      );
      t.deps.sessionsRepo.setListing([archivedSessionId], "archived", new Date().toISOString());
      t.deps.sessionsRepo.insert(
        sessionRow(agentSessionId, { projectId, agentId, workspace: t.root }),
      );
      t.deps.sessionsRepo.insert(
        sessionRow(projectSessionId, { projectId, agentId: "default_agent", workspace: t.root }),
      );
      t.deps.sessionsRepo.insert(
        sessionRow(otherProjectSessionId, { projectId: keepProjectId, workspace: t.root }),
      );

      const openTerminal = async (sessionId?: string) => {
        const res = await api.post("/api/terminals", {
          cwd: t.root,
          shell: "/bin/sh",
          ...(sessionId !== undefined ? { sessionId } : {}),
        });
        expect(res.status).toBe(201);
        return ((await res.json()) as { id: string }).id;
      };
      const freeId = await openTerminal();
      const otherId = await openTerminal(otherProjectSessionId);
      const directId = await openTerminal(directSessionId);
      const archivedId = await openTerminal(archivedSessionId);
      const agentTermId = await openTerminal(agentSessionId);
      const projectTermId = await openTerminal(projectSessionId);
      // User is now at the configured cap of 6 live terminals.
      expect((await api.post("/api/terminals", { cwd: t.root, shell: "/bin/sh" })).status).toBe(
        429,
      );

      // Direct Session delete reaps its Dock terminal and frees its quota slot immediately.
      expect((await api.delete(`/api/sessions/${directSessionId}`)).status).toBe(204);
      expect((await api.get(`/api/terminals/${directId}`)).status).toBe(404);
      const afterDirect = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(afterDirect.terminals.map((x) => x.id).sort()).toEqual(
        [freeId, otherId, archivedId, agentTermId, projectTermId].sort(),
      );

      // Archived-sessions batch delete shares deleteSessionTree and reaps its Dock terminal.
      expect(
        (await api.post("/api/me/archived-sessions/delete", { sessionIds: [archivedSessionId] }))
          .status,
      ).toBe(200);
      expect((await api.get(`/api/terminals/${archivedId}`)).status).toBe(404);
      const afterArchived = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(afterArchived.terminals.map((x) => x.id).sort()).toEqual(
        [freeId, otherId, agentTermId, projectTermId].sort(),
      );

      // Deleting the Agent reaps its session's Dock terminal, leaving other terminals untouched.
      expect((await api.delete(`/api/projects/${projectId}/agents/${agentId}`)).status).toBe(202);
      expect((await api.get(`/api/terminals/${agentTermId}`)).status).toBe(404);
      const afterAgent = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(afterAgent.terminals.map((x) => x.id).sort()).toEqual(
        [freeId, otherId, projectTermId].sort(),
      );

      // Deleting the Project reaps all remaining session terminals in that Project, keeping free and other-Project terminals alive.
      expect((await api.delete(`/api/projects/${projectId}`)).status).toBe(204);
      expect((await api.get(`/api/terminals/${projectTermId}`)).status).toBe(404);
      const afterProject = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string; alive: boolean }>;
      };
      expect(afterProject.terminals.map((x) => x.id).sort()).toEqual([freeId, otherId].sort());
      expect(afterProject.terminals.every((x) => x.alive)).toBe(true);
      // Freed slots allow opening a new terminal again.
      const replacementId = await openTerminal();
      expect((await api.get(`/api/terminals/${replacementId}`)).status).toBe(200);
    } finally {
      await t.cleanup();
    }
  });

  it("refuses a pending scoped terminal open when its Session is deleted during resolveCwd", async () => {
    const t = await createTestApp();
    const realRealpath = fs.realpath.bind(fs);
    let spy: ReturnType<typeof vi.spyOn> | null = null;
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const openRaceId = "sess-race-open";
      const createRaceId = "sess-race-create";
      t.deps.sessionsRepo.insert(sessionRow(openRaceId, { workspace: t.root }));
      t.deps.sessionsRepo.insert(sessionRow(createRaceId, { workspace: t.root }));

      // Pause both scoped opens inside `resolveCwd` while DELETE commits and sweeps `disposeBySession`.
      let entered = 0;
      let releaseGate!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      let bothEntered!: () => void;
      const allEntered = new Promise<void>((resolve) => {
        bothEntered = resolve;
      });
      spy = vi.spyOn(fs, "realpath").mockImplementation(async (...args) => {
        if (String(args[0]) === t.root && entered < 2) {
          entered += 1;
          if (entered === 2) bothEntered();
          await gate;
        }
        return realRealpath(...args);
      });

      const openReq = api.post(
        `/api/terminals/projects/default_project/session-resources/${openRaceId}/open`,
        {},
      );
      const createReq = api.post("/api/terminals", {
        cwd: t.root,
        shell: "/bin/sh",
        sessionId: createRaceId,
      });
      await allEntered;

      expect((await api.delete(`/api/sessions/${openRaceId}`)).status).toBe(204);
      expect((await api.delete(`/api/sessions/${createRaceId}`)).status).toBe(204);
      releaseGate();

      const [openRes, createRes] = await Promise.all([openReq, createReq]);
      expect(openRes.status).toBe(404);
      expect(createRes.status).toBe(404);
      const listed = (await (await api.get("/api/terminals")).json()) as {
        terminals: Array<{ id: string }>;
      };
      expect(listed.terminals).toEqual([]);
    } finally {
      spy?.mockRestore();
      await t.cleanup();
    }
  });

  it("counts concurrent shell creation per user, keeps live shells after lowering the cap and releases the slot on exit", async () => {
    const t = await createTestApp();
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      expect((await api.put("/api/admin/settings", { terminalMaxOpen: 2 })).status).toBe(200);
      const start = () => api.post("/api/terminals", { cwd: t.root });
      const attempts = await Promise.all([start(), start(), start()]);
      expect(attempts.map((r) => r.status).sort()).toEqual([201, 201, 429]);
      const ids = await Promise.all(
        attempts
          .filter((r) => r.status === 201)
          .map(async (r) => ((await r.json()) as { id: string }).id),
      );
      expect((await api.put("/api/admin/settings", { terminalMaxOpen: 1 })).status).toBe(200);
      const alive = async () =>
        (
          (await (await api.get("/api/terminals")).json()) as { terminals: { alive: boolean }[] }
        ).terminals.filter((pty) => pty.alive).length;
      expect(await alive()).toBe(2);
      expect((await start()).status).toBe(429);
      const { provisionUser } = await import("./helpers.js");
      const other = apiClient(t.app, (await provisionUser(t.app, "other_pty")).cookie);
      expect((await other.post("/api/terminals", { cwd: t.root })).status).toBe(201);
      for (const id of ids) expect((await api.delete(`/api/terminals/${id}`)).status).toBe(204);
      await vi.waitFor(async () => expect(await alive()).toBe(0), { timeout: 10_000 });
      expect((await start()).status).toBe(201);
    } finally {
      await t.cleanup();
    }
  });

  it("files a shell under the conversation that opened it, and only its user can refile it", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);
      type Info = { id: string; sessionId: string | null };
      for (const id of ["session-a", "session-b"]) t.deps.sessionsRepo.insert(sessionRow(id));
      expect((await api.post("/api/terminals", { sessionId: "missing" })).status).toBe(404);

      const owned = (await (
        await api.post("/api/terminals", { cwd: "~", sessionId: "session-a" })
      ).json()) as Info;
      const loose = (await (await api.post("/api/terminals", { cwd: "~" })).json()) as Info;
      expect(owned.sessionId).toBe("session-a");
      expect(loose.sessionId).toBeNull();
      const listed = (await (await api.get("/api/terminals")).json()) as { terminals: Info[] };
      expect(listed.terminals.map((terminal) => terminal.sessionId)).toEqual(["session-a", null]);

      // A self-healed conversation id takes its shells along.
      const moved = await api.patch(`/api/terminals/${owned.id}`, { sessionId: "session-b" });
      expect(moved.status).toBe(200);
      expect(((await moved.json()) as Info).sessionId).toBe("session-b");
      expect(((await (await api.get(`/api/terminals/${owned.id}`)).json()) as Info).sessionId).toBe(
        "session-b",
      );

      // Neither a body that names no conversation nor a malformed one refiles anything.
      expect((await api.patch(`/api/terminals/${owned.id}`, {})).status).toBe(400);
      expect((await api.patch(`/api/terminals/${owned.id}`, { sessionId: 7 })).status).toBe(400);
      expect((await api.post("/api/terminals", { cwd: "~", sessionId: "" })).status).toBe(400);

      // Another user cannot even confirm the shell exists, let alone take it.
      const { provisionUser } = await import("./helpers.js");
      const other = await provisionUser(t.app, "someoneelse");
      const otherApi = apiClient(t.app, other.cookie);
      expect(
        (await otherApi.patch(`/api/terminals/${owned.id}`, { sessionId: "session-x" })).status,
      ).toBe(404);
      expect(((await (await api.get(`/api/terminals/${owned.id}`)).json()) as Info).sessionId).toBe(
        "session-b",
      );
    } finally {
      await t.cleanup();
    }
  });

  it("rejects a working directory that does not exist", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const res = await apiClient(t.app, admin.cookie).post("/api/terminals", {
        cwd: "/definitely/not/a/directory",
      });

      expect(res.status).toBe(400);
    } finally {
      await t.cleanup();
    }
  });

  it("rejects a relative working directory instead of resolving it against the server", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const api = apiClient(t.app, admin.cookie);

      // "." exists relative to the server process cwd — which is exactly why it must not
      // be accepted: the caller has no idea where the server was started from.
      for (const cwd of [".", "relative/dir", "./tmp"]) {
        const res = await api.post("/api/terminals", { cwd });
        expect(res.status, `cwd=${cwd}`).toBe(400);
      }
    } finally {
      await t.cleanup();
    }
  });

  it("rejects a working directory that is a file, not a directory", async () => {
    const t = await createTestApp();
    try {
      const file = path.join(t.root, "a-file.txt");
      await fs.writeFile(file, "not a dir");
      const admin = await loginAdmin(t.app);
      const res = await apiClient(t.app, admin.cookie).post("/api/terminals", { cwd: file });

      expect(res.status).toBe(400);
    } finally {
      await t.cleanup();
    }
  });
});

// POSIX file modes only: Windows has no exec bit (chmod there toggles the read-only
// flag), so a 0644 helper and a 0755 one are indistinguishable to fs.stat. The repair
// itself never runs off darwin, so nothing is left unguarded by skipping here.
describe.skipIf(process.platform === "win32")("spawn-helper repair", () => {
  // node-pty's npm tarball ships its darwin prebuild's spawn-helper as 0644 (no exec
  // bit), and darwin's posix_spawnp then refuses it — the macOS "terminal opens blank"
  // bug.
  const roots: string[] = [];
  const tempRoot = async (): Promise<string> => {
    const root = await makeTempRoot();
    roots.push(root);
    return root;
  };
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(removeTempRoot));
  });

  async function helperTree(relative: string[], mode: number): Promise<string> {
    const root = await tempRoot();
    const file = path.join(root, ...relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "#!/bin/sh\n", { mode });
    await fs.chmod(file, mode); // writeFile honours umask; pin the mode exactly
    return root;
  }

  it("adds the exec bit to a prebuilt helper that lacks it", async () => {
    const root = await helperTree(["prebuilds", "darwin-arm64", "spawn-helper"], 0o644);
    const helper = path.join(root, "prebuilds", "darwin-arm64", "spawn-helper");

    expect(repairSpawnHelpers(root, "arm64")).toEqual([helper]);
    expect(fsSync.statSync(helper).mode & 0o111).not.toBe(0);
  });

  it("leaves an already-executable helper alone", async () => {
    const root = await helperTree(["build", "Release", "spawn-helper"], 0o755);

    expect(repairSpawnHelpers(root, "arm64")).toEqual([]);
  });

  it("is a no-op when node-pty shipped no helper (every non-darwin install)", async () => {
    const root = await tempRoot();

    expect(repairSpawnHelpers(root, "x64")).toEqual([]);
  });
});

describe("home path expansion", () => {
  it("expands ~ and ~/ but leaves other paths alone", () => {
    expect(expandHomePath("~")).toBe(os.homedir());
    expect(expandHomePath("~/sub/dir")).toBe(path.join(os.homedir(), "sub/dir"));
    expect(expandHomePath("/absolute/path")).toBe("/absolute/path");
    // `~user` expansion is deliberately not supported; it must pass through (and then be
    // rejected as non-absolute) rather than being misread as the caller's home.
    expect(expandHomePath("~otheruser/dir")).toBe("~otheruser/dir");
  });
});

describe("capture ranges", () => {
  it("supports negative indices counting from the end", async () => {
    const source = terminalWith("one\r\ntwo\r\nthree\r\nfour", 40, 4);
    await flush(source);

    expect(captureLines(source, { start: -2 }).lines).toEqual(["three", "four"]);
    expect(captureLines(source, { start: -3, end: -2 }).lines).toEqual(["two", "three"]);
  });

  it("clamps out-of-range indices instead of failing", async () => {
    const source = terminalWith("one\r\ntwo", 40, 2);
    await flush(source);

    expect(captureLines(source, { start: -100 }).lines[0]).toBe("one");
    expect(captureLines(source, { start: 0, end: 100 }).totalLines).toBe(2);
    // An inverted range is empty, not an error.
    expect(captureLines(source, { start: 1, end: 0 }).lines).toEqual([]);
  });
});

describePty("terminal manager lifecycle", () => {
  /**
   * Direct manager (no HTTP) with a short grace so reap timing is testable. The registry is
   * the real one's stand-in: these tests exercise manager policy, not resource hand-off.
   */
  function shortGraceManager(graceMs = 80): TerminalManager {
    const registry = new Map<string, unknown>();
    return new TerminalManager(
      {
        register: (id, resource, dispose) => {
          registry.set(id, resource);
          // Mirrors HotResources: unregister removes AND disposes (identity-checked).
          return () => {
            if (registry.get(id) !== resource) return;
            registry.delete(id);
            dispose?.();
          };
        },
        claim: <T>(id: string) => registry.get(id) as T | undefined,
      },
      { graceMs },
    );
  }

  async function waitUntil(cond: () => boolean, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!cond()) {
      if (Date.now() > deadline) throw new Error("waitUntil timed out");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  it("keeps an exited session readable for the grace period, then reaps it", async () => {
    const manager = shortGraceManager(80);
    try {
      const session = await manager.create({
        cwd: os.tmpdir(),
        ownerUserId: "u1",
        shell: "/bin/sh",
      });
      session.write("exit 3\n");
      await waitUntil(() => !session.alive);

      // Still there right after exiting: the final screen and exit info are readable.
      expect(manager.get(session.id)).toBeDefined();
      const info = session.info();
      expect(info.alive).toBe(false);
      expect(info.exit?.exitCode).toBe(3);

      // ...and gone once the grace period has passed.
      await waitUntil(() => manager.get(session.id) === undefined, 5000);
    } finally {
      manager.disposeAll();
    }
  }, 20_000);

  it("caps live terminals per user, not exited ones, and not other users", async () => {
    const manager = shortGraceManager(60_000); // long grace: exited sessions stay listed
    try {
      const request = (owner: string) => ({
        cwd: os.tmpdir(),
        ownerUserId: owner,
        shell: "/bin/sh",
      });
      const sessions = await Promise.all(
        Array.from({ length: MAX_TERMINALS_PER_USER }, () => manager.create(request("u1"))),
      );

      await expect(manager.create(request("u1"))).rejects.toMatchObject({ status: 429 });
      // Another user's budget is their own.
      const other = await manager.create(request("u2"));
      expect(other.alive).toBe(true);

      // A session that exited frees its slot even while still listable in the grace window.
      const first = sessions[0]!;
      first.write("exit\n");
      await waitUntil(() => !first.alive);
      expect(manager.get(first.id)).toBeDefined();
      const replacement = await manager.create(request("u1"));
      expect(replacement.alive).toBe(true);
    } finally {
      manager.disposeAll();
    }
  }, 30_000);

  it("auto-increments default names per user; explicit names pass through", async () => {
    const manager = shortGraceManager(60_000);
    try {
      const request = (owner: string, name?: string) => ({
        cwd: os.tmpdir(),
        ownerUserId: owner,
        shell: "/bin/sh",
        ...(name !== undefined ? { name } : {}),
      });
      const base = path.basename(os.tmpdir());

      const a = await manager.create(request("u1"));
      const b = await manager.create(request("u1"));
      const c = await manager.create(request("u1"));
      expect(a.info().name).toBe(base);
      expect(b.info().name).toBe(`${base} 2`);
      expect(c.info().name).toBe(`${base} 3`);
      expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 3]);
      // Another user's numbering is their own, and explicit names are never rewritten.
      const other = await manager.create(request("u2"));
      expect(other.info().name).toBe(base);
      expect(other.seq).toBe(1);
      expect((await manager.create(request("u1", "custom"))).info().name).toBe("custom");

      // Seqs are STABLE: a terminal keeps its number for life; ending one frees its
      // number for the next create but never renumbers the survivors.
      b.write("exit\n");
      await waitUntil(() => !b.alive);
      const d = await manager.create(request("u1"));
      expect(d.seq).toBe(2);
      expect(a.seq).toBe(1);
      expect(c.seq).toBe(3);
    } finally {
      manager.disposeAll();
    }
  }, 20_000);

  it("disposeAll kills the underlying shell processes", async () => {
    const manager = shortGraceManager();
    const session = await manager.create({
      cwd: os.tmpdir(),
      ownerUserId: "u1",
      shell: "/bin/sh",
    });
    const pid = session.info().pid;
    manager.disposeAll();

    // Dead means "no longer running": either the pid is gone entirely, or it lingers only
    // as a zombie (state Z) until reaped — kill(pid, 0) alone cannot tell those apart.
    const isDead = (): boolean => {
      try {
        const stat = fsSync.readFileSync(`/proc/${pid}/stat`, "utf8");
        return / [ZX] /.test(stat.slice(stat.lastIndexOf(")")));
      } catch {
        return true; // /proc entry gone (or non-Linux): the process no longer exists
      }
    };
    await waitUntil(isDead, 10_000);
    expect(manager.get(session.id)).toBeUndefined();
  }, 20_000);

  it("closing a viewer must not kill the shell (sessions are connection-independent)", async () => {
    const manager = shortGraceManager();
    try {
      const session = await manager.create({
        cwd: os.tmpdir(),
        ownerUserId: "u1",
        shell: "/bin/sh",
      });
      // Simulates every client going away: only size ownership is released.
      session.releaseSize("some-connection");
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(session.alive).toBe(true);
    } finally {
      manager.disposeAll();
    }
  }, 20_000);
});
