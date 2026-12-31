/**
 * Given the chat start that Agents build from,
 * when a question is asked, then it stands in its chat, and the answer when the Agent has ended.
 * When the Agent can't be reached, then the question is kept as failed and can be asked again.
 * When an answer is stopped, then what was written is kept, whatever the Session says later.
 * When two windows ask in one chat at once, then one question is taken and the other refused.
 */
import { beforeEach, expect, it, vi } from "vitest";
import start from "../skills/penguin-plugin/starts/chat/index.js";

type Answer = { status?: number; body: { error?: string; chats: Chat[] } };
type Chat = {
  id: string;
  title: string;
  unread: boolean;
  turns: { id: string; ask: string; answer: string; state: string }[];
};
let state: { chats: Chat[] } | null;
let result: { status: string; text: string };
let ask: (method: string, path: string, body?: unknown) => Promise<Answer>;
const createSession = vi.fn(async (_options: unknown) => ({ sessionId: "s1" }));
const run = vi.fn(async (_id: string, _input: { text: string }[]) => {});
const chats = async () => (await ask("GET", "/chats")).body.chats;

beforeEach(() => {
  state = null;
  result = { status: "running", text: "" };
  vi.clearAllMocks();
  const host = {
    getState: () => state,
    setState: async (next: typeof state) => void (state = next),
    createSession,
    run,
    sessionResult: async () => result,
    sessionTitle: () => null,
    log: () => {},
  };
  const { main } = start.modules.Workbench.create({ use: { host } } as never).api;
  ask = (method, path, body) => main.handle({ method, path, body, query: {} } as never) as never;
});

it("has no chats while nothing was asked, and refuses an empty question", async () => {
  expect(await chats()).toEqual([]);
  expect(await ask("POST", "/chats/a/turns", { text: " " })).toEqual({
    status: 400,
    body: { error: "text" },
  });
  expect(await ask("POST", "/chats/a/retry")).toEqual({ status: 404, body: { error: "gone" } });
  expect(await chats()).toEqual([]);
});

it("shows the answer once the Agent has ended", async () => {
  await ask("POST", "/chats/a/turns", { id: "1", text: "Find a title" });
  expect(createSession).toHaveBeenCalledWith({ approvalMode: "deny-all" });
  expect((await chats())[0]).toMatchObject({
    title: "Find a title",
    turns: [{ state: "running" }],
  });
  result = { status: "completed", text: "Red and round" };
  expect((await chats())[0]).toMatchObject({
    unread: true,
    turns: [{ ask: "Find a title", answer: "Red and round", state: "done" }],
  });
  // The next question goes into the same Session, without the first one's introduction.
  await ask("POST", "/chats/a/turns", { id: "2", text: "Shorter" });
  expect(createSession).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenLastCalledWith("s1", [{ text: "Shorter" }]);
});

it("keeps a question that didn't reach the Agent, and asks it again", async () => {
  run.mockRejectedValueOnce(new Error("no model"));
  await ask("POST", "/chats/a/turns", { id: "1", text: "Find a title" });
  expect((await chats())[0]?.turns).toMatchObject([{ ask: "Find a title", state: "failed" }]);
  await ask("POST", "/chats/a/retry");
  expect((await chats())[0]?.turns).toMatchObject([{ ask: "Find a title", state: "running" }]);
});

it("keeps what was written when it is stopped", async () => {
  await ask("POST", "/chats/a/turns", { id: "1", text: "Find a title" });
  await ask("POST", "/chats/a/stop", { text: "Red and" });
  result = { status: "failed", text: "" };
  expect((await chats())[0]).toMatchObject({
    unread: false,
    turns: [{ answer: "Red and", state: "stopped" }],
  });
});

it("takes one of two questions that come at once", async () => {
  const both = await Promise.all([
    ask("POST", "/chats/a/turns", { id: "1", text: "From here" }),
    ask("POST", "/chats/a/turns", { id: "2", text: "From there" }),
  ]);
  expect(both.map(({ status }) => status)).toEqual([undefined, 409]);
  expect((await chats())[0]?.turns).toHaveLength(1);
});

it("brings a deleted chat back", async () => {
  await ask("POST", "/chats/a/turns", { id: "1", text: "Find a title" });
  await ask("PUT", "/chats/a", { removed: true });
  expect(await chats()).toEqual([]);
  await ask("PUT", "/chats/a", { removed: false });
  expect(await chats()).toHaveLength(1);
});
