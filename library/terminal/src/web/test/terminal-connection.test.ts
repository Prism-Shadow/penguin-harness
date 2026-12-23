/**
 * The terminal socket's life on a link that keeps dropping it (terminal-connection.ts).
 *
 * These are the promises the pane depends on when the network is a phone's: a dropped
 * socket comes back on its own, a suspended tab does not get mistaken for a dead link, a
 * terminal that is genuinely gone stops the retries, and the heartbeat answers whoever
 * probes it.
 * - Two views opening together deliver their own initial keystrokes in order, including
 *   keys typed during lookup, during the upgrade and after the socket opens.
 * - Closing a view during attach discards its input, even if the same terminal reopens.
 * - An open socket holds keys and paste operations in order until its Restore is parsed.
 * - A view looked at again asks its open socket for a sign of life, and holds what is typed until
 *   there is one. Without one it takes a new link, which gets all of it, once. If the link is
 *   down, it reattaches at once.
 * - Clipboard reads reserve input in gesture order; a denied read releases later keys,
 *   also when the link goes down before the read is done.
 * - What is typed while the link is down waits for it, and reaches the shell in order and once,
 *   however often the link comes and goes. If the shell is gone by then, nobody gets it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RETRY_DELAYS_MS,
  TerminalConnection,
  type AttachedSocket,
  type SocketHandlers,
  type TerminalConnectionStatus,
} from "../terminal-connection";
import { TerminalOpcode, decodeFrame, encodeFrame } from "../terminal-frames";

/** One fake socket: records what was sent, and lets a test play the link's part. */
class FakeSocket implements AttachedSocket {
  readonly sent: Uint8Array[] = [];
  closed = false;
  private opened = false;
  constructor(readonly handlers: SocketHandlers) {}
  send(bytes: Uint8Array): void {
    if (this.opened && !this.closed) this.sent.push(bytes);
  }
  close(): void {
    this.closed = true;
  }
  /** A successful upgrade normally delivers the terminal's screen immediately. */
  open(restore = true): void {
    this.opened = true;
    this.handlers.onOpen();
    if (restore) this.deliver(TerminalOpcode.Restore);
  }
  /** The server sent one frame. */
  deliver(opcode: TerminalOpcode, text = ""): void {
    this.handlers.onMessage(encodeFrame(opcode, text).buffer as ArrayBuffer);
  }
  /** The link went away. */
  drop(): void {
    this.handlers.onClose();
  }
  opcodes(): number[] {
    return this.sent.map((bytes) => bytes[0] as number);
  }
  inputText(): string {
    return this.sent
      .filter((bytes) => bytes[0] === TerminalOpcode.Input)
      .map((bytes) => decodeFrame(bytes.buffer as ArrayBuffer)?.text)
      .join("");
  }
}

interface Harness {
  connection: TerminalConnection;
  sockets: FakeSocket[];
  statuses: { status: TerminalConnectionStatus; detail: string }[];
  frames: number[];
  /** Whether a retry finds the terminal still on the server. */
  setPresent(present: boolean): void;
}

function harness(
  options: {
    first?: () => Promise<string>;
    recheck?: (id: string) => Promise<boolean>;
    parseRestore?: (parsed: () => void) => void;
  } = {},
): Harness {
  const sockets: FakeSocket[] = [];
  const statuses: Harness["statuses"] = [];
  const frames: number[] = [];
  let present = true;
  const connection = new TerminalConnection({
    first: options.first ?? (() => Promise.resolve("t1")),
    recheck: options.recheck ?? (() => Promise.resolve(present)),
    open: (_id, handlers) => {
      const socket = new FakeSocket(handlers);
      sockets.push(socket);
      return socket;
    },
    onFrame: (frame, parsed) => {
      frames.push(frame.opcode);
      if (parsed) {
        if (options.parseRestore) options.parseRestore(parsed);
        else parsed();
      }
    },
    onStatus: (status, detail) => statuses.push({ status, detail }),
  });
  return {
    connection,
    sockets,
    statuses,
    frames,
    setPresent: (next) => {
      present = next;
    },
  };
}

/** Lets the connection's own promises settle between timer steps. */
const settle = () => vi.advanceTimersByTimeAsync(0);

/** A promise the test settles by hand — the link that answers when it feels like it. */
interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => vi.useRealTimers());

describe("terminal connection", () => {
  it("releases the next paste and keys when the earlier clipboard read is denied", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const denied = h.connection.reserveInput();
    const read = h.connection.reserveInput();
    const send = (text: string) => h.connection.send(encodeFrame(TerminalOpcode.Input, text));
    send("!");
    read(() => send("pasted"));
    const socket = h.sockets[0]!;
    socket.open();
    expect(socket.inputText()).toBe("");
    denied();
    expect(socket.inputText()).toBe("pasted!");

    const slow = h.connection.reserveInput();
    send(" after it");
    socket.drop();
    h.connection.wake();
    await settle();
    h.sockets[1]!.open();
    expect(h.sockets[1]!.inputText()).toBe("");
    slow(() => send("slow paste"));
    send(" and more");
    expect(h.sockets[1]!.inputText()).toBe("slow paste after it and more");
  });

  it("delivers each opening view's complete input to its own terminal", async () => {
    vi.useFakeTimers();
    const a = harness({ first: async () => "a" });
    const b = harness({ first: async () => "b" });
    const input = (text: string) => encodeFrame(TerminalOpcode.Input, text);
    a.connection.start();
    b.connection.start();
    a.connection.send(input("ec"));
    b.connection.send(input("echo B\r"));
    await settle();

    const socketA = a.sockets[0]!;
    const socketB = b.sockets[0]!;
    a.connection.send(input("ho A"));
    socketB.open();
    expect(socketB.inputText()).toBe("echo B\r");
    expect(socketA.inputText()).toBe("");
    socketA.open();
    a.connection.send(input("\r"));
    expect(socketA.inputText()).toBe("echo A\r");

    socketA.drop();
    a.connection.wake();
    await settle();
    a.sockets[1]!.open();
    expect(a.sockets[1]!.inputText()).toBe("");
  });

  it("discards a closed view's input when the same terminal reopens", async () => {
    vi.useFakeTimers();
    const first = harness();
    first.connection.start();
    await settle();
    first.connection.send(encodeFrame(TerminalOpcode.Input, "echo closed\r"));
    first.connection.stop();

    const reopened = harness();
    reopened.connection.start();
    const command = encodeFrame(TerminalOpcode.Input, "echo reopened\r");
    reopened.connection.send(command);
    await settle();
    first.sockets[0]!.open();
    reopened.sockets[0]!.open();
    expect(first.sockets[0]!.inputText()).toBe("");
    expect(reopened.sockets[0]!.inputText()).toBe("echo reopened\r");
  });

  it("keeps keys and a paste in order until the live socket's Restore has been parsed", async () => {
    vi.useFakeTimers();
    const parses: (() => void)[] = [];
    const h = harness({ parseRestore: (parsed) => parses.push(parsed) });
    const send = (text: string) => h.connection.send(encodeFrame(TerminalOpcode.Input, text));
    h.connection.start();
    await settle();
    const first = h.sockets[0]!;
    first.open();
    send("before ");
    h.connection.withInputModes(() => send("paste"));
    first.drop();
    h.connection.wake();
    await settle();
    const current = h.sockets[1]!;
    current.open(false);
    parses[0]!();
    expect(current.inputText()).toBe("");
    current.deliver(TerminalOpcode.Restore);
    send(" after");
    expect(current.inputText()).toBe("");
    expect(h.statuses.at(-1)?.status).toBe("reconnecting");
    parses[1]!();
    expect(current.inputText()).toBe("before paste after");
    expect(h.statuses.at(-1)).toEqual({ status: "ready", detail: "" });
  });

  it("reattaches after the link drops, and says so meanwhile", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();

    expect(h.statuses.at(-1)?.status).toBe("reconnecting");
    expect(h.sockets).toHaveLength(1); // the retry is a wait, not a hot loop

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    expect(h.sockets).toHaveLength(2);
    h.sockets[1]?.open();
    expect(h.statuses.at(-1)?.status).toBe("ready");
  });

  it("backs off further with each failed attempt", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    h.sockets[1]?.drop(); // the second attach never opened
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0] as number);
    expect(h.sockets).toHaveLength(2); // the first delay is no longer enough

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[1] as number) * 1.2);
    expect(h.sockets).toHaveLength(3);
  });

  it("stops retrying when the terminal is gone", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.setPresent(false);
    h.sockets[0]?.drop();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(h.sockets).toHaveLength(1);
    expect(h.statuses.at(-1)).toEqual({ status: "error", detail: "terminal is gone" });
  });

  it("keeps the first attach fatal: the host's policy is not retried", async () => {
    vi.useFakeTimers();
    const h = harness({ first: () => Promise.reject(new Error("no terminal API")) });
    h.connection.start();
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(h.sockets).toHaveLength(0);
    expect(h.statuses.at(-1)).toEqual({ status: "error", detail: "no terminal API" });
  });

  it("answers the server's probe and keeps it off the terminal", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    socket.deliver(TerminalOpcode.Ping, "1234");

    const reply = socket.sent.at(-1) as Uint8Array;
    expect(reply[0]).toBe(TerminalOpcode.Pong);
    expect(decodeFrame(reply.buffer as ArrayBuffer)?.text).toBe("1234");
    expect(h.frames).toEqual([TerminalOpcode.Restore]); // heartbeat traffic never reaches xterm
  });

  it("passes output through to the terminal", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    socket.deliver(TerminalOpcode.Output, "hello");

    expect(h.frames).toEqual([TerminalOpcode.Restore, TerminalOpcode.Output]);
  });

  it("drops a socket that stopped answering, and reattaches", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    socket.deliver(TerminalOpcode.Pong, "1"); // this server speaks the heartbeat

    // Probe after probe goes unanswered; the tick that finds the silence past the limit
    // gives up on the socket instead of probing again.
    await vi.advanceTimersByTimeAsync(65_000);

    expect(socket.opcodes()).toContain(TerminalOpcode.Ping);
    expect(socket.closed).toBe(true);
    expect(h.statuses.at(-1)?.status).toBe("reconnecting");
  });

  it("never judges the silence of a server that does not answer probes", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open(); // a server from before the heartbeat: it ignores the opcode

    await vi.advanceTimersByTimeAsync(300_000);
    h.connection.wake();
    await vi.advanceTimersByTimeAsync(30_000);

    // An idle terminal on such a server is quiet for good reasons, and reattaching every
    // minute would repaint the screen from a snapshot for nothing.
    expect(socket.closed).toBe(false);
    expect(h.sockets).toHaveLength(1);
  });

  it("treats a frozen tab as a wake-up, not as a dead link", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    // This server answers probes, so its silence IS evidence — without this Pong the
    // silence rule is never armed and the frozen tick below judges nothing at all.
    socket.deliver(TerminalOpcode.Pong, "1");

    // The browser suspended this tab: one tick fires, an hour late.
    vi.setSystemTime(Date.now() + 3_600_000);
    await vi.advanceTimersByTimeAsync(15_000);

    expect(socket.closed).toBe(false);
    expect(socket.opcodes().at(-1)).toBe(TerminalOpcode.Ping); // it asks instead of judging

    // Unfrozen again, silence past the limit is still a dead socket — the frozen tick is an
    // exemption for time the tab spent suspended, not a switch-off of the silence rule.
    await vi.advanceTimersByTimeAsync(65_000);
    expect(socket.closed).toBe(true);
    expect(h.statuses.at(-1)?.status).toBe("reconnecting");
  });

  it("wakes into an immediate reattach instead of sitting out the backoff", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();

    h.connection.wake();
    await settle();

    expect(h.sockets).toHaveLength(2);
  });

  it("probes a socket that only looks open when the tab comes back", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    socket.deliver(TerminalOpcode.Pong, "1"); // this server speaks the heartbeat

    h.connection.wake();
    expect(socket.opcodes().at(-1)).toBe(TerminalOpcode.Ping);

    await vi.advanceTimersByTimeAsync(6_000); // no echo came back
    expect(socket.closed).toBe(true);
    expect(h.statuses.at(-1)?.status).toBe("reconnecting");
  });

  it("keeps a socket that answers the wake-up probe", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    // Arm the deadline first: without a Pong the wake installs no 5-second timer, and
    // "still open" below would say nothing about the answer cancelling it.
    socket.deliver(TerminalOpcode.Pong, "1");

    h.connection.wake();
    expect(socket.opcodes().at(-1)).toBe(TerminalOpcode.Ping);

    // The echo arrives within the deadline, the drop it scheduled is cancelled…
    await vi.advanceTimersByTimeAsync(1_000);
    socket.deliver(TerminalOpcode.Pong, "1");
    // …and the socket is still here well past the deadline.
    await vi.advanceTimersByTimeAsync(6_000);

    expect(socket.closed).toBe(false);
  });

  it("sends what is typed into a view looked at again once the server has answered", async () => {
    vi.useFakeTimers();
    const h = harness();
    const type = (text: string) => h.connection.send(encodeFrame(TerminalOpcode.Input, text));
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();
    socket.deliver(TerminalOpcode.Pong, "1");

    h.connection.wake();
    type("echo ");
    await vi.advanceTimersByTimeAsync(4_000);
    h.connection.wake(); // left and looked at again meanwhile
    expect(socket.inputText()).toBe("");
    socket.deliver(TerminalOpcode.Pong, "2");
    type("x\r");
    expect(socket.inputText()).toBe("echo x\r");

    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.sockets).toHaveLength(1);
    expect(socket.closed).toBe(false);
  });

  it("gives what was typed into a silently dead link to the next one, once", async () => {
    vi.useFakeTimers();
    const h = harness();
    const type = (text: string) => h.connection.send(encodeFrame(TerminalOpcode.Input, text));
    h.connection.start();
    await settle();
    const dead = h.sockets[0] as FakeSocket;
    dead.open();
    dead.deliver(TerminalOpcode.Pong, "1");

    h.connection.wake();
    type("echo ");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(dead.closed).toBe(true);
    type("x");
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    h.sockets[1]?.open();
    type("\r");

    expect(h.sockets.map((socket) => socket.inputText())).toEqual(["", "echo x\r"]);
  });

  it("holds nothing back for a server that answers no probe", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();

    h.connection.wake();
    h.connection.send(encodeFrame(TerminalOpcode.Input, "x"));
    expect(socket.inputText()).toBe("x");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(socket.closed).toBe(false);
  });

  it("knows from the start whether a server answers", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const socket = h.sockets[0] as FakeSocket;
    socket.open();

    expect(socket.opcodes()).toEqual([TerminalOpcode.Ping]);
  });

  it("keeps what is typed while the link is down, and sends it once and in order", async () => {
    vi.useFakeTimers();
    const h = harness();
    const type = (text: string) => h.connection.send(encodeFrame(TerminalOpcode.Input, text));
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    type("before ");
    h.sockets[0]?.drop();

    type("echo ");
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    h.sockets[1]?.drop();
    type("x\r");
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[1] as number) * 1.2);
    h.sockets[2]?.open();
    type("y");
    h.sockets[2]?.drop();
    h.connection.wake();
    await settle();
    h.sockets[3]?.open();

    expect(h.sockets.map((socket) => socket.inputText())).toEqual(["before ", "", "echo x\ry", ""]);
  });

  it("gives what was typed to nobody once the shell is gone", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();
    h.connection.send(encodeFrame(TerminalOpcode.Input, "echo x\r"));

    h.setPresent(false);
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    h.setPresent(true);
    h.connection.wake();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(h.statuses.at(-1)?.status).toBe("error");
    expect(h.sockets).toHaveLength(1);
  });

  it("stops for good once the pane is gone", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.connection.stop();

    expect(h.sockets[0]?.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.sockets).toHaveLength(1);
  });

  it("keeps one first attach in flight, however often the network returns during it", async () => {
    vi.useFakeTimers();
    const pending = deferred<string>();
    let firstCalls = 0;
    const h = harness({
      first: () => {
        firstCalls += 1;
        return pending.promise;
      },
    });

    h.connection.start();
    await settle();
    // online and visibilitychange fire repeatedly while the first attach is still out.
    h.connection.wake();
    h.connection.wake();
    await settle();
    expect(firstCalls).toBe(1); // the host policy runs once; twice could mean two terminals

    pending.resolve("t1");
    await settle();
    expect(h.sockets).toHaveLength(1); // one socket, not one per wake
    h.sockets[0]?.open();
    expect(h.statuses.at(-1)).toEqual({ status: "ready", detail: "" });
  });

  it("keeps one recheck in flight: a wake during a pending retry opens no second socket", async () => {
    vi.useFakeTimers();
    const pending = deferred<boolean>();
    let rechecks = 0;
    const h = harness({
      recheck: () => {
        rechecks += 1;
        return pending.promise;
      },
    });
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();

    // The first retry's recheck is out; the tab comes back twice before it answers.
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    expect(rechecks).toBe(1);
    h.connection.wake();
    h.connection.wake();
    await settle();
    expect(rechecks).toBe(1);

    pending.resolve(true);
    await settle();
    expect(h.sockets).toHaveLength(2); // exactly one reattach, however many wakes
    h.sockets[1]?.open();
    expect(h.statuses.at(-1)?.status).toBe("ready");
  });

  it("gives up on a dial that never opens, closes it, retries — and ignores its late open", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    // The link swallows the handshake: no onOpen, no onClose, CONNECTING forever.
    const stalled = h.sockets[0] as FakeSocket;
    h.connection.send(encodeFrame(TerminalOpcode.Input, "echo first\r"));

    // 15s: DIAL_TIMEOUT_MS in the source, written as a literal so this case also runs
    // (red) on the tree before the fix, where the export does not exist yet.
    await vi.advanceTimersByTimeAsync(15_000);

    expect(stalled.closed).toBe(true);
    expect(h.statuses.at(-1)?.status).toBe("reconnecting");

    // The backoff ladder takes it from here…
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    expect(h.sockets).toHaveLength(2);

    // …and a handshake that completes AFTER its dial was given up on changes nothing: the
    // late open is not this connection's socket any more, so it is ignored — and the
    // fresh dial is the one that can go ready.
    stalled.open();
    const fresh = h.sockets[1] as FakeSocket;
    expect(fresh.closed).toBe(false);
    expect(h.statuses.filter((s) => s.status === "ready")).toHaveLength(0);

    fresh.open();
    expect(h.statuses.at(-1)).toEqual({ status: "ready", detail: "" });
    expect(fresh.inputText()).toBe("echo first\r");
  });

  it("gives up on a recheck that never answers, and tries it again", async () => {
    vi.useFakeTimers();
    let rechecks = 0;
    const h = harness({
      recheck: () => {
        rechecks += 1;
        return new Promise<boolean>(() => {});
      },
    });
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2); // recheck #1 is out
    const statusesBefore = h.statuses.length;
    // 10s: RECHECK_TIMEOUT_MS in the source, a literal for the same reason as above.
    await vi.advanceTimersByTimeAsync(10_000); // …and it never answers

    expect(h.statuses.length).toBe(statusesBefore + 1); // a NEW status, not the drop's old one
    expect(h.statuses.at(-1)?.status).toBe("reconnecting");

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[1] as number) * 1.2);
    expect(rechecks).toBe(2); // the hang read as a transient failure, so the ladder went on
  });

  it("ends a pending recheck quietly when the pane is gone: nothing follows the stop", async () => {
    vi.useFakeTimers();
    const pending = deferred<boolean>();
    const h = harness({ recheck: () => pending.promise });
    h.connection.start();
    await settle();
    h.sockets[0]?.open();
    h.sockets[0]?.drop();

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2); // recheck is out
    const statusesAtStop = h.statuses.length;
    h.connection.stop();
    pending.reject(new Error("the link died mid-probe"));

    await vi.advanceTimersByTimeAsync(60_000);

    expect(h.statuses.length).toBe(statusesAtStop); // no reconnecting after the stop
    expect(h.sockets).toHaveLength(1);
    expect(h.sockets[0]?.closed).toBe(true);
  });

  it("judges a fresh socket by its own answers, not the previous one's", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const first = h.sockets[0] as FakeSocket;
    first.open();
    first.deliver(TerminalOpcode.Pong, "1"); // this server speaks the heartbeat

    first.drop();
    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    const second = h.sockets[1] as FakeSocket;
    second.open(); // this one never answers a probe: maybe an older server came back

    await vi.advanceTimersByTimeAsync(300_000);
    h.connection.wake();
    await vi.advanceTimersByTimeAsync(30_000);

    // The previous socket's answers are not this socket's. An old server's silence is
    // legitimate, so it survives both the silence rule and the wake.
    expect(second.closed).toBe(false);
    expect(h.sockets).toHaveLength(2);
  });

  it("still judges a fresh socket that answers by its silence", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.connection.start();
    await settle();
    const first = h.sockets[0] as FakeSocket;
    first.open();
    first.deliver(TerminalOpcode.Pong, "1");
    first.drop();

    await vi.advanceTimersByTimeAsync((RETRY_DELAYS_MS[0] as number) * 1.2);
    const second = h.sockets[1] as FakeSocket;
    second.open();
    second.deliver(TerminalOpcode.Pong, "1"); // THIS one speaks the heartbeat too

    await vi.advanceTimersByTimeAsync(300_000);
    expect(second.closed).toBe(true); // its own silence, once it has answered
    expect(h.sockets.at(-1)).not.toBe(second); // the connection moved on
  });
});
