/**
 * Given the handler part of the `ask-agent` composition and a host whose Sessions answer as told,
 * when somebody asks, then the job is kept with its Session, its answer once the turn has ended,
 * and as failed when the turn failed or never started; a second try takes the failed one's place.
 * What else the app stores through `change` stays beside the jobs.
 */
import { beforeEach, expect, it } from "vitest";
import { agentJobs } from "../skills/penguin-plugin/compositions/ask-agent-handler.js";

let state: unknown;
let results: Record<string, { status: string; text: string; error: string | null }>;
let refuses: boolean;
let agent: ReturnType<typeof agentJobs>;
const ask = async (method: string, path: string, body?: unknown) =>
  (await agent.handle({ method, path, body, query: {}, headers: {} } as never))!;
const jobs = async () =>
  ((await ask("GET", "/jobs")).body as { jobs: Record<string, unknown>[] }).jobs;

beforeEach(() => {
  state = null;
  results = {};
  refuses = false;
  let count = 0;
  agent = agentJobs({
    getState: () => state,
    // Written after a moment, as on disk.
    setState: async (next: unknown) => {
      await new Promise((done) => setTimeout(done, 1));
      state = next;
    },
    createSession: async () => {
      if (refuses) throw new Error("no model");
      const sessionId = `s${++count}`;
      results[sessionId] = { status: "running", text: "", error: null };
      return { sessionId };
    },
    run: async () => ({ queued: false }),
    sessionResult: async (id: string) => results[id],
    log: () => {},
  } as never);
});

it("keeps a job while it runs, and its answer", async () => {
  await ask("POST", "/jobs", { question: " Which paper? " });
  expect(await jobs()).toMatchObject([
    { question: "Which paper?", status: "running", sessionId: "s1" },
  ]);
  results.s1 = { status: "completed", text: "Brown", error: null };
  expect(await jobs()).toMatchObject([{ status: "completed", text: "Brown" }]);
});

it("tries a failed one again in its place", async () => {
  await ask("POST", "/jobs", { question: "A" });
  await ask("POST", "/jobs", { question: "B" });
  results.s1 = { status: "failed", text: "", error: "stopped" };
  const [b, a] = await jobs();
  expect([b!.status, a!.status]).toEqual(["running", "failed"]);
  expect((await ask("POST", `/jobs/${String(b!.id)}/retry`)).status).toBe(409);
  await ask("POST", `/jobs/${String(a!.id)}/retry`);
  expect(await jobs()).toMatchObject([
    { question: "B", sessionId: "s2" },
    { id: a!.id, question: "A", status: "running", sessionId: "s3" },
  ]);
});

it("keeps the question when the turn can't start", async () => {
  refuses = true;
  await ask("POST", "/jobs", { question: "A" });
  expect(await jobs()).toMatchObject([{ question: "A", status: "failed" }]);
  expect((await ask("POST", "/jobs", {})).status).toBe(400);
});

it("loses no change that is made at the same time", async () => {
  await Promise.all([
    ask("POST", "/jobs", { question: "A" }),
    ask("POST", "/jobs", { question: "B" }),
    agent.change((now) => ({ ...now, notes: ["kept"] })),
  ]);
  expect(state).toMatchObject({ jobs: [{}, {}], notes: ["kept"] });
});

it("leaves other paths to the app", async () => {
  expect(await agent.handle({ method: "GET", path: "/orders" } as never)).toBeNull();
});
