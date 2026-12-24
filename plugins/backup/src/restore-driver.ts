/**
 * A restore, replayed by the client — the page's dialog and `penguin backup restore` alike — over
 * the backup file it holds. Pure TypeScript over web streams: no Node and no DOM.
 *
 * 1. `scanBackup` reads the whole file once: the manifest first, every entry's name, the small
 *    JSON entries, and the summary last. A file that is not a backup, is damaged or cut short, was
 *    made by a newer format, or does not hold the chosen part is refused here, before anything is
 *    sent.
 * 2. `planRestore` asks the server what each item would do here.
 * 3. The person confirms, keeping what is already here (the default) or replacing it.
 * 4. `runRestore` reads the file again and sends its items one request at a time, in the file's
 *    order, which is the restore order: Projects (created through the host first when missing),
 *    the plugin installs, the Agents, then the conversations in batches. A failed item is recorded
 *    and the replay goes on; stopping sends nothing further, and what was restored stays.
 *
 * The server keeps no upload and no restore state, so nothing here has to be cleaned up.
 */
import type {
  BackedUpAgent,
  BackedUpPlugins,
  BackedUpProject,
  BackupManifest,
  BackupPart,
  BackupScope,
  BackupSummary,
  RestorePlan,
  RestorePlanRequest,
  RestoreTodo,
  RestoredTraceFile,
} from "./types.js";
import { toBase64 } from "./format/base64.js";
import { BackupFormatError, parseEntryName, parseManifest, partOf } from "./format/format.js";
import type { BackupEntry } from "./format/format.js";
import { readTarGz } from "./format/tar-read.js";
import type { RestoreApi } from "./restore-api.js";

/** Opens the backup file from its start, once per pass. */
export type OpenBackup = () => ReadableStream<Uint8Array> | Promise<ReadableStream<Uint8Array>>;

/** About this much Trace text goes in one request. */
export const TRACE_BATCH_BYTES = 8 * 1024 * 1024;

/** What the first pass found: the request for the plan, and the names to show. */
export interface ScannedBackup {
  manifest: BackupManifest;
  summary: BackupSummary;
  /** The parts this restore replays: the chosen one, or every part the file holds. */
  parts: BackupPart[];
  request: RestorePlanRequest;
}

const key = (projectId: string, agentId: string) => `${projectId}/${agentId}`;

function chosen(parts: readonly BackupPart[], entry: BackupEntry): boolean {
  const part = partOf(entry);
  return part !== null && parts.includes(part);
}

function json<T>(text: string, what: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new BackupFormatError("damaged", `${what} is not readable.`);
  }
}

export async function scanBackup(open: OpenBackup, scope: BackupScope): Promise<ScannedBackup> {
  let manifest: BackupManifest | null = null;
  let summary: BackupSummary | null = null;
  let parts: BackupPart[] = [];
  const projects: NonNullable<RestorePlanRequest["projects"]> = [];
  const agents: NonNullable<RestorePlanRequest["agents"]> = [];
  let plugins: BackedUpPlugins | null = null;
  const sessions = new Map<string, { projectId: string; agentId: string; ids: Set<string> }>();
  for await (const file of readTarGz(await open())) {
    const entry = parseEntryName(file.name);
    if (manifest === null) {
      if (entry?.kind !== "manifest") {
        throw new BackupFormatError("not_a_backup", "The file is not a backup.");
      }
      manifest = parseManifest(await file.text());
      if (scope !== "all" && !manifest.parts.includes(scope)) {
        throw new BackupFormatError("part_missing", `The backup does not hold ${scope}.`);
      }
      parts = scope === "all" ? manifest.parts : [scope];
      continue;
    }
    // Anything after the summary is not this format's.
    if (entry === null || summary !== null) continue;
    if (entry.kind === "summary") {
      summary = json<BackupSummary>(await file.text(), "summary.json");
      continue;
    }
    if (!chosen(parts, entry)) continue;
    if (entry.kind === "project") {
      const p = json<BackedUpProject>(await file.text(), file.name);
      projects.push({ id: p.id, name: p.name, ownerId: p.ownerId });
    } else if (entry.kind === "plugins") {
      plugins = json<BackedUpPlugins>(await file.text(), file.name);
    } else if (entry.kind === "agent") {
      const a = json<BackedUpAgent>(await file.text(), file.name);
      agents.push({ projectId: a.projectId, agentId: a.agentId, name: a.name });
    } else if (entry.kind === "trace") {
      const k = key(entry.projectId, entry.agentId);
      const at = sessions.get(k) ?? { ...entry, ids: new Set<string>() };
      at.ids.add(entry.sessionId);
      sessions.set(k, at);
    }
  }
  if (manifest === null) throw new BackupFormatError("not_a_backup", "The file is not a backup.");
  if (summary === null) {
    throw new BackupFormatError("damaged", "The backup is incomplete: it has no summary.");
  }
  const request: RestorePlanRequest = {};
  if (parts.includes("projects")) request.projects = projects;
  if (parts.includes("plugins")) request.plugins = plugins?.packages ?? [];
  if (parts.includes("agent-state")) request.agents = agents;
  if (parts.includes("traces")) {
    request.traces = [...sessions.values()].map(({ projectId, agentId, ids }) => ({
      projectId,
      agentId,
      sessions: [...ids],
    }));
  }
  return { manifest, summary, parts, request };
}

/** The same file with only `parts` of it to restore. */
export function narrowBackup(scanned: ScannedBackup, parts: readonly BackupPart[]): ScannedBackup {
  const { projects, plugins, agents, traces } = scanned.request;
  const kept = scanned.parts.filter((part) => parts.includes(part));
  const has = (part: BackupPart) => kept.includes(part);
  return {
    ...scanned,
    parts: kept,
    request: {
      ...(projects !== undefined && has("projects") ? { projects } : {}),
      ...(plugins !== undefined && has("plugins") ? { plugins } : {}),
      ...(agents !== undefined && has("agent-state") ? { agents } : {}),
      ...(traces !== undefined && has("traces") ? { traces } : {}),
    },
  };
}

export const planRestore = (api: RestoreApi, scanned: ScannedBackup): Promise<RestorePlan> =>
  api.plan(scanned.request);

/** Whether the plan finds something already here, which the person may keep or replace. */
export function hasExisting(plan: RestorePlan): boolean {
  return [...(plan.projects ?? []), ...(plan.agents ?? [])].some((i) => i.action === "replace");
}

/** One item's place in the replay, for the progress line. */
export interface RestoreProgress {
  part: BackupPart;
  done: number;
  total: number;
}

export interface RestoreResult {
  added: { projects: number; plugins: number; agents: number; sessions: number };
  replaced: { projects: number; agents: number };
  /** Items not restored, by display name, with why. */
  skipped: Array<{ part: BackupPart; name: string; reason: string }>;
  /** Conversations already in this install. */
  sessionsPresent: number;
  todo: RestoreTodo[];
  failures: Array<{ part: BackupPart; name: string; message: string }>;
  /** Stopped before the end: what was restored stays. */
  stopped: boolean;
}

export interface RunRestoreOptions {
  api: RestoreApi;
  open: OpenBackup;
  scanned: ScannedBackup;
  plan: RestorePlan;
  /** Replace what is already here; kept otherwise. */
  replace: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: RestoreProgress) => void;
  /** A failure's words: the server's message, as the caller shows errors. */
  errorText?: (err: unknown) => string;
}

/** How many requests each part will make, for the progress line. */
export function restoreTotals(plan: RestorePlan, replace: boolean): Record<BackupPart, number> {
  const acts = (a: string) => a === "add" || (a === "replace" && replace);
  return {
    projects: (plan.projects ?? []).filter((p) => acts(p.action)).length,
    plugins: (plan.plugins ?? []).reduce((n, p) => n + p.installs.length, 0),
    "agent-state": (plan.agents ?? []).filter((a) => acts(a.action)).length,
    traces: 0,
  };
}

class Stopped extends Error {}

export async function runRestore(opts: RunRestoreOptions): Promise<RestoreResult> {
  const { api, plan, replace, scanned } = opts;
  const errorText = opts.errorText ?? ((err) => (err instanceof Error ? err.message : String(err)));
  const result: RestoreResult = {
    added: { projects: 0, plugins: 0, agents: 0, sessions: 0 },
    replaced: { projects: 0, agents: 0 },
    skipped: [],
    sessionsPresent: 0,
    todo: [],
    failures: [],
    stopped: false,
  };
  const acts = (a: string) => a === "add" || (a === "replace" && replace);

  const projects = new Map((plan.projects ?? []).map((p) => [p.id, p]));
  const agents = new Map((plan.agents ?? []).map((a) => [key(a.projectId, a.agentId), a]));
  const traces = new Map((plan.traces ?? []).map((t) => [key(t.projectId, t.agentId), t]));
  const agentName = (projectId: string, agentId: string) =>
    agents.get(key(projectId, agentId))?.name ?? agentId;

  // What the plan already says is not restored.
  for (const p of plan.projects ?? []) {
    if (!acts(p.action))
      result.skipped.push({ part: "projects", name: p.name, reason: p.reason ?? "present" });
  }
  for (const p of plan.plugins ?? []) {
    if (p.action === "skip")
      result.skipped.push({ part: "plugins", name: p.name, reason: p.reason ?? "present" });
  }
  for (const a of plan.agents ?? []) {
    if (!acts(a.action))
      result.skipped.push({ part: "agent-state", name: a.name, reason: a.reason ?? "present" });
  }
  for (const t of plan.traces ?? []) {
    if (t.action === "skip") {
      result.skipped.push({
        part: "traces",
        name: agentName(t.projectId, t.agentId),
        reason: t.reason ?? "agent_missing",
      });
    }
    result.sessionsPresent += t.present.length;
  }

  const totals = restoreTotals(plan, replace);
  totals.traces = (plan.traces ?? [])
    .filter((t) => t.action === "add")
    .reduce((n, t) => {
      const sent = scanned.request.traces?.find(
        (r) => r.projectId === t.projectId && r.agentId === t.agentId,
      );
      return n + (sent?.sessions.length ?? 0) - t.present.length;
    }, 0);
  const done: Record<BackupPart, number> = { projects: 0, plugins: 0, "agent-state": 0, traces: 0 };
  const step = (part: BackupPart, n = 1) => {
    done[part] += n;
    opts.onProgress?.({ part, done: done[part], total: totals[part] });
  };
  const send = async <T>(call: () => Promise<T>): Promise<T> => {
    if (opts.signal?.aborted) throw new Stopped();
    return call();
  };
  const fail = (part: BackupPart, name: string, err: unknown) => {
    if (err instanceof Stopped) throw err;
    result.failures.push({ part, name, message: errorText(err) });
  };

  const projectFacts = new Map<string, BackedUpProject>();
  /** Projects this replay created: the host gave each a fresh default Agent, which is not kept. */
  const created = new Set<string>();
  const agentFacts = new Map<string, BackedUpAgent>();
  /** The Trace batch of one Agent, and the Session being read. */
  let batch: {
    projectId: string;
    agentId: string;
    sessions: Array<{ sessionId: string; files: RestoredTraceFile[] }>;
    bytes: number;
  } | null = null;

  const flush = async () => {
    if (batch === null || batch.sessions.length === 0) return;
    const { projectId, agentId, sessions } = batch;
    batch = { ...batch, sessions: [], bytes: 0 };
    try {
      const landed = await send(() => api.restoreTraces({ projectId, agentId, sessions }));
      result.added.sessions += landed.imported;
      result.sessionsPresent += landed.skipped.length;
    } catch (err) {
      fail("traces", agentName(projectId, agentId), err);
    }
    step("traces", sessions.length);
  };

  try {
    for await (const file of readTarGz(await opts.open())) {
      const entry = parseEntryName(file.name);
      if (entry === null || !chosen(scanned.parts, entry)) continue;
      if (entry.kind !== "trace") await flush();

      if (entry.kind === "project") {
        const p = json<BackedUpProject>(await file.text(), file.name);
        projectFacts.set(p.id, p);
      } else if (entry.kind === "projectConfig") {
        const planned = projects.get(entry.projectId);
        const project = projectFacts.get(entry.projectId);
        if (planned === undefined || project === undefined || !acts(planned.action)) continue;
        try {
          if (planned.action === "add") {
            await send(() => api.createProject(project.id, project.name));
            created.add(project.id);
          }
          const outcome = await send(async () =>
            api.restoreProject({ project, config: await file.text() }),
          );
          if (outcome.result === "skipped") {
            result.skipped.push({
              part: "projects",
              name: project.name,
              reason: outcome.reason ?? "skipped",
            });
          } else {
            if (planned.action === "add") result.added.projects += 1;
            else result.replaced.projects += 1;
            result.todo.push(...outcome.todo);
          }
        } catch (err) {
          fail("projects", project.name, err);
        }
        step("projects");
      } else if (entry.kind === "plugins") {
        for (const pkg of plan.plugins ?? []) {
          let installed = 0;
          for (const install of pkg.installs) {
            try {
              await send(() => api.installPlugin(install.projectId, install.specifier));
              installed += 1;
            } catch (err) {
              fail("plugins", pkg.name, err);
            }
            step("plugins");
          }
          if (installed > 0) result.added.plugins += 1;
        }
      } else if (entry.kind === "agent") {
        const a = json<BackedUpAgent>(await file.text(), file.name);
        agentFacts.set(key(a.projectId, a.agentId), a);
      } else if (entry.kind === "agentPackage") {
        const k = key(entry.projectId, entry.agentId);
        const planned = agents.get(k);
        const agent = agentFacts.get(k);
        if (planned === undefined || agent === undefined || !acts(planned.action)) continue;
        // An Agent of a Project created a moment ago replaces what the host provisioned there
        // (its default Agent), which holds nothing of the person's.
        const fresh = planned.action === "add" && created.has(agent.projectId);
        try {
          const outcome = await send(async () =>
            api.restoreAgent({
              agent,
              dataBase64: toBase64(await file.bytes()),
              replace: planned.action === "replace" || fresh,
            }),
          );
          if (outcome.result === "skipped") {
            result.skipped.push({
              part: "agent-state",
              name: agent.name,
              reason: outcome.reason ?? "skipped",
            });
          } else {
            if (outcome.result === "added" || fresh) result.added.agents += 1;
            else result.replaced.agents += 1;
            result.todo.push(...outcome.todo);
          }
        } catch (err) {
          fail("agent-state", agent.name, err);
        }
        step("agent-state");
      } else if (entry.kind === "trace") {
        const planned = traces.get(key(entry.projectId, entry.agentId));
        if (planned?.action !== "add" || planned.present.includes(entry.sessionId)) continue;
        if (
          batch !== null &&
          (batch.projectId !== entry.projectId || batch.agentId !== entry.agentId)
        ) {
          await flush();
          batch = null;
        }
        batch ??= { projectId: entry.projectId, agentId: entry.agentId, sessions: [], bytes: 0 };
        const last = batch.sessions.at(-1);
        // A new Session starts: the batch goes once it holds enough.
        if (last?.sessionId !== entry.sessionId && batch.bytes >= TRACE_BATCH_BYTES) await flush();
        const body = await file.text();
        const current = batch.sessions.at(-1);
        const shard = { date: entry.date, index: entry.index, body };
        if (current?.sessionId === entry.sessionId) current.files.push(shard);
        else batch.sessions.push({ sessionId: entry.sessionId, files: [shard] });
        batch.bytes += file.size;
      }
    }
    await flush();
  } catch (err) {
    if (!(err instanceof Stopped)) throw err;
    result.stopped = true;
  }
  return result;
}
