// @vitest-environment jsdom
/**
 * The transcript's place while a conversation's history loads, and the line at its top while a
 * read runs behind it (features/chat/history-loading.tsx).
 *
 * - Given a read that is over in a few frames, no bar is drawn: they fade in only after that. Given
 *   bars that stood for the conversation's record, those for its messages stand from their first
 *   frame, and the next conversation starts from nothing again.
 * - Given a conversation on a machine, the skeleton stands for the first second — a fast read
 *   never flashes anything else — and then the transfer row names the machine and says how far
 *   the messages have come: the amount against the whole, and a bar with the same reading.
 * - Given the machines account not answered yet, the skeleton stays past that second, and the row
 *   that follows names the machine from its first frame: its words never change when the name
 *   arrives.
 * - Given the hub waiting for a machine that is not connected, the row under the transfer row
 *   says the connection was lost and is being made again; given a connected machine whose server
 *   cannot be reached, it says that server cannot be reached; given a machine that is connected
 *   but silent, it says the machine is being asked again — each with the attempt out of the most
 *   the hub makes. Retry now reads the window again.
 * - Given a conversation on this server, whose reads report no progress, the skeleton stays.
 * - Given an older window read behind the transcript, the line at its top says nothing for its
 *   first second, then how far the window has come, and goes when the read does.
 * - Given the server waiting for the machine during that read, the same line says so: its mark
 *   slot takes the hourglass and its sentence the waiting words, the amount and the bar stay as
 *   they stood, and the line is the transfer line still — not a retry row in another ink.
 * - Given a machine that is connected but has sent no data for a minute (`slow`), both places say
 *   so with no attempt, no countdown and no Retry now, since nothing is being retried; data
 *   arriving clears it from the same line.
 * - Given a waiting reason this build does not know, the words are neutral, not a guess at why.
 * - Given the machines account not answered yet, the transcript-top line waits for it as the
 *   pane's row does, so the machine's name never replaces 「机器…」 in a line already shown.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryProgress } from "@prismshadow/penguin-server/api";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-library-machine/contract";
import {
  HistoryBars,
  HistoryLoading,
  HistoryTransferLine,
  HistoryWait,
} from "@prismshadow/penguin-library-session/web/chat/history-loading";
import { S, type MachinesAccount } from "@prismshadow/penguin-web/internal";
import { button, click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

/** The live machines account the rows read, as the test sets it. */
const machines = vi.hoisted(() => ({ account: null as MachinesAccount | null }));
vi.mock("@prismshadow/penguin-web/test/machines", async (importActual) => {
  const actual = await importActual<typeof import("@prismshadow/penguin-web/test/machines")>();
  return { ...actual, useMachines: () => machines.account! };
});

/** The account once it has answered: machine `m1`, connected, under the alias `box`. */
function answered(): MachinesAccount {
  const machine = {
    id: "ssh:box",
    alias: "box",
    machineId: "m1",
    member: true,
    local: false,
    connection: { pid: 1 },
    keepConnected: true,
    api: null,
    status: null,
  } as unknown as MachineInfo;
  const state = {
    machines: [machine],
    imageVersion: null,
    job: null,
  } as unknown as MachinesResponse;
  return { state, settled: true, error: null, refresh: async () => {}, accept: () => {} };
}

const unanswered = (): MachinesAccount => ({
  state: null,
  settled: false,
  error: null,
  refresh: async () => {},
  accept: () => {},
});

beforeEach(() => {
  // Fake time that also moves with real time: the DOM helpers settle on a zero-delay timer.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  machines.account = answered();
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
});

const KIB = 1024;
const progress = (waiting: HistoryProgress["waiting"] = null): HistoryProgress => ({
  phase: "window",
  machineId: "m1",
  doneBytes: 120 * KIB,
  totalBytes: 380 * KIB,
  doneLines: 40,
  totalLines: 120,
  waiting,
});

const bar = (container: HTMLElement) => container.querySelector('[role="progressbar"]');
const words = S.chat.historyTransfer;

/** How long the bars hold back from the frame they are mounted on, in ms. */
const heldBack = (container: HTMLElement) => {
  const bars = container
    .querySelector('[data-slot="skeleton"]')
    ?.closest<HTMLElement>(".animate-in");
  return bars ? parseFloat(bars.style.animationDelay) : null;
};

describe("the transcript's place while history loads", () => {
  it("shows no bar for a read of a few frames, and keeps the bars that stood for the record", async () => {
    const page = (waiting: boolean, key: string) =>
      h(HistoryWait, { waiting, children: waiting ? h(HistoryBars, { key }) : null });
    const { container, rerender } = await mount(page(true, "record"));
    const first = heldBack(container)!;
    expect(first).toBeGreaterThan(100);
    expect(container.querySelector(".fill-mode-backwards.fade-in-0")).not.toBeNull();

    await run(() => vi.advanceTimersByTime(400));
    await rerender(page(true, "messages"));
    expect(heldBack(container)).toBeLessThan(first - 390);

    await rerender(page(false, "messages"));
    expect(heldBack(container)).toBeNull();
    await rerender(page(true, "another"));
    expect(heldBack(container)).toBeGreaterThan(100);
  });

  it("shows the skeleton for a second, then names the machine and how far its messages have come", async () => {
    const { container } = await mount(
      h(HistoryLoading, {
        projectId: "p",
        sessionId: "s1",
        progress: progress(),
        onRetryNow: () => {},
      }),
    );
    expect(bar(container)).toBeNull();
    await run(() => vi.advanceTimersByTime(1_000));
    expect(container.textContent).toContain(words.window("box"));
    expect(container.textContent).toContain("120 / 380 KB");
    expect(bar(container)?.getAttribute("aria-valuenow")).toBe(String(120 * KIB));
    expect(bar(container)?.getAttribute("aria-valuemax")).toBe(String(380 * KIB));
  });

  it("waits for the machines account before the row, so the machine is named from its first frame", async () => {
    machines.account = unanswered();
    // A fresh element per render, as a parent re-rendering on the account's change makes.
    const element = () =>
      h(HistoryLoading, {
        projectId: "p",
        sessionId: "s1",
        progress: progress(),
        onRetryNow: () => {},
      });
    const { container, rerender } = await mount(element());
    await run(() => vi.advanceTimersByTime(3_000));
    expect(bar(container)).toBeNull();
    expect(container.textContent).not.toContain(words.window(null));
    machines.account = answered();
    await rerender(element());
    expect(container.textContent).toContain(words.window("box"));
  });

  it.each([
    ["not_connected", words.reconnecting(2, 5), words.asking(2, 5)],
    ["unreachable", words.unreachable("box", 2, 5), words.asking(2, 5)],
    ["retrying", words.asking(2, 5), words.reconnecting(2, 5)],
  ] as const)(
    "says how the link stands while the hub waits (%s), the attempt out of the most, and Retry now reads the window again",
    async (reason, said, notSaid) => {
      const onRetryNow = vi.fn();
      // The attempt is due: the row says what it is doing rather than counting down.
      const waiting = { reason, attempt: 2, maxAttempts: 5, nextAt: Date.now() - 1 };
      const { container } = await mount(
        h(HistoryLoading, {
          projectId: "p",
          sessionId: "s1",
          progress: progress(waiting),
          onRetryNow,
        }),
      );
      await run(() => vi.advanceTimersByTime(1_000));
      expect(container.textContent).toContain(said);
      expect(container.textContent).not.toContain(notSaid);
      await click(button(words.retryNow));
      expect(onRetryNow).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the skeleton for a conversation on this server", async () => {
    const { container } = await mount(
      h(HistoryLoading, { projectId: "p", sessionId: "s1", progress: null, onRetryNow: () => {} }),
    );
    await run(() => vi.advanceTimersByTime(5_000));
    expect(bar(container)).toBeNull();
    expect(container.textContent).toBe("");
  });
});

describe("the line at the transcript's top while a read runs behind it", () => {
  it("says nothing for a second, then how far the older window has come, and goes with the read", async () => {
    const reading = h(HistoryTransferLine, { loading: true, older: progress(), fill: null });
    const { container, rerender } = await mount(reading);
    await run(() => vi.advanceTimersByTime(900));
    expect(container.textContent).toBe("");
    await run(() => vi.advanceTimersByTime(100));
    expect(container.textContent).toContain(S.chat.loadingEarlier);
    expect(container.textContent).toContain("120 / 380 KB");
    await rerender(h(HistoryTransferLine, { loading: false, older: null, fill: null }));
    expect(container.textContent).toBe("");
  });

  it("says the server's wait on the machine in the same line, keeping the amount and the bar", async () => {
    const line = (waiting: HistoryProgress["waiting"]) =>
      h(HistoryTransferLine, { loading: true, older: progress(waiting), fill: null });
    const { container, rerender } = await mount(line(null));
    await run(() => vi.advanceTimersByTime(1_000));
    const transfer = () => container.querySelector("[data-transfer]");
    const before = transfer();
    await rerender(
      line({ reason: "retrying", attempt: 2, maxAttempts: 5, nextAt: Date.now() - 1 }),
    );
    expect(transfer()).toBe(before);
    expect(container.textContent).toContain(words.asking(2, 5));
    expect(container.textContent).toContain("120 / 380 KB");
    expect(bar(container)?.getAttribute("aria-valuenow")).toBe(String(120 * KIB));
    expect(container.querySelector("[data-retry-phase]")).toBeNull();
  });

  it("says a slow machine in the same line with no countdown, and lets it go when data arrives", async () => {
    const line = (waiting: HistoryProgress["waiting"]) =>
      h(HistoryTransferLine, { loading: true, older: progress(waiting), fill: null });
    const { container, rerender } = await mount(line(null));
    await run(() => vi.advanceTimersByTime(1_000));
    const before = container.querySelector("[data-transfer]");
    await rerender(line({ reason: "slow", attempt: 0, maxAttempts: 0, nextAt: 0 }));
    expect(container.querySelector("[data-transfer]")).toBe(before);
    expect(container.textContent).toContain(words.slow("box"));
    expect(container.textContent).not.toContain(words.asking(0, 0));
    await rerender(line(null));
    expect(container.querySelector("[data-transfer]")).toBe(before);
    expect(container.textContent).not.toContain(words.slow("box"));
    expect(container.textContent).toContain(S.chat.loadingEarlier);
  });
});

describe("the line names the machine only once the machines list has answered", () => {
  it("says nothing until then, so its words never change when the name arrives", async () => {
    machines.account = unanswered();
    const line = () =>
      h(HistoryTransferLine, {
        loading: true,
        older: progress({ reason: "slow", attempt: 0, maxAttempts: 0, nextAt: 0 }),
        fill: null,
      });
    const { container, rerender } = await mount(line());
    await run(() => vi.advanceTimersByTime(3_000));
    expect(container.textContent).toBe("");
    machines.account = answered();
    await rerender(line());
    expect(container.textContent).toContain(words.slow("box"));
  });
});

describe("waits that retry nothing", () => {
  it("say a slow machine under the pane's row with no countdown and no Retry now", async () => {
    const { container } = await mount(
      h(HistoryLoading, {
        projectId: "p",
        sessionId: "s1",
        progress: progress({ reason: "slow", attempt: 0, maxAttempts: 0, nextAt: 0 }),
        onRetryNow: () => {},
      }),
    );
    await run(() => vi.advanceTimersByTime(1_000));
    expect(container.textContent).toContain(words.slow("box"));
    expect(container.querySelector("[data-retry-countdown]")).toBeNull();
    expect(container.textContent).not.toContain(words.retryNow);
  });

  it("say a reason this build does not know in neutral words", async () => {
    const unknown = {
      reason: "rebalancing",
      attempt: 0,
      maxAttempts: 0,
      nextAt: 0,
    } as unknown as NonNullable<HistoryProgress["waiting"]>;
    const { container } = await mount(
      h(HistoryLoading, {
        projectId: "p",
        sessionId: "s1",
        progress: progress(unknown),
        onRetryNow: () => {},
      }),
    );
    await run(() => vi.advanceTimersByTime(1_000));
    expect(container.textContent).toContain(words.waitingOther);
    expect(container.textContent).not.toContain(words.asking(0, 0));
  });
});
