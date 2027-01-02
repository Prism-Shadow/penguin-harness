/**
 * What the persistent-goal suites drive: a real core Session with the shipped goal plugin and a
 * scripted model, under a SessionManager. The model's edits to the goal file's `status` are made
 * here at the moment its request arrives, the way its own tool call would make them. The work a
 * goal waits for is real too: a background command that ends when the test releases it, or a
 * subagent whose answer the test holds back.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { expect } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import {
  createAgent,
  installPlugin,
  libraryPlugin,
  saveProjectConfig,
  sessionScratchpadDir,
  systemConfigPath,
  userText,
} from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import type { GoalStateView } from "@prismshadow/penguin-library-session/contract";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import {
  SessionManager,
  createCoreSessionLoader,
} from "@prismshadow/penguin-library-platform/session-manager";
import { makeTempRoot, waitFor } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";

const PROJECT = "p1";
const AGENT = "goal_agent";
export const OBJECTIVE = "Improve validation accuracy in at most two candidate attempts.";

/** Opens the prompt of the subagent a goal rests on, so its requests are told apart. */
export const REVIEW = "REVIEW-CANDIDATE";
/** How a compaction asks for its summary: core's own words, in no other request. */
const COMPACTION = "Compact the transcript above into a hand-off";

/** One answer of the goal's Session: the reply, the `status` the model writes meanwhile, and what else happens before the reply comes. */
export interface Step {
  reply: MockReply | (() => MockReply);
  status?: string;
  meanwhile?: () => Promise<void>;
}

/** A tool call as a reply. */
export const call = (name: string, input: Record<string, unknown>): MockReply => ({
  toolUse: { id: `toolu_${Math.random().toString(36).slice(2)}`, name, input },
});
export const command = (cmd: string, input: Record<string, unknown> = {}): MockReply =>
  call("exec_command", { cmd, ...input });
/** An evaluation: waits for the test's release, then prints its result. */
export const EVALUATION =
  'while [ ! -f release ]; do sleep 0.02; done; echo "accuracy 85%, tokens 1200"';
/** A requirement the user adds while the goal is live. */
export const CONSTRAINT = "The candidate must use no more tokens than the baseline.";

/** Has the Project offer one model alone, which the scripted one answers for. */
const configureModel = (root: string, url: string, modelId: string): Promise<void> =>
  saveProjectConfig(root, PROJECT, {
    default_model: { provider: "custom", model_id: modelId },
    models: [
      {
        provider: "custom",
        model_id: modelId,
        context_window: 200_000,
        api_key: "sk-mock",
        base_url: url,
      },
    ],
  });

export class GoalSession {
  /** What the model answers the goal's Session, request by request; past the end, plain text. */
  readonly script: Step[] = [];
  /** What the subagent does before it answers, if anything: its first replies. */
  readonly reviewer: MockReply[] = [];
  /** The goal's states as the Session's channel gave them, oldest first. */
  readonly states: GoalStateView[] = [];
  manager!: SessionManager;
  /** The goal Session's own requests, as the text each one sent; a compaction's are left out. */
  readonly requests: string[] = [];
  compactions = 0;
  /** What happens while a compaction's request is answered, and as soon as the compaction is over. */
  whileCompacting?: () => Promise<void>;
  onCompacted?: () => void;
  private readonly reviews: Array<{ answered: Promise<void>; answer: () => void }> = [];

  private constructor(
    readonly root: string,
    readonly workspace: string,
    private readonly mock: MockLLM,
    private readonly db: DatabaseSync,
    readonly sessions: SessionsRepo,
    private readonly channels: ChannelHub,
    readonly row: SessionRow,
  ) {}

  static async open(opts: { compactAfterTurns?: number } = {}): Promise<GoalSession> {
    const root = await makeTempRoot();
    let goal: GoalSession | null = null;
    /** Per request, what its answer waits for. */
    const holds = new Map<number, Promise<void> | undefined>();
    const mock = await startMockLLM(
      (n) => {
        const { reply, hold } = goal!.answer(mock.requests[n - 1]!);
        holds.set(n, hold);
        return reply;
      },
      (n) => holds.get(n),
    );
    await configureModel(root, mock.url, MOCK_MODEL_ID);
    const agent = await createAgent({ root, projectId: PROJECT, agentId: AGENT });
    await installPlugin(root, PROJECT, AGENT, libraryPlugin("goal")!);
    if (opts.compactAfterTurns !== undefined) {
      const file = systemConfigPath(root, PROJECT, AGENT);
      const yaml = await fs.readFile(file, "utf8");
      await fs.writeFile(
        file,
        yaml.replace(/max_session_turns: .*/, `max_session_turns: ${opts.compactAfterTurns}`),
      );
    }
    const workspace = path.join(root, "workspace");
    await fs.mkdir(workspace);
    const session = await agent.createSession({ workspaceDir: workspace });
    const now = new Date().toISOString();
    const row: SessionRow = {
      sessionId: session.sessionId,
      projectId: PROJECT,
      agentId: AGENT,
      modelId: MOCK_MODEL_ID,
      provider: "custom",
      workspace,
      approvalMode: "allow-all",
      title: null,
      createdAt: now,
      lastActiveAt: now,
    };
    const db = openDatabase(":memory:", [SESSION_SCHEMA]);
    const sessions = wire(SessionsRepo, { db: db });
    sessions.insert(row);
    const channels = new ChannelHub();
    goal = new GoalSession(root, workspace, mock, db, sessions, channels, row);
    goal.manager = goal.newManager();
    goal.manager.adopt(row, session);
    channels.get(row.sessionId).subscribe((e) => {
      if (e.event !== "server_event") return;
      const event = JSON.parse(e.data) as { type: string; goal: GoalStateView };
      if (event.type === "goal_state") goal!.states.push(event.goal);
    });
    channels.get(row.sessionId).subscribe((e) => {
      if (e.data.includes('"type":"compaction_end"')) goal!.onCompacted?.();
    });
    return goal;
  }

  async close(): Promise<void> {
    await this.manager.shutdown();
    this.channels.dispose();
    this.db.close();
    await this.mock.close();
    await fs.rm(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  /** The server restarts: background processes die with it, and a new manager loads the Session from its Trace. */
  async restart(): Promise<void> {
    await this.manager.shutdown();
    this.manager = this.newManager();
  }

  private newManager(): SessionManager {
    return new SessionManager({
      sessions: this.sessions,
      channels: this.channels,
      sources: new SessionSources(),
      loader: createCoreSessionLoader(this.root, (projectId, agentId) =>
        createAgent({ root: this.root, projectId, agentId }),
      ),
      recorder: { record: async () => {} },
      log: () => {},
      root: this.root,
    });
  }

  private answer(request: { messages?: unknown[] }): { reply: MockReply; hold?: Promise<void> } {
    const text = requestText(request);
    const [first] = (request.messages ?? []) as Array<{ content?: Array<{ text?: string }> }>;
    if (first?.content?.[0]?.text?.startsWith(REVIEW)) {
      const reply = this.reviewer.shift();
      if (reply !== undefined) return { reply };
      const review = this.nextReview();
      return { reply: "The candidate holds up.", hold: review.answered };
    }
    if (text.includes(COMPACTION)) {
      this.compactions += 1;
      return {
        reply: "[summary]\nWorked on the task.\n[/summary]",
        hold: this.whileCompacting?.(),
      };
    }
    const step = this.script[this.requests.length];
    this.requests.push(text);
    const reply = typeof step?.reply === "function" ? step.reply() : step?.reply;
    const before = async (): Promise<void> => {
      if (step?.status) await this.writeStatus(step.status);
      await step?.meanwhile?.();
    };
    return { reply: reply ?? `reply ${this.requests.length}`, hold: before() };
  }

  private asked = 0;
  private nextReview() {
    return this.review(this.asked++);
  }
  private review(k: number) {
    while (this.reviews.length <= k) {
      let answer: () => void = () => {};
      const answered = new Promise<void>((r) => (answer = r));
      this.reviews.push({ answered, answer });
    }
    return this.reviews[k]!;
  }
  /** Lets the subagent's k-th round (from 0) answer. */
  answerReview(k: number): void {
    this.review(k).answer();
  }

  private scratchpadFile(name: string): string {
    return path.join(sessionScratchpadDir(this.root, PROJECT, AGENT, this.row.sessionId), name);
  }
  private async writeStatus(status: string): Promise<void> {
    const file = this.scratchpadFile("GOAL.json");
    const goal = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
    await fs.writeFile(file, JSON.stringify({ ...goal, status }, null, 2));
  }
  /** The goal as the harness keeps it. */
  async record(): Promise<Record<string, unknown>> {
    return JSON.parse(await fs.readFile(this.scratchpadFile("GOAL.record.json"), "utf8")) as Record<
      string,
      unknown
    >;
  }

  async start(limits: { budget?: number; timeLimit?: number } = {}): Promise<void> {
    await this.manager.startGoal(this.row.sessionId, {
      messages: [userText(OBJECTIVE)],
      objective: OBJECTIVE,
      budget: limits.budget ?? -1,
      persistent: { timeLimit: limits.timeLimit ?? null },
    });
  }
  /** Starts a goal whose first round launches `work` and rests on it. */
  async rest(work: MockReply = command(EVALUATION, { run_in_background: true })): Promise<void> {
    this.script.push({ reply: work }, { reply: "Waiting.", status: "resting" });
    await this.start({ timeLimit: 3600 });
    await this.idle();
    expect(this.states.at(-1)).toMatchObject({ status: "resting", rounds: 1 });
  }
  say(text: string): Promise<unknown> {
    return this.manager.startTask(this.row.sessionId, [userText(text)], { steerIfBusy: true });
  }
  /** Starts a goal, and sends `texts` into its first round while the command that opens it waits for the release. */
  async startAndSay(
    texts: string[],
    limits: { budget?: number; timeLimit?: number } = {},
  ): Promise<void> {
    await this.start(limits);
    await waitFor(() => this.requests.length === 1, 20_000);
    for (const text of texts) await this.say(text);
    await this.release();
  }
  /** Has a resting goal's time run out, without the wait: the next thing that reaches it finds the deadline passed. */
  async expire(): Promise<void> {
    const record = { ...(await this.record()), deadline: new Date().toISOString() };
    await fs.writeFile(this.scratchpadFile("GOAL.record.json"), JSON.stringify(record));
  }
  /** The user switches the model once the one in use is no longer configured: it is asked for no summary, so no compaction marks the new context. */
  async switchModel(): Promise<void> {
    const next = `${MOCK_MODEL_ID}-next`;
    await configureModel(this.root, this.mock.url, next);
    await this.manager.startSwitch(this.row.sessionId, { provider: "custom", modelId: next });
    await this.idle();
  }
  /** Waits until the goal's deadline has passed. */
  pastDeadline(): Promise<void> {
    const deadline = Date.parse(this.states.at(-1)!.persistent!.deadline!);
    return waitFor(() => Date.now() > deadline, 20_000);
  }
  release(): Promise<void> {
    return fs.writeFile(path.join(this.workspace, "release"), "");
  }

  get busy(): boolean {
    return this.manager.statusOf(this.row.sessionId) !== "idle";
  }
  idle(): Promise<void> {
    return waitFor(() => !this.busy, 20_000);
  }
  /** Waits for the goal to end and its run to settle. */
  async ended(): Promise<void> {
    await waitFor(() => this.states.at(-1)?.persistent?.endedAt != null, 20_000);
    await this.idle();
  }
}
