/**
 * A command a person runs where the Agent of a conversation runs its own (PRFC-0060): the
 * routes `/api/terminals/commands`, and which commands they take.
 *
 *   POST /api/terminals/commands   start one: `{ sessionId, key, command, cols?, rows? }`
 *   GET  /api/terminals/commands   the latest under `?sessionId=&key=`, and whether its screen is there
 *
 * It is a terminal like any other from then on: its owner's alone, streamed, resized and killed
 * through the routes of routes.ts. How it starts is not decided here: the conversation's own
 * environment says it (shell, folder, variables, sandbox), so nothing is open to this command
 * that is not open to the Agent's.
 *
 * Only a person starts one. The routes take a sign-in cookie, never the API token an Agent's
 * commands hold, and the server that fronts a machine refuses that token for its terminals too
 * (library/machine/src/service.ts). That narrows the token, as requireHuman does; what bounds the
 * Agent is that this command can do nothing its own cannot. `key` is the page's own name for the
 * place the command was started from; a second start under it is refused while the first runs.
 */
import type { Hono, MiddlewareHandler } from "hono";
import { HttpError, badRequest } from "@prismshadow/penguin-library-http/errors";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { TerminalEnv } from "./identity.js";
import type { TerminalManager } from "./manager.js";
import type { TerminalCommand } from "./session.js";

/** Where a command runs, as the Session's own environment says. */
export interface SessionCommands {
  /** Loads the Session when it is not; rejects when its sandbox cannot be kept. */
  launch(
    sessionId: string,
    command: string,
  ): Promise<{ argv: readonly string[]; cwd: string; env: NodeJS.ProcessEnv }>;
  archived(row: SessionRow): Promise<boolean>;
}

const MAX_COMMAND = 10_000;
const MAX_KEY = 400;

/**
 * Characters that show nothing or reorder what stands around them: then the command read is not
 * the command run. A line break and a tab are all that is left of the control characters.
 */
const UNSEEN = /(?![\n\t])[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u;

/** The command as a request names it, or the refusal. */
export function checkedCommand(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest("command must be a non-empty string.");
  }
  if (value.length > MAX_COMMAND) {
    throw badRequest(`command must be at most ${MAX_COMMAND} characters.`);
  }
  const unseen = UNSEEN.exec(value);
  if (unseen !== null) {
    const code = unseen[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
    throw new HttpError(
      400,
      "command_not_readable",
      `The command holds a character that cannot be seen (U+${code}).`,
    );
  }
  return value;
}

function checkedKey(value: unknown): string {
  if (typeof value !== "string" || value === "" || value.length > MAX_KEY) {
    throw badRequest(`key must be a string of 1 to ${MAX_KEY} characters.`);
  }
  return value;
}

/** Adds the two routes; `gate` puts the signed-in user on the context, `readable` refuses a Session he may not read. */
export function commandRoutes(
  app: Hono<TerminalEnv>,
  deps: {
    gate: MiddlewareHandler<TerminalEnv>;
    readable(sessionId: unknown, userId: string): SessionRow;
    readBody(request: Request): Promise<Record<string, unknown>>;
    manager: TerminalManager;
    commands: SessionCommands;
  },
): void {
  const { gate, readable, readBody, manager, commands } = deps;
  const path = "/api/terminals/commands";
  app.get(path, gate, (c) => {
    const { userId } = c.var.user;
    const { sessionId } = readable(c.req.query("sessionId"), userId);
    const found = manager.findCommand(userId, sessionId, checkedKey(c.req.query("key")));
    return c.json({ terminal: found?.info ?? null, screen: found?.screen ?? false });
  });
  app.post(path, gate, async (c) => {
    const { userId } = c.var.user;
    const body = await readBody(c.req.raw);
    const text = checkedCommand(body.command);
    const key = checkedKey(body.key);
    const row = readable(body.sessionId, userId);
    if (await commands.archived(row)) {
      throw new HttpError(409, "session_archived", "An archived conversation runs no commands.");
    }
    const { cwd, ...launch } = await commands.launch(row.sessionId, text);
    const command: TerminalCommand = { text, key, launch };
    const size = (value: unknown) => (Number.isInteger(value) ? (value as number) : undefined);
    const session = await manager.create({
      cwd,
      ownerUserId: userId,
      sessionId: row.sessionId,
      command,
      ...(size(body.cols) !== undefined ? { cols: size(body.cols)! } : {}),
      ...(size(body.rows) !== undefined ? { rows: size(body.rows)! } : {}),
    });
    return c.json(session.info(), 201);
  });
}
