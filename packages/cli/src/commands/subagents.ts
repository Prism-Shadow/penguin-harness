/**
 * `penguin session subagents` — a Session's direct subagent children and whether each runs.
 *
 *   penguin session subagents [session_id] [--running] [--project-id <id>] [--agent-id <id>]
 *                             [--json] [--server <url>]
 *
 * The question an agent asks from its shell: "are my subagents still running?". Subagent
 * Sessions never appear in `session ls`; this lists them under their parent, newest first,
 * from the route the Web App's Agent panel reads (GET /api/sessions/:id/subagents, every page).
 * `running` is the server's answer by the one shared rule — the child's own Trace ends in an
 * open Task — and the CLI derives nothing itself.
 *
 * The target follows `session rename`: an explicit session_id (full id or unique fragment)
 * wins; omitted, it is the calling session (PENGUIN_SESSION_ID), so a bare command inside an
 * agent lists that agent's own subagents; only with neither does the agent's most recent
 * session stand in (announced as a dim `[latest]` line on stderr).
 *
 * The SUBAGENT_ID column is the `subagent_id` the parent was handed for the child, as the
 * listing names it, else the child Session id's 8-hex tail (which `input_subagent` also
 * accepts); `--json` carries the full `sessionId` too.
 * Docs: /docs/cli § "penguin session subagents".
 */
import type { Command } from "commander";
import type { Messages } from "@prismshadow/penguin-server/cli";
import {
  cutToWidth,
  relativeTime,
  renderTable,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  ServerClient,
  shortSessionId,
} from "@prismshadow/penguin-server/cli";
import { resolveSessionTarget } from "@prismshadow/penguin-cli-runtime/server-session";

const enc = encodeURIComponent;

/** One child as GET /api/sessions/:id/subagents serves it: its row and its Trace's run state (amsp TaskRunState). */
interface ChildSessionItem {
  sessionId: string;
  agentId: string | null;
  spawnedAt: string;
  title: string | null;
  /** The handle the parent was given for this child; null when its Trace names none. */
  subagentId?: string | null;
  running: boolean;
  taskBeganAt?: string;
  lastTaskEnd?: string;
}

/** One child as this command prints it under `--json`. */
export interface SubagentRow {
  sessionId: string;
  subagentId: string;
  agentId: string | null;
  title: string | null;
  running: boolean;
  /** When the child's latest Task began (its `task_begin`). */
  taskBeganAt?: string;
  /** When that Task was closed (its `task_end`, else its `abort`); absent while it runs. */
  lastTaskEnd?: string;
}

/** Every direct child of `sessionId`, newest first: the listing's pages, followed to the end. */
async function listSubagents(client: ServerClient, sessionId: string): Promise<SubagentRow[]> {
  const rows: SubagentRow[] = [];
  let before: string | null = null;
  do {
    const query: string = before === null ? "" : `&before=${enc(before)}`;
    const page: { items: ChildSessionItem[]; nextCursor: string | null } = await client.request(
      "GET",
      `/api/sessions/${enc(sessionId)}/subagents?limit=100${query}`,
    );
    for (const item of page.items) {
      rows.push({
        sessionId: item.sessionId,
        // The exact handle the parent holds; a server that does not send it (or a child whose
        // handle the Trace does not name) falls back to the 8-hex tail input_subagent accepts.
        subagentId: item.subagentId ?? shortSessionId(item.sessionId),
        agentId: item.agentId,
        title: item.title,
        running: item.running,
        ...(item.taskBeganAt !== undefined ? { taskBeganAt: item.taskBeganAt } : {}),
        ...(item.lastTaskEnd !== undefined ? { lastTaskEnd: item.lastTaskEnd } : {}),
      });
    }
    before = page.nextCursor;
  } while (before !== null);
  return rows;
}

/** Registers `subagents` under the `penguin session` group (see session.ts). */
export function registerSubagentsCommand(session: Command, t: Messages): void {
  session
    .command("subagents")
    .description(t.subagents.desc)
    .argument("[sessionId]", t.subagents.sessionId)
    .option("--running", t.subagents.running)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.latestAgentId)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (sessionIdArg: string | undefined, opts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      // As in `rename`: the explicit id, else the calling session, else the latest one.
      const ref = sessionIdArg ?? (process.env.PENGUIN_SESSION_ID?.trim() || undefined);
      const sessionId = await resolveSessionTarget(
        client,
        { ref, projectId: resolveProjectId(opts.projectId), agentId: resolveAgentId(opts.agentId) },
        t,
      );
      if (sessionId === null) return; // no session to look at; the hint is already printed
      const rows = (await listSubagents(client, sessionId)).filter(
        (row) => opts.running !== true || row.running,
      );
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(rows)}\n`);
        return;
      }
      if (rows.length === 0) {
        const short = shortSessionId(sessionId);
        process.stdout.write(
          `${opts.running === true ? t.subagents.emptyRunning(short) : t.subagents.empty(short)}\n`,
        );
        return;
      }
      const when = (iso: string | undefined): string =>
        iso === undefined ? "" : relativeTime(iso);
      process.stdout.write(
        renderTable(
          [
            t.subagents.colSubagentId(),
            t.subagents.colAgent(),
            t.subagents.colTitle(),
            t.subagents.colState(),
            t.subagents.colStarted(),
            t.subagents.colEnded(),
          ],
          rows.map((row) => [
            row.subagentId,
            row.agentId ?? "",
            cutToWidth(row.title ?? "", 40),
            row.running ? t.subagents.stateRunning() : t.subagents.stateIdle(),
            when(row.taskBeganAt),
            when(row.lastTaskEnd),
          ]),
        ),
      );
    });
}
