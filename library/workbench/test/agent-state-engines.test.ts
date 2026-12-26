/**
 * Which engine records Agent State versions, given what plugins contributed.
 *
 * - A contributed engine is used from the moment its source answers with it, and was handed a
 *   directory of its own under the data root; until then the asking is an error, said with what
 *   each contribution answered.
 * - A source that answers null (a plugin built for an older contract), fails, or throws, leaves
 *   the deployment without an engine, and the log says which.
 * - Under automatic selection, `agent-state-gix` wins when ready; otherwise the first in
 *   contribution order that is ready. An explicit preference overrides both when ready.
 * - In a build without the native file `agent-state-gix` needs, the host's `git` records and reads
 *   the versions. Each engine says one line in the log and nothing anywhere else.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openGitclGitEngine, probeGit } from "@penguinharness/agent-state-gitcl";
import type { GitEngine, GitEngineSource } from "@prismshadow/penguin-core/plugin";
import { EngineChoice } from "../src/engines.js";
import { AgentStateRepo } from "../src/repo.js";

const ROOT = path.join(path.sep, "data");
/** An engine that is never driven: choosing it is all these tests ask. */
const named = (name: string): GitEngine => ({
  name,
  open: async () => {
    throw new Error("not driven");
  },
});

/** A source whose answer the test gives when it likes. */
function deferred() {
  let answer!: (engine: GitEngine | null) => void;
  const asked: string[] = [];
  const source: GitEngineSource = (host) => {
    asked.push(host.cacheDir);
    return new Promise<GitEngine>((resolve) => {
      answer = (engine) => resolve(engine as GitEngine);
    });
  };
  return { source, asked, answer: (e: GitEngine | null) => answer(e) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function choose(...sources: Array<[string, GitEngineSource]>) {
  const logged: string[] = [];
  const choice = new EngineChoice(
    sources.map(([id, source]) => ({ id, name: id.split(".")[0]!, source })),
    { root: ROOT, log: (line) => logged.push(line) },
  );
  return { choice, logged };
}

describe("the engine that records versions", () => {
  it("is an error to ask with nothing contributed", () => {
    expect(() => choose().choice.current()).toThrow(/no Agent State engine is ready/);
  });

  it("is a contributed one from the moment it answers, asked with a directory of its own", async () => {
    const git = deferred();
    const { choice, logged } = choose(["dugite.engine", git.source]);
    expect(git.asked).toEqual([path.join(ROOT, "cache", "dugite.engine")]);
    expect(() => choice.current()).toThrow(/has not answered yet/);

    const engine = named("git 2.56.1");
    git.answer(engine);
    await settle();

    expect(choice.current()).toBe(engine);
    expect(logged).toEqual(["[agent-state] dugite: git 2.56.1 records Agent State versions"]);
  });

  it.each([
    {
      how: "answers null (a plugin built for an older contract)",
      source: () => null as never,
      line: "[agent-state] dugite: answered without an engine",
    },
    {
      how: "fails",
      source: () => Promise.reject(new Error("download refused")),
      line: "[agent-state] dugite: failed (download refused)",
    },
    {
      how: "throws",
      source: () => {
        throw new Error("no platform");
      },
      line: "[agent-state] dugite: not started (no platform)",
    },
  ])(
    "leaves the deployment without an engine when the source $how, and says so",
    async ({ source, line }) => {
      const { choice, logged } = choose(["dugite.engine", source]);
      await settle();

      expect(() => choice.current()).toThrow(/no Agent State engine is ready.*dugite/);
      expect(logged).toEqual([line]);
    },
  );

  it("of several, is the first ready in contribution order", async () => {
    const first = deferred();
    const second = named("second");
    const { choice } = choose(["first.engine", first.source], ["second.engine", () => second]);
    await settle();
    expect(choice.current()).toBe(second);

    const engine = named("first");
    first.answer(engine);
    await settle();
    expect(choice.current()).toBe(engine);
  });

  it("prefers agent-state-gix by default and switches immediately via setPreferred", async () => {
    const gitcl = named("git 2.39.5 (cli plumbing)");
    const gix = named("gitoxide 0.91 (gitoxide)");
    const { choice } = choose(
      ["agent-state-gitcl.engine", () => gitcl],
      ["agent-state-gix.engine", () => gix],
    );
    await settle();

    // Auto defaults to agent-state-gix even when gitcl was contributed first.
    expect(choice.current()).toBe(gix);
    expect(choice.status().active).toEqual({
      name: "agent-state-gix",
      label: "gitoxide 0.91 (gitoxide)",
    });

    // Explicit preference switches to gitcl immediately.
    choice.setPreferred("agent-state-gitcl");
    expect(choice.current()).toBe(gitcl);
    expect(choice.status().active).toEqual({
      name: "agent-state-gitcl",
      label: "git 2.39.5 (cli plumbing)",
    });

    // Returning to auto restores gix.
    choice.setPreferred("auto");
    expect(choice.current()).toBe(gix);
  });

  it("is the host's git where the build has no gitoxide file for its platform", async (ctx) => {
    if ((await probeGit()) === null) return ctx.skip();
    const { choice, logged } = choose(
      [
        "agent-state-gix.engine",
        () => {
          throw new Error("the native half did not load");
        },
      ],
      ["agent-state-gitcl.engine", openGitclGitEngine],
    );
    await expect.poll(() => choice.status().active?.name).toBe("agent-state-gitcl");
    expect(logged.filter((line) => line.startsWith("[agent-state] "))).toEqual([
      "[agent-state] agent-state-gix: not started (the native half did not load)",
      `[agent-state] agent-state-gitcl: ${choice.current().name} records Agent State versions`,
    ]);

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-engine-"));
    try {
      const repo = new AgentStateRepo({
        gitdir: path.join(dir, "agent_state.git"),
        engine: choice.current(),
        now: () => new Date(),
        log: () => {},
      });
      const source = [{ rel: "index.tsx", body: Buffer.from("export default 1;\n") }];
      const { commit } = await repo.commitPath("workbenches/board", source, "board: 1");
      const [version] = await repo.history("workbenches/board");
      expect(version).toMatchObject({ commit });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("the error to ask with names why each contribution has none", async () => {
    const first = deferred();
    const { choice } = choose(
      ["first.engine", first.source],
      [
        "second.engine",
        () => {
          throw new Error("no platform");
        },
      ],
    );
    await settle();

    expect(() => choice.current()).toThrow(
      "no Agent State engine is ready (first.engine has not answered yet, second.engine not started (no platform))",
    );
  });
});
