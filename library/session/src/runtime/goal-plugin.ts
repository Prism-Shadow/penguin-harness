/**
 * Whether goal mode can start on an Agent at all: the goal plugin's hook package is on disk
 * (`agent_state/hooks/goal/hooks.json`). `SessionManager.startGoal` asks this BEFORE it loads
 * the Session, so a goal refused for a missing plugin builds no core Session and leaves no
 * runtime entry behind for a conversation whose first Task is about to be refused. The loaded
 * Session's own answer stays the backstop: a package that declares no host-triggered
 * `user_prompt` command is on disk and still cannot start a goal.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { comparePluginVersions, hooksDir } from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { GOAL_HOOK_NAME } from "./goal-events.js";

/** The first version of the plugin's hook package that runs persistent goals (PRFC-0032). */
const PERSISTENT_GOALS_SINCE = "2026.12.22.1";

const manifestFile = (root: string, projectId: string, agentId: string): string =>
  path.join(hooksDir(root, projectId, agentId), GOAL_HOOK_NAME, "hooks.json");

export async function hasGoalHookPackage(
  root: string,
  projectId: string,
  agentId: string,
): Promise<boolean> {
  try {
    await fs.access(manifestFile(root, projectId, agentId));
    return true;
  } catch {
    return false;
  }
}

/** Refuses a persistent goal on an Agent whose installed package is too old to run one: it would start an ordinary goal and drop the time limit without a word. */
export async function assertRunsPersistentGoals(
  root: string,
  projectId: string,
  agentId: string,
): Promise<void> {
  const raw = await fs.readFile(manifestFile(root, projectId, agentId), "utf8").catch(() => "{}");
  let version = "";
  try {
    version = String((JSON.parse(raw) as { version?: unknown }).version ?? "");
  } catch {
    // A manifest that does not parse carries no version.
  }
  if (comparePluginVersions(version, PERSISTENT_GOALS_SINCE) >= 0) return;
  throw new HttpError(
    409,
    "goal_plugin_outdated",
    "Persistent goals need a newer goal plugin than the one installed on this agent.",
  );
}

/** The refusal both checks answer with — the 409 the Web's plugin notice stands in front of. */
export function goalPluginNotInstalled(): HttpError {
  return new HttpError(
    409,
    "goal_plugin_not_installed",
    "Goal mode needs the goal plugin installed on this agent.",
  );
}
