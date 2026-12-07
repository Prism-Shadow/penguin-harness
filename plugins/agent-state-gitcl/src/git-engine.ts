import type { GitEngine, GitEngineHost } from "@prismshadow/penguin-core/plugin";
import { createCliGitEngine } from "./git-cli.js";
import { lastGitProbeError, probeGit, type GitProgram } from "./binary.js";

export function gitclGitEngine(git: GitProgram, version: string): GitEngine {
  return createCliGitEngine(git, version, "cli plumbing");
}

export async function openGitclGitEngine(host: GitEngineHost): Promise<GitEngine> {
  const found = await probeGit();
  if (found === null) {
    const detail = lastGitProbeError();
    throw new Error(
      detail ? `host git unavailable: ${detail}` : "no host `git` executable found on PATH",
    );
  }
  host.log(`[agent-state-gitcl] git ${found.version} (cli plumbing)`);
  return gitclGitEngine(found.git, found.version);
}
