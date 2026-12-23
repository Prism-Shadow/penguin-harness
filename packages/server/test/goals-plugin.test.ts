/**
 * Goal mode with a real core Session and the shipped plugins/goal package.
 * Pure SessionManager.startGoal unit tests live in library/platform/test/goals.test.ts.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { DatabaseSync } from "node:sqlite";
import {
  createAgent,
  hooksDir,
  installPlugin,
  libraryPlugin,
  saveProjectConfig,
  sessionScratchpadDir,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, Session } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import {
  SessionManager,
  createCoreSessionLoader,
} from "@prismshadow/penguin-library-platform/session-manager";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { makeTempRoot, removeTempRoot, waitFor } from "./helpers.js";
import {
  MOCK_MODEL_ID,
  clockContext,
  requestText,
  startMockLLM,
  userTexts,
  writeClockPackage,
} from "./live-session.js";
import type { MockLLM } from "./live-session.js";

function serverEvents(events: ChannelEvent[]): Array<{ type: string; [k: string]: unknown }> {
  return events
    .filter((e) => e.event === "server_event")
    .map((e) => JSON.parse(e.data) as { type: string; [k: string]: unknown });
}

/**
 * The goal package as the library installed it before user_prompt commands ran on every
 * Prompt: an older version, and no `trigger` on start.mjs.
 */
const LEGACY_GOAL_MANIFEST = {
  name: "goal",
  description: "Goal mode",
  version: "2026.09.01.1",
  stop: [{ command: "stop.mjs", timeout: 60 }],
  pre_tool_use: [],
  user_prompt: [{ command: "start.mjs", timeout: 60 }],
};

for (const { installed, legacy } of [
  { installed: "the goal package the library ships", legacy: false },
  { installed: "a goal package from before user_prompt ran on every prompt", legacy: true },
]) {
  describe(
    `a real Session with ${installed} and an every-prompt package`,
    { timeout: 30_000 },
    () => {
      const PROJECT = "p1";
      const AGENT = "goal_agent";
      let root: string;
      let mock: MockLLM;
      let db: DatabaseSync;
      let channels: ChannelHub;
      let manager: SessionManager;
      let sessionId: string;
      let events: ChannelEvent[];
      /** The hook scripts started so far, by file name. */
      let started: string[];
      /** Set by a test that keeps the model answering its next request until it settles. */
      let hold: Promise<void> | undefined;
      let session: Session;

      beforeEach(async () => {
        root = await makeTempRoot();
        hold = undefined;
        mock = await startMockLLM(undefined, () => hold);
        // Saved first: an Agent reads its Project's models when it is created.
        await saveProjectConfig(root, PROJECT, {
          default_model: { provider: "custom", model_id: MOCK_MODEL_ID },
          models: [
            {
              provider: "custom",
              model_id: MOCK_MODEL_ID,
              context_window: 200_000,
              api_key: "sk-mock",
              base_url: mock.url,
            },
          ],
        });
        started = [];
        const agent = await createAgent({
          root,
          projectId: PROJECT,
          agentId: AGENT,
          confineSpawn: () => (argv) => {
            started.push(path.basename(argv.at(-1)!));
            return { argv };
          },
        });
        await installPlugin(root, PROJECT, AGENT, libraryPlugin("goal")!);
        const hooks = hooksDir(root, PROJECT, AGENT);
        if (legacy) {
          await fs.writeFile(
            path.join(hooks, "goal", "hooks.json"),
            `${JSON.stringify(LEGACY_GOAL_MANIFEST, null, 2)}\n`,
          );
        }
        await writeClockPackage(hooks);
        const workspace = path.join(root, "workspace");
        await fs.mkdir(workspace);
        // Created and handed to the manager the way POST /sessions does it; its first context
        // reads the packages as it opens.
        session = await agent.createSession({ workspaceDir: workspace });
        sessionId = session.sessionId;
        const now = new Date().toISOString();
        const row: SessionRow = {
          sessionId,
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
        db = openDatabase(":memory:");
        const sessions = wire(SessionsRepo, { db: db });
        sessions.insert(row);
        channels = new ChannelHub();
        manager = new SessionManager({
          sessions,
          channels,
          sources: new SessionSources(),
          loader: createCoreSessionLoader(root),
          recorder: { record: async () => {} },
          log: () => {},
        });
        manager.adopt(row, session);
        events = [];
        channels.get(sessionId).subscribe((e) => events.push(e));
      });
      afterEach(async () => {
        await manager.shutdown();
        channels.dispose();
        db.close();
        await mock.close();
        await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      });

      const idle = () => waitFor(() => manager.statusOf(sessionId) === "idle", 20_000);
      /** The user texts published on the session's message stream, in order. */
      const published = () =>
        userTexts(
          events.filter((e) => e.event === undefined).map((e) => JSON.parse(e.data) as AmspRecord),
        );
      const goalFile = () =>
        path.join(sessionScratchpadDir(root, PROJECT, AGENT, sessionId), "GOAL.json");

      it("a goal start runs the goal's start by name; the other package's context rides round 1 without counting as a round", async () => {
        await manager.startGoal(sessionId, {
          messages: [userText("raise coverage")],
          objective: "raise coverage",
          budget: 1,
        });
        await idle();

        // start.mjs wrote the goal file; round 1 spent the budget, so round 2 was the wrap-up.
        expect(JSON.parse(await fs.readFile(goalFile(), "utf8"))).toMatchObject({
          objective: "raise coverage",
          budget: 1,
          round: 2,
          status: "budget_limited",
        });
        const texts = published();
        expect(texts.map((m) => m.sender)).toEqual(["user", "harness", "harness", "harness"]);
        expect(texts[0]!.text).toBe("raise coverage");
        expect(texts[1]!.text).toContain("sent automatically by goal mode");
        expect(texts[2]!.text).toBe(clockContext("raise coverage"));
        expect(texts[3]!.text).toContain("reached its token budget");

        const server = serverEvents(events);
        expect(server.filter((e) => e.type === "goal_round").map((e) => e.round)).toEqual([1, 2]);
        expect(server.find((e) => e.type === "goal_finished")).toMatchObject({
          outcome: "budget_limited",
          rounds: 2,
        });

        // Round 1's request carries the three in that order. The wrap-up round starts from the
        // goal hook's input, which no user submitted: the package is not asked again.
        expect(mock.requests).toHaveLength(2);
        const first = requestText(mock.requests[0]!);
        const at = [
          "raise coverage",
          "sent automatically by goal mode",
          clockContext("raise coverage"),
        ].map((text) => first.indexOf(text));
        expect(at.every((i) => i >= 0)).toBe(true);
        expect(at).toEqual([...at].sort((a, b) => a - b));
      });

      it("an ordinary task starts no goal: the goal's start is not among the Prompt's hooks, the other package's is", async () => {
        await manager.startTask(sessionId, [userText("fix the typo")]);
        await idle();

        expect(published()).toEqual([
          { sender: "user", text: "fix the typo" },
          { sender: "harness", text: clockContext("fix the typo") },
        ]);
        // No goal file and one request: nothing started a goal, so the goal's stop hook found
        // none to drive into another round.
        await expect(fs.access(goalFile())).rejects.toThrow();
        expect(mock.requests).toHaveLength(1);
        expect(serverEvents(events).filter((e) => e.type.startsWith("goal_"))).toEqual([]);
        // The shipped manifest's `when` spares the stop script; without the field it is started
        // and finds that out for itself.
        expect(started).toEqual(legacy ? ["clock.mjs", "stop.mjs"] : ["clock.mjs"]);
      });

      it("a goal set while a task runs is taken up at that task's end", async () => {
        // A task before it, with no goal to find at its end.
        await manager.startTask(sessionId, [userText("read the notes")]);
        await idle();

        let release = () => {};
        hold = new Promise((resolve) => (release = resolve));
        await manager.startTask(sessionId, [userText("fix the typo")]);
        await waitFor(() => mock.requests.length === 2, 20_000);
        const goal = await session.runUserPromptHook("goal", "raise coverage", { budget: 1 });
        expect(goal?.context).toContain("sent automatically by goal mode");
        release();
        await idle();

        // The task spent the budget, so the round the stop hook asked for was the wrap-up.
        expect(mock.requests).toHaveLength(3);
        expect(published().at(-1)!.text).toContain("reached its token budget");
        expect(JSON.parse(await fs.readFile(goalFile(), "utf8"))).toMatchObject({
          status: "budget_limited",
          ended: true,
        });
      });
    },
  );
}
