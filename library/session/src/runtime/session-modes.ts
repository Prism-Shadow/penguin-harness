/**
 * The modes of a conversation: which of its Agent's mode plugins (`PluginItem.composerMode`) are
 * switched on for this Session. They are kept on the Session's row, so every client and every
 * device sees the same ones. A mode is named by its plugin, whose hook package has that name too;
 * nothing here knows one.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { hooksDir } from "@prismshadow/penguin-core";
import { HttpError, badRequest } from "@prismshadow/penguin-library-http/errors";
import type { SessionRow } from "../repos/sessions.js";

/** A hook package's name: also a directory name, so nothing else gets near a path. */
const NAME = /^[A-Za-z0-9_-]+$/;

/** The `modes` field of a request as a list without repeats, in one order for everybody; undefined when absent. */
export function parseModes(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.some((name) => typeof name !== "string" || !NAME.test(name))) {
    throw badRequest("modes must be a list of plugin names.");
  }
  return [...new Set(raw as string[])].sort();
}

/** Whether the Agent has the hook package `name` on disk (`agent_state/hooks/<name>/hooks.json`). */
export function hasHookPackage(
  root: string,
  projectId: string,
  agentId: string,
  name: string,
): Promise<boolean> {
  return fs.access(path.join(hooksDir(root, projectId, agentId), name, "hooks.json")).then(
    () => true,
    () => false,
  );
}

/** Refuses to turn on a mode the Agent does not have; one that is on already may stay. */
export async function assertModesInstalled(
  root: string,
  session: Pick<SessionRow, "projectId" | "agentId" | "modes">,
  modes: readonly string[],
): Promise<void> {
  for (const name of modes) {
    if (session.modes?.includes(name)) continue;
    if (await hasHookPackage(root, session.projectId, session.agentId, name)) continue;
    throw new HttpError(
      409,
      "mode_not_installed",
      `The ${name} plugin is not installed on this agent, so its mode cannot be turned on.`,
    );
  }
}
