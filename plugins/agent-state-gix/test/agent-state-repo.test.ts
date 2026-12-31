/**
 * Runs the workbench's complete AgentStateRepo behavioral scenario suite against BOTH
 * `gixGitEngine` (gitoxide) and `gitclGitEngine` (pure-plumbing host Git CLI).
 */
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GitEngine } from "@prismshadow/penguin-core/plugin";
import { gitclGitEngine, probeGit } from "@penguinharness/agent-state-gitcl";
import { tryLoadNative } from "../src/binary.js";
import { gixGitEngine } from "../src/git-engine.js";

const { agentStateRepoScenarios } = (await import(
  fileURLToPath(
    new URL(
      "../../../library/workbench/test/helpers/agent-state-repo-scenarios.ts",
      import.meta.url,
    ),
  )
)) as {
  agentStateRepoScenarios: (
    t: { afterEach: unknown; beforeEach: unknown; describe: unknown; expect: unknown; it: unknown },
    scenario: { label: string; engine: () => GitEngine },
  ) => void;
};

const mustRunGix = (process.env.PENGUIN_MUST_RUN ?? "")
  .split(",")
  .map((s) => s.trim())
  .includes("agent-state-gix");
const native = tryLoadNative();
if (native === null && mustRunGix) {
  throw new Error("PENGUIN_MUST_RUN requires agent-state-gix, but native addon failed to load");
}
if (native !== null) {
  const gix = gixGitEngine(native, native.engineVersion());
  agentStateRepoScenarios(
    { afterEach, beforeEach, describe, expect, it },
    { label: gix.name, engine: () => gix },
  );
} else {
  describe.skip("the Agent State repository with gitoxide: native addon unavailable", () => {
    it("runs where this host has the gitoxide addon", () => {});
  });
}

const foundGit = await probeGit();
if (foundGit !== null) {
  const gitcl = gitclGitEngine(foundGit.git, foundGit.version);
  agentStateRepoScenarios(
    { afterEach, beforeEach, describe, expect, it },
    { label: gitcl.name, engine: () => gitcl },
  );
} else {
  describe.skip("the Agent State repository with Git CLI: no git >= 2.32 on this host", () => {
    it("runs where this host has git >= 2.32", () => {});
  });
}
