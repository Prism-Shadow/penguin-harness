/**
 * Host commands: native actions the process hosting this server can run on the page's
 * behalf, under `/api/command`. Today they come from the desktop shell — install the bundled
 * `penguin` command, check for a desktop update — and reach it over the desktop link the
 * update relay uses. With no shell linked the server offers none, and says so with an empty
 * list rather than a 404, so the page needs no separate way of asking whether it is in a shell.
 *
 * GET  /            — what this host offers: `offers`, each with the words to show, plus
 *                     `commands` — the same list narrowed to ids this build has its own
 *                     words for, which is all a page older than `offers` can safely read.
 * POST /:command    — run one; 202 once handed to the host, 409 when this host does not
 *                     offer it, 503 when the host is not listening. The id is the HOST's
 *                     word, never checked against a list this server keeps.
 *
 * Admin only: a command acts on the machine the server runs on, which is an owner's call.
 * Any admin session will do — a browser signed into the same server is as entitled as the
 * shell's own window, since the action is the host's, not the window's.
 *
 * PLATFORM code, deliberately (packages/hmr/README.md). What a host can do, what it is called and who
 * may run it is policy, and this surface is what proved the point: while it was mounted above
 * the hot seam, a change to its shape could not reach a running installation at all. What
 * stays in the runtime is the port itself — transport — published as `platform.shellFrames`,
 * whose frames are interpreted HERE.
 *
 * The route group is this package's (it parses the shell's frames with this package's own
 * desktop-update-port vocabulary); the @Component that binds it into the platform tree stays
 * with the server (`http/routes/command.ts`), because it reaches the HMR layer's `Desktop`
 * capability handle. The server file re-exports everything here.
 */
import { Hono } from "hono";
import type {
  CommandContext,
  CommandDescriptor,
  CommandOutcome,
} from "@prismshadow/penguin-core/commands";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { parseHostCommandsMessage } from "./desktop-update-port.js";
import type { ShellFrames } from "./desktop-update-port.js";
import type { HostCommand, HostCommandOffer, HostCommandsResponse } from "./types.js";
import { LEGACY_HOST_COMMANDS } from "./types.js";

/** Narrow server-command capability consumed by `/api/command`. */
export interface ServerCommandsPort {
  list(ctx?: CommandContext): readonly CommandDescriptor[];
  hasHandler(id: string): boolean;
  execute(id: string, input?: unknown, ctx?: CommandContext): Promise<CommandOutcome>;
}

/** What this route group reaches: the host's port as state plus optional server commands. */
export interface CommandRouteDeps {
  shell: () => ShellFrames;
  commands?: ServerCommandsPort;
}

export function commandRoutes(deps: CommandRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can run a host command.");
    }
    await next();
  });

  /** What the host last announced, read here rather than stored: the frame is the state. */
  const hostOffers = (): HostCommandOffer[] =>
    parseHostCommandsMessage(deps.shell().hostCommands) ?? [];

  /** Server-contributed palette commands merged beside host offers, without shadowing host ids. */
  const allOffers = (isAdmin: boolean, userId?: string): HostCommandOffer[] => {
    const merged = [...hostOffers()];
    if (deps.commands === undefined) return merged;
    const seen = new Set(merged.map((offer) => offer.command));
    for (const desc of deps.commands.list({ principal: { isAdmin, userId } })) {
      if (desc.surface !== "palette" || seen.has(desc.id)) continue;
      seen.add(desc.id);
      merged.push({
        command: desc.id,
        label: desc.title ?? desc.id,
        labelZh: desc.titleZh ?? desc.title ?? desc.id,
        ...(desc.notice !== undefined ? { notice: desc.notice } : {}),
      });
    }
    return merged;
  };

  app.get("/", (c) => {
    const list = allOffers(c.var.user.isAdmin, c.var.user.userId);
    return c.json({
      // The legacy field is pinned to what the page that predates `offers` knows — that
      // page looks every id up in its own table and throws on a miss, so a new id travels
      // in `offers` alone.
      commands: list
        .map((offer) => offer.command)
        .filter((command): command is HostCommand =>
          (LEGACY_HOST_COMMANDS as readonly string[]).includes(command),
        ),
      offers: list,
    } satisfies HostCommandsResponse);
  });

  /**
   * Server-contributed commands execute in-process and answer with their structured CommandOutcome.
   * For desktop host commands, the only question asked of the id is whether the host offered it:
   * there is no list of known commands to check it against.
   */
  app.post("/:command", async (c) => {
    const command = c.req.param("command");
    if (deps.commands?.hasHandler(command)) {
      let body: unknown = undefined;
      try {
        const text = await c.req.text();
        if (text.trim() !== "") body = JSON.parse(text);
      } catch {
        throw new HttpError(400, "invalid_input", "Command body must be valid JSON.");
      }
      const input =
        typeof body === "object" && body !== null && "input" in body
          ? (body as { input: unknown }).input
          : body;
      const outcome = await deps.commands.execute(command, input, {
        caller: "remote",
        principal: { isAdmin: c.var.user.isAdmin, userId: c.var.user.userId },
      });
      if (outcome.status === "handled") return c.json(outcome, 200);
      if (outcome.status === "invalid_input") {
        throw new HttpError(400, "invalid_input", outcome.message);
      }
      if (outcome.status === "unauthorized") {
        throw new HttpError(403, "unauthorized", outcome.message ?? "Command unauthorized.");
      }
      if (outcome.status === "unavailable" || outcome.status === "declined") {
        throw new HttpError(
          409,
          "command_unavailable",
          outcome.status === "unavailable"
            ? (outcome.reason ?? "Command unavailable.")
            : "Command unavailable.",
        );
      }
      throw new HttpError(500, outcome.code, outcome.message);
    }

    const shell = deps.shell();
    if (!hostOffers().some((offer) => offer.command === command)) {
      throw new HttpError(409, "command_unavailable", "This host does not offer that command.");
    }
    if (shell.post === null) {
      throw new HttpError(503, "shell_unreachable", "The host is not listening.");
    }
    shell.post({ type: "host-command", command });
    return c.body(null, 202);
  });

  return app;
}
