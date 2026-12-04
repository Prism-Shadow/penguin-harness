/**
 * `penguin session ls` — list the project's sessions.
 *
 *   penguin session ls [--project-id <id>] [--agent-id <id>] [-a|--all] [--days <n>]
 *                      [--json] [--server <url>]
 *
 * All agents of the project unless `--agent-id` narrows it (the API lists per agent, so
 * the command iterates GET /agents then per-agent sessions). Columns: short id (the
 * 8-hex tail the other session commands accept as a fragment), agent, title,
 * running/idle, last active, workspace tail. Archived sessions appear only with `-a`.
 * `--days <n>` keeps sessions whose lastActiveAt falls within the last n calendar days
 * (today is day 1, so `--days 2` covers yesterday and today — the `cost --days`
 * calendar semantics); it combines with `-a` and `--json`.
 * Docs: /docs/cli § "penguin session ls".
 */
import type { Command } from "commander";
import type { SessionInfo, Messages } from "@prismshadow/penguin-server/cli";
import {
  ApiError,
  formatSessionRef,
  parseSessionTimestampMs,
  resolveAgentId,
  resolveConnection,
  resolveProjectId,
  sanitizeTerminalText,
  ServerClient,
  shortSessionId,
  compareSessionActivityDesc,
  cutText,
  listAgents,
  listAgentSessions,
  relativeTime,
  renderTable,
} from "@prismshadow/penguin-server/cli";

/** Registers `ls` under the `penguin session` group (see session.ts). */
export function registerLsCommand(session: Command, t: Messages): void {
  session
    .command("ls")
    .description(t.ls.desc)
    .option("--project-id <id>", t.common.projectId)
    .option("--agent-id <id>", t.common.agentId)
    .option("-a, --all", t.ls.all)
    .option("--days <n>", t.ls.days)
    .option("--json", t.common.json)
    .option("--server <url>", t.common.server)
    .action(async (opts) => {
      let sinceMs: number | undefined;
      if (opts.days !== undefined) {
        const days = Number(opts.days);
        if (!Number.isInteger(days) || days <= 0) {
          process.stderr.write(`${t.error(t.ls.daysInvalid(String(opts.days)))}\n`);
          process.exitCode = 1;
          return;
        }
        // Calendar semantics (same as cost --days): today counts as day 1, so the window
        // starts at local midnight (days - 1) days ago.
        const now = new Date();
        sinceMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)).getTime();
      }
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const explicitAgent = opts.agentId !== undefined;
      const agentIds = explicitAgent
        ? [resolveAgentId(opts.agentId)]
        : (await listAgents(client, projectId)).map((a) => a.agentId);

      const rawFetched: SessionInfo[] = [];
      for (const agentId of agentIds) {
        try {
          rawFetched.push(
            ...(await listAgentSessions(
              client,
              projectId,
              agentId,
              opts.json === true || explicitAgent ? undefined : { includeInternal: true },
            )),
          );
        } catch (err) {
          if (
            !explicitAgent &&
            err instanceof ApiError &&
            err.status === 404 &&
            err.code === "agent_not_found"
          ) {
            continue;
          }
          throw err;
        }
      }
      const rows = rawFetched
        .filter((s) => s.source !== "subagent" && s.source !== "company")
        .filter((s) => opts.all === true || !s.archived)
        .filter((s) => sinceMs === undefined || parseSessionTimestampMs(s.lastActiveAt) >= sinceMs)
        .sort(compareSessionActivityDesc);

      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(rows)}\n`);
        return;
      }
      if (rows.length === 0) {
        process.stdout.write(`${t.ls.empty(projectId)}\n`);
        return;
      }
      // `resolveSessionRef` searches every session of every agent in the project (hidden
      // subagent/company and archived rows included). Project-wide listings already hold every
      // session ID across the project, so unique 8-hex tails shorten safely; when `--agent-id`
      // narrows the listing to one agent, project-wide uniqueness is unknown without downloading
      // the remaining agents' session lists, so full IDs are printed instead.
      const uniqueShorts = explicitAgent
        ? new Set<string>()
        : uniqueShortSessionIds(
            rows,
            rawFetched.map((s) => s.sessionId),
          );
      const stateText = (s: SessionInfo): string =>
        s.status === "idle" ? t.ls.stateIdle() : t.ls.stateRunning();
      process.stdout.write(
        renderTable(
          [
            t.ls.colId(),
            t.ls.colAgent(),
            t.ls.colTitle(),
            t.ls.colState(),
            t.ls.colLast(),
            t.ls.colWorkspace(),
          ],
          rows.map((s) => {
            const short = shortSessionId(s.sessionId);
            const displayedId = uniqueShorts.has(short) ? short : formatSessionRef(s.sessionId);
            return [
              displayedId,
              sanitizeTerminalText(s.agentId),
              cutText(sanitizeTerminalText(s.title ?? ""), 40),
              stateText(s),
              relativeTime(s.lastActiveAt),
              sanitizeTerminalText(workspaceTail(s.workspace)),
            ];
          }),
        ),
      );
    });
}

/**
 * Computes in a single linear pass which displayed 8-hex shorthands appear in exactly one
 * session ID across the whole project. Standard `session-YYYY-MM-DD-HH-mm-ss-<8hex>` IDs can
 * only match an `[0-9a-f]{8}` fragment at their 8-character tail (every earlier 8-char window
 * contains `s` or `-`), while non-standard imported IDs (<= 128 chars) are scanned with an
 * 8-char sliding window.
 */
function uniqueShortSessionIds(
  rows: readonly SessionInfo[],
  projectSessionIds: readonly string[],
): Set<string> {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const short = shortSessionId(r.sessionId);
    if (short !== r.sessionId) counts.set(short, 0);
  }
  if (counts.size === 0) return new Set();
  for (const id of projectSessionIds) {
    if (shortSessionId(id) !== id) {
      const tail = id.slice(-8);
      const prev = counts.get(tail);
      if (prev !== undefined) counts.set(tail, prev + 1);
      continue;
    }
    if (id.length < 8) continue;
    let seenSingle: string | undefined;
    let seenMany: Set<string> | undefined;
    for (let i = 0; i <= id.length - 8; i++) {
      const sub = id.slice(i, i + 8);
      const prev = counts.get(sub);
      if (prev === undefined || sub === seenSingle || seenMany?.has(sub)) continue;
      if (seenSingle === undefined) seenSingle = sub;
      else {
        seenMany ??= new Set([seenSingle]);
        seenMany.add(sub);
      }
      counts.set(sub, prev + 1);
    }
  }
  const unique = new Set<string>();
  for (const [short, count] of counts) {
    if (count === 1) unique.add(short);
  }
  return unique;
}

/** Last path segment of the workspace (enough to tell rows apart at a glance). */
function workspaceTail(workspace: string): string {
  const parts = workspace.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || workspace;
}
