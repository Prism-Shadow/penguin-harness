// @vitest-environment jsdom
/**
 * What becomes of a message whose answer never came (sent-draft.ts `whereArrived`), asked before
 * its text can be sent again. The same in a browser: packages/web/e2e/message-once.spec.mjs.
 *
 * - Given the server took it, the page learns where it is by the key it was sent under.
 * - Given the server has been running since before it was sent and has no such key, it was not
 *   taken, whatever the transcript says in the same words. It is asked twice: a server that hung
 *   can read the question before the message, which came over another connection.
 * - Given a server that started since, or one too old for keys, the transcript is read afresh and
 *   says so, or nobody can say.
 * - Given a server that is out of reach or still starting, the page asks until it answers, and
 *   stops when it is left.
 * - Given a first message, the question goes to the machine its new Session is on. Only a message
 *   in that Session's transcript says that it arrived: its row says "started" before the run has
 *   written anything, and a server that ends in between has lost the message. A transcript whose
 *   end reaches back only into the run it began has it further up.
 * - Given the same message from the same draft, its key is the same; anything else in it, another
 *   destination or another draft makes it another message.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  messageKey,
  sendingMark,
  whereArrived,
} from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch, FetchRequest } from "@prismshadow/penguin-web/test-helpers/fetch";

const HERE = "session-a";
const ASK = `/api/sessions/${HERE}/sent/k`;
const NOW = Date.parse("2026-12-23T10:00:00.000Z");
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

const sent = { sentAt: at(-10), text: "go on", skills: [], attachments: ["tray-1"] };
const mark = sendingMark(sent, { key: "k", body: "go on", after: NOW - 60_000 });
const landed = { sessionId: HERE, attachments: ["tray-1"] };
const said = (text: string, seconds: number) => ({
  type: "model_msg",
  timestamp: at(seconds),
  payload: { type: "text", role: "user", text },
});

let server: FakeFetch;
let keptMs: number;
let taken: object | undefined;
let transcript: object[];
const answer = (request: FetchRequest): Response => {
  if (request.path === ASK) return json({ ...(taken ? { taken } : {}), keptMs });
  if (request.path === `/api/sessions/${HERE}/messages`) return json({ messages: transcript });
  return apiError(404, "not_found");
};
const asked = () => server.requests.map((r) => r.path);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  keptMs = 3_600_000;
  taken = undefined;
  transcript = [said("go on", -300)];
  server = stubFetch(answer);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a message whose answer never came", () => {
  it("is where the server says it took it", async () => {
    taken = { sessionId: "session-healed" };
    expect(await whereArrived(mark, HERE)).toEqual({ ...landed, sessionId: "session-healed" });
    expect(asked()).toEqual([ASK]);
  });

  it("was not taken when a server that would know has no such key", async () => {
    transcript.push(said("go on", -5));
    const fate = whereArrived(mark, HERE);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await fate).toBe("not-taken");
    expect(asked()).toEqual([ASK, ASK]);
  });

  it("is where a server says that had read the question before the message", async () => {
    const fate = whereArrived(mark, HERE);
    await vi.advanceTimersByTimeAsync(1_000);
    taken = { sessionId: HERE };
    await vi.advanceTimersByTimeAsync(500);
    expect(await fate).toEqual(landed);
  });

  it.each<[string, () => void]>([
    ["started since", () => (keptMs = 2_000)],
    [
      "is too old for keys",
      () => server.answer((r) => (r.path === ASK ? apiError(404, "not_found") : answer(r))),
    ],
  ])("is looked up in the transcript of a server that %s", async (_, given) => {
    given();
    expect(await whereArrived(mark, HERE)).toBe("unknown");
    transcript.push(said("go on", -5));
    expect(await whereArrived(mark, HERE)).toEqual(landed);
  });

  it.each<[string, () => Response]>([
    [
      "is back",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
    [
      "has started",
      () =>
        new Response("penguin-server is starting", {
          status: 503,
          headers: { "retry-after": "1" },
        }),
    ],
  ])("is asked for until the server %s, while the page is there", async (_, down) => {
    taken = { sessionId: HERE };
    let there = true;
    server.answer(down);
    const fate = whereArrived(mark, HERE, () => there);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.requests.length).toBeGreaterThan(2);
    server.answer(answer);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await fate).toEqual(landed);

    server.answer(down);
    const left = whereArrived(mark, HERE, () => there);
    await vi.advanceTimersByTimeAsync(1_000);
    there = false;
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await left).toBe("unknown");
    const before = server.requests.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.requests.length).toBe(before);
  });

  it("is asked for in the Session it began, on that one's machine", async () => {
    const first = sendingMark(sent, { to: "session-new", machineId: "m1", key: "k" });
    keptMs = 0;
    transcript = [];
    let page: object | undefined;
    const row = { sessionId: "session-new", status: "idle", title: "go on", hasTrace: false };
    server.answer((r) =>
      r.path.endsWith("/sent/k")
        ? json({ keptMs })
        : json(r.path.endsWith("/messages") ? { messages: transcript, page } : { session: row }),
    );
    expect(await whereArrived(first)).toBe("unknown");
    transcript.push(said("go on", -5));
    server.requests.length = 0;
    expect(await whereArrived(first)).toEqual({ ...landed, sessionId: "session-new" });
    expect(server.requests.map((r) => [r.machine, r.path])).toEqual([
      ["m1", "/api/sessions/session-new/sent/k"],
      ["m1", "/api/sessions/session-new/messages"],
    ]);
    // A long run: the end of the transcript begins at one of its steps.
    transcript = [];
    page = { before: "0:3", earlierTurns: 0, units: 1 };
    expect(await whereArrived(first)).toEqual({ ...landed, sessionId: "session-new" });
    // Never posted: nobody has it.
    expect(await whereArrived(sendingMark(sent))).toBe("not-taken");
  });
});

it("keeps its key for the same message, and for no other", () => {
  const key = (over: object = {}, words = "go on", to = HERE, draft = "d1") =>
    messageKey(draft, to, words, { ...sent, ...over });
  expect(key()).toBe(key());
  expect(key()).toMatch(/^[\w.-]{1,128}$/);
  const others = [
    key({}, "go on!"),
    key({}, "go on", "session-b"),
    key({}, "go on", HERE, "d2"),
    key({ skills: ["pdf"] }),
    key({ attachments: [] }),
    key({ goal: true }),
  ];
  expect(new Set([key(), ...others]).size).toBe(others.length + 1);
});
