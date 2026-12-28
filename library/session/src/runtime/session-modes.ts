/**
 * The modes of a conversation: which of its Agent's mode plugins (`PluginItem.composerMode`) are
 * switched on for this Session. They are kept on the Session's row, so every client and every
 * device sees the same ones. A mode is named by its plugin, whose hook package has that name too;
 * nothing here knows one.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { hooksDir, scratchpadDir } from "@prismshadow/penguin-core";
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

/** What a mode's plugin says of the others (penguin-library-plugin's `composerModeRules`). */
export interface ModeRule {
  title: string;
  /** The modes it does not go with, whichever of the two declares it. */
  excludes: ReadonlySet<string>;
  /** A JSON file in the Session's scratchpad whose `status` is `running` while the mode is at work. */
  stateFile?: string;
}

/** What a change of a Session's modes is settled by. */
export interface ModeDeps {
  root: string;
  /** Read only when a mode is turned on. */
  rules(): Promise<ReadonlyMap<string, ModeRule>>;
}

/**
 * The modes a Session has once `asked` is applied to it. Modes that do not go together never end up
 * on at once (`PluginCard.composerExcludes`): the one being turned on turns the other off, and two
 * in one request are refused. Refused too: a mode the Agent does not have (one that is on already
 * may stay), and one that does not go with a mode whose work is still under way, which would end
 * without a word.
 */
export async function settleModes(
  { root, rules: readRules }: ModeDeps,
  session: Pick<SessionRow, "projectId" | "agentId" | "modes"> & { sessionId?: string },
  asked: readonly string[],
): Promise<string[]> {
  const turnedOn = asked.filter((name) => !session.modes?.includes(name));
  const has = (name: string) => hasHookPackage(root, session.projectId, session.agentId, name);
  for (const name of turnedOn) {
    if (await has(name)) continue;
    throw new HttpError(
      409,
      "mode_not_installed",
      `The ${name} plugin is not installed on this agent, so its mode cannot be turned on.`,
    );
  }
  if (turnedOn.length === 0) return [...asked];

  const rules = await readRules();
  const titleOf = (name: string) => rules.get(name)?.title ?? name;
  for (const name of turnedOn) {
    for (const other of rules.get(name)?.excludes ?? []) {
      if (turnedOn.includes(other)) {
        throw new HttpError(
          409,
          "modes_exclude",
          `${titleOf(name)} and ${titleOf(other)} do not run together. Turn on one of them.`,
        );
      }
      const file = rules.get(other)?.stateFile;
      if (file === undefined || session.sessionId === undefined || !(await has(other))) continue;
      const scratchpad = scratchpadDir(root, session.projectId, session.agentId);
      if (await isRunning(path.join(scratchpad, session.sessionId, file))) {
        throw new HttpError(
          409,
          "mode_under_way",
          `${titleOf(other)} is still at work in this conversation. Stop it first, then turn on ${titleOf(name)}.`,
          undefined,
          { mode: name, running: other },
        );
      }
    }
  }
  return asked.filter(
    (name) => turnedOn.includes(name) || !turnedOn.some((on) => rules.get(on)?.excludes.has(name)),
  );
}

/** Whether the state file a mode keeps says that its work is under way (`PluginCard.composerStateFile`). */
async function isRunning(file: string): Promise<boolean> {
  try {
    const state = JSON.parse(await fs.readFile(file, "utf8")) as { status?: unknown } | null;
    return state?.status === "running";
  } catch {
    return false;
  }
}
