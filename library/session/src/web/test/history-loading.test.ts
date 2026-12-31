// @vitest-environment jsdom
/**
 * The transcript's place while a conversation's history loads, and the line at its top while a
 * read runs behind it (features/chat/history-loading.tsx).
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryProgress } from "@prismshadow/penguin-server/api";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-library-machine/contract";
import {
  HistoryLoading,
  HistoryTransferLine,
} from "@prismshadow/penguin-library-session/web/chat/history-loading";
import { S, type MachinesAccount } from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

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

describe("the transcript's place while history loads", () => {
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
});
