/**
 * A machine that answers none of a reload's questions rests, then is probed with one
 * (state/sessions.tsx `resting`).
 *
 * A reload asks each machine about every Agent at once; asked again on every reload, a
 * machine whose relay is down holds the Agent count's worth of calls per wave — the fan-out
 * behind 2026-09-28's ERR_INSUFFICIENT_RESOURCES. The store is exercised directly (node, no
 * DOM); the API module is mocked at the seam.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionBatchPageRequest, SessionsResponse } from "@prismshadow/penguin-server/api";
import { SocketTimeoutError } from "../src/api/socket";
import { overrideApiSocket } from "./socket-stand-in";
import { MACHINE_REST_MIN_MS, createSessionsStore } from "../src/state/sessions";

const COUNTS = { active: 0, background: 0, archived: 0 };
const OK: SessionsResponse = { sessions: [], counts: COUNTS };
const AGENTS = ["a1", "a2", "a3"];

/** Whether m1 answers; this server always does. */
let m1Answers = false;
let calls: Array<{ machineId: string | null; requests: SessionBatchPageRequest[] }> = [];
let answerBatch: (
  machineId: string | null,
  requests: SessionBatchPageRequest[],
) => Promise<{
  status: number;
  headers: Record<string, string>;
  body: unknown;
}>;

const askedOf = (machineId: string | null) =>
  calls.filter((c) => c.machineId === machineId).reduce((total, c) => total + c.requests.length, 0);

beforeEach(() => {
  vi.useFakeTimers();
  m1Answers = false;
  calls = [];
  answerBatch = async (machineId, requests) => {
    if (machineId === "m1" && !m1Answers) throw new SocketTimeoutError(true);
    return {
      status: 200,
      headers: { "content-type": "application/json" },
      body: {
        results: requests.map(({ agentId }) => ({ agentId, ok: true as const, ...OK })),
      },
    };
  };
  overrideApiSocket({
    call: async (_method, url, opts) => {
      const parsed = new URL(url, "http://localhost");
      const routed = /^\/server\/([^/]+)(\/.*)$/.exec(parsed.pathname);
      const machineId = routed ? decodeURIComponent(routed[1]!) : null;
      const { requests } = opts?.body as { requests: SessionBatchPageRequest[] };
      calls.push({ machineId, requests });
      return answerBatch(machineId, requests);
    },
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function storeWithMachine() {
  const store = createSessionsStore();
  store.setState({ projectId: "p", agentIds: AGENTS, machineIds: ["m1"] });
  return store;
}

describe("a machine that answers nothing", () => {
  it("is left out of the next reload, while this server is still asked about every Agent", async () => {
    const store = storeWithMachine();
    await store.getState().reload();
    expect(askedOf("m1")).toBe(3);
    calls = [];
    await store.getState().reload();
    expect(askedOf("m1")).toBe(0);
    expect(askedOf(null)).toBe(3);
  });

  it("is probed with ONE question when its rest is over, and rests twice as long when that fails", async () => {
    const store = storeWithMachine();
    await store.getState().reload();
    calls = [];
    await vi.advanceTimersByTimeAsync(MACHINE_REST_MIN_MS); // the booked reload probes
    expect(askedOf("m1")).toBe(1);
    calls = [];
    await vi.advanceTimersByTimeAsync(MACHINE_REST_MIN_MS); // still resting: 2 × the first rest
    await store.getState().reload();
    expect(askedOf("m1")).toBe(0);
    await vi.advanceTimersByTimeAsync(MACHINE_REST_MIN_MS);
    expect(askedOf("m1")).toBe(1);
  });

  it("is asked about every Agent again once the probe is answered", async () => {
    const store = storeWithMachine();
    await store.getState().reload();
    m1Answers = true;
    calls = [];
    await vi.advanceTimersByTimeAsync(MACHINE_REST_MIN_MS); // probe answers → the full round
    expect(askedOf("m1")).toBe(1 + 3);
    calls = [];
    await store.getState().reload();
    expect(askedOf("m1")).toBe(3);
  });

  it("a machine that answers about one Agent (404 on the rest) is not resting", async () => {
    answerBatch = async (machineId, requests) => ({
      status: 200,
      headers: { "content-type": "application/json" },
      body: {
        results: requests.map((request) =>
          machineId === "m1" && request.agentId !== "a1"
            ? { agentId: request.agentId, ok: false as const, reason: "absent" as const }
            : { agentId: request.agentId, ok: true as const, ...OK },
        ),
      },
    });
    const store = storeWithMachine();
    await store.getState().reload();
    calls = [];
    await store.getState().reload();
    expect(askedOf("m1")).toBe(3);
  });
});
