// The handler part of ask-agent.tsx: starts an Agent's turn, keeps the job, gives back its answer.
// Copy it beside index.ts as agent-jobs.ts, and in `create({ use })` there:
//
//   const agent = agentJobs(use.host);
//   …in handle(req):  const answer = await agent.handle(req);  if (answer) return answer;
//
// Replace `prompt`, and what a job keeps. Everything else the app stores goes through `agent.change`
// too: `change((state) => ({ ...state, orders }))`. Two ways of writing would lose each other's changes.
import type {
  WorkbenchHost,
  WorkbenchRequest,
  WorkbenchResponse,
} from "@prismshadow/penguin-server/plugin";

type Job = {
  id: string;
  question: string;
  status: "running" | "completed" | "failed";
  /** When the last try began, in milliseconds. */
  startedAt: number;
  sessionId?: string;
  text?: string;
};
type State = { jobs?: Job[] } & Record<string, unknown>;

/** What the Agent is told. The whole answer has to stand in its last message. */
const prompt = (question: string) =>
  `Answer the request below. Put the complete answer into your final message, as Markdown.\n\n${question}`;

export function agentJobs(host: WorkbenchHost) {
  const state = () => (host.getState() as State | null) ?? {};
  const jobs = () => state().jobs ?? [];
  // One change after the other, each on the newest state.
  let last: Promise<unknown> = Promise.resolve();
  const change = (edit: (now: State) => State) =>
    (last = last.catch(() => {}).then(() => host.setState(edit(state()))));

  /** Starts a turn; it is not waited for. A try that can't start is a failed job, not a lost one. */
  async function start(id: string, question: string): Promise<Job> {
    const job = { id, question, startedAt: Date.now() };
    try {
      const { sessionId } = await host.createSession();
      await host.run(sessionId, [{ text: prompt(question) }]);
      return { ...job, status: "running", sessionId };
    } catch (error) {
      host.log(`A turn didn't start: ${String(error)}`);
      return { ...job, status: "failed" };
    }
  }
  /** Looks how the running ones stand, and keeps what has ended. */
  async function settle() {
    const ended = new Map<string, Partial<Job>>();
    for (const { sessionId, status } of jobs()) {
      if (status !== "running" || !sessionId) continue;
      const result = await host.sessionResult(sessionId);
      if (result.status === "completed")
        ended.set(sessionId, { status: "completed", text: result.text });
      if (result.status === "failed") ended.set(sessionId, { status: "failed" });
    }
    if (ended.size > 0)
      await change((now) => ({
        ...now,
        jobs: now.jobs?.map((job) => ({ ...job, ...ended.get(job.sessionId ?? "") })),
      }));
  }

  /** Answers `/jobs`, `/jobs/<id>/retry`; null for every other path. */
  async function handle(req: WorkbenchRequest): Promise<WorkbenchResponse | null> {
    if (req.path === "/jobs" && req.method === "GET") {
      await settle();
      return { body: { jobs: jobs() } };
    }
    if (req.path === "/jobs" && req.method === "POST") {
      const question = String((req.body as { question?: unknown } | null)?.question ?? "").trim();
      if (!question) return { status: 400, body: { error: "question" } };
      const job = await start(crypto.randomUUID(), question);
      await change((now) => ({ ...now, jobs: [job, ...(now.jobs ?? [])] }));
      return { body: { job } };
    }
    const id = /^\/jobs\/([\w-]+)\/retry$/.exec(req.path)?.[1];
    if (id && req.method === "POST") {
      const old = jobs().find((job) => job.id === id);
      if (old?.status !== "failed") return { status: 409, body: { error: "notFailed" } };
      const job = await start(id, old.question);
      await change((now) => ({
        ...now,
        jobs: now.jobs?.map((one) => (one.id === id ? job : one)),
      }));
      return { body: { job } };
    }
    return null;
  }
  return { handle, change };
}
