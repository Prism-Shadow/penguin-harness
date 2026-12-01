/** @vitest-environment jsdom */
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-server/api";
import { useOfflineSessionHistory } from "@prismshadow/penguin-library-machine/web/offline-history";
import type { ChatOfflineRead } from "@prismshadow/penguin-web-plugin";
import { forgetSessionMachines, rememberSessionMachine } from "../src/lib/session-machines";
import { publishServersAccount } from "../src/state/servers";
import { mount, unmountAll } from "./helpers/dom";

const { open, machines } = vi.hoisted(() => ({
  open: vi.fn(() => ({ close: vi.fn() })),
  machines: { list: [] as MachineInfo[] },
}));
vi.mock("../src/api/sse", async (original) => ({
  ...(await original<typeof import("../src/api/sse")>()),
  openHistoryStream: open,
}));

/** Publishes the machines list as the account the servers seam holds. */
const setMachines = (list: MachineInfo[]) => {
  machines.list = list;
  publishServersAccount({
    state: {
      machines: list,
      imageVersion: null,
      job: null,
      jobs: [],
    } as unknown as MachinesResponse,
    settled: true,
    error: null,
    refresh: async () => {},
    accept: () => {},
  });
};

type Read = ChatOfflineRead;
const reconnect = vi.fn();
const empty: never[] = [];
function Display({ session, read }: { session: string; read: Read }) {
  const reading = useOfflineSessionHistory("p", "u", session, read, empty);
  return createElement("div", {}, reading?.alias ?? "live");
}
const readFor = (sessionId: string): Read => ({
  sessionId,
  machineId: null,
  held: false,
  loading: true,
  failed: false,
  failureCause: null,
  waitingReason: null,
  retry: () => {},
  reconnect,
});

beforeEach(() => {
  open.mockClear();
  reconnect.mockClear();
  rememberSessionMachine("remote", "box");
});
afterEach(async () => {
  await unmountAll();
  forgetSessionMachines();
  setMachines([]);
});

it("believes a session's confirmed disconnect even while the machine list still shows a connection", async () => {
  setMachines([
    { machineId: "box", alias: "studio", connection: { pid: 1 }, local: false },
  ] as MachineInfo[]);
  forgetSessionMachines();
  const read = { ...readFor("remote"), machineId: "box" };
  const ui = await mount(createElement(Display, { session: "remote", read }));
  expect(ui.container.textContent).toBe("live");
  await ui.rerender(
    createElement(Display, {
      session: "remote",
      read: { ...read, waitingReason: "not_connected" },
    }),
  );
  expect(ui.container.textContent).toBe("studio");
  expect(open).toHaveBeenCalledWith("remote", { kind: "cached" }, expect.anything(), "box");
});

it("keeps a local conversation live when the machine list contains an uninstalled entry", async () => {
  setMachines([
    { machineId: null, alias: "unused", connection: null, local: false },
  ] as MachineInfo[]);
  const ui = await mount(createElement(Display, { session: "here", read: readFor("here") }));
  expect(ui.container.textContent).toBe("live");
  expect(open).not.toHaveBeenCalled();
});

it("keeps the open transcript on disconnect and starts fresh subscriptions once upon reconnection", async () => {
  const machine = {
    machineId: "box",
    alias: "studio",
    connection: null,
    local: false,
  } as MachineInfo;
  setMachines([machine]);
  const read = { ...readFor("remote"), loading: false };
  const ui = await mount(createElement(Display, { session: "remote", read }));
  expect(ui.container.textContent).toBe("studio");
  expect(open).not.toHaveBeenCalled();
  setMachines([{ ...machine, connection: { pid: 1 } } as MachineInfo]);
  await ui.rerender(createElement(Display, { session: "remote", read }));
  await ui.rerender(createElement(Display, { session: "remote", read }));
  expect(reconnect).toHaveBeenCalledTimes(1);
});
