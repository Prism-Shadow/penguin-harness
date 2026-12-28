/**
 * The workers of a conversation: makes one, reads how each stands, stops one, takes its report.
 *
 * A worker is a Session like any other, of the conversation's own Agent. It starts with the model,
 * thinking level, approval mode and sandbox of the conversation; nothing the caller sends changes
 * them. How it stands is worked out on every read (state.ts), so nothing can be out of date.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  DataLayout,
  SessionIndex,
  SessionRow,
  Sessions,
  SessionServiceIface,
  Traces,
} from "@prismshadow/penguin-server/plugin";
import { isTempWorkspace } from "@prismshadow/penguin-library-workspace/workspace-group";
import { HttpError, badRequest } from "@prismshadow/penguin-server/plugin";
import type { ReportKind, WorkerView } from "../types.js";
import type { ProjectEvents } from "./host.js";
import { Records } from "./records.js";
import { endingOf, oneLine, standing } from "./state.js";
import type { Ending } from "./state.js";

export interface WorkerHost {
  sessions: Pick<
    Sessions,
    | "abortSubagentRun"
    | "abortTask"
    | "isQuiescent"
    | "pendingApprovalCount"
    | "statusOf"
    | "subagentsOf"
  >;
  sessionService: Pick<SessionServiceIface, "createSession">;
  index: Pick<SessionIndex, "findById" | "listByProject" | "updateTitle">;
  traces: Pick<Traces, "readMessagesPage" | "sealInterruptedTasks" | "taskRunState">;
  layout: Pick<DataLayout, "scratchpadDir">;
  events: Pick<ProjectEvents, "notifyProjectUsers">;
  now(): Date;
}

const TITLE_MAX = 80;
const LINE_MAX = 300;
/** How many known folders a question offers. */
const FOLDERS_MAX = 6;

export class Workers {
  private readonly records: Records;
  /** How the Task that ended at this moment ended: it never changes, and reading it takes the Trace. */
  private readonly endings = new Map<string, { endedAt: string; ending: Ending }>();

  constructor(private readonly host: WorkerHost) {
    this.records = new Records((sessionId) => {
      const row = this.row(sessionId);
      return path.join(host.layout.scratchpadDir(row.projectId, row.agentId), sessionId);
    });
  }

  private row(sessionId: string): SessionRow {
    const row = this.host.index.findById(sessionId);
    if (row === null) throw new HttpError(404, "session_not_found", "This Session does not exist.");
    return row;
  }

  async create(
    conversation: string,
    { workspace, title }: { workspace: string; title: string },
  ): Promise<{ id: string; title: string; folder: string; first: boolean }> {
    const from = this.row(conversation);
    if ((await this.records.worker(conversation)) !== null) {
      throw new HttpError(
        409,
        "worker_cannot_dispatch",
        "This Session is a worker itself: do the work here.",
      );
    }
    const name = oneLine(title, TITLE_MAX);
    if (name === "") throw badRequest("--title says in a few words what the worker is to do.");
    const folder = await folderAt(workspace);
    const { sessionId } = await this.host.sessionService.createSession({
      projectId: from.projectId,
      agentId: from.agentId,
      provider: from.provider,
      modelId: from.modelId,
      workspace: folder,
      approvalMode: from.approvalMode,
      ...(from.thinkingLevel ? { thinkingLevel: from.thinkingLevel } : {}),
      ...(from.sandbox ? { sandbox: from.sandbox } : {}),
      // The rights are the conversation's, which somebody was allowed to give it.
      isAdmin: true,
      source: "cli",
      client: "cli",
    });
    this.host.index.updateTitle(sessionId, name);
    this.host.events.notifyProjectUsers(from.projectId, {
      type: "session_title",
      sessionId,
      title: name,
    });
    const first = await this.records.add(sessionId, { conversation, title: name });
    this.changed(conversation);
    return { id: sessionId, title: name, folder: homely(folder), first };
  }

  async list(conversation: string): Promise<WorkerView[]> {
    return this.views(await this.records.workersOf(conversation));
  }

  async views(ids: readonly string[]): Promise<WorkerView[]> {
    return Promise.all(ids.map((id) => this.view(id)));
  }

  private async view(id: string): Promise<WorkerView> {
    const { sessions, traces } = this.host;
    const row = this.host.index.findById(id);
    if (row === null) return { id, state: "gone" };
    const [record, turnAt] = await Promise.all([this.records.worker(id), this.records.turnAt(id)]);
    const running = sessions.statusOf(id) !== "idle" || !sessions.isQuiescent(id);
    // A run the server's own exit cut off has no end on record until somebody writes it.
    if (!running) await traces.sealInterruptedTasks(row);
    const run = await traces.taskRunState(row.projectId, row.agentId, id);
    const title = record?.title ?? row.title ?? undefined;
    return {
      id,
      ...(title !== undefined ? { title } : {}),
      workspace: row.workspace,
      folder: homely(row.workspace),
      ...standing({
        running,
        approvals: sessions.pendingApprovalCount(id),
        ...(run.taskBeganAt !== undefined ? { beganAt: run.taskBeganAt } : {}),
        ...(run.lastTaskEnd !== undefined
          ? { endedAt: run.lastTaskEnd, ending: await this.ending(row, run.lastTaskEnd) }
          : {}),
        ...(turnAt !== undefined ? { turnAt } : {}),
        ...(record?.report !== undefined ? { report: record.report } : {}),
        ...(record?.checkedAt !== undefined ? { checkedAt: record.checkedAt } : {}),
      }),
      ...(row.archivedAt ? { archived: true } : {}),
    };
  }

  private async ending(row: SessionRow, endedAt: string): Promise<Ending> {
    const known = this.endings.get(row.sessionId);
    if (known?.endedAt === endedAt) return known.ending;
    const { messages } = await this.host.traces.readMessagesPage(
      row.projectId,
      row.agentId,
      row.sessionId,
      { kind: "tail", limit: 1 },
    );
    const ending = endingOf(messages);
    this.endings.set(row.sessionId, { endedAt, ending });
    return ending;
  }

  /** Tells every open board of the conversation to read again. */
  private changed(conversation: string): void {
    const { projectId } = this.row(conversation);
    this.host.events.notifyProjectUsers(projectId, {
      type: "session_workers",
      sessionId: conversation,
    });
  }

  /** The worker says what came of its work. */
  async report(sessionId: string, kind: ReportKind, text: string): Promise<void> {
    const line = oneLine(text, LINE_MAX);
    if (line === "") throw badRequest("Say it in one line.");
    const at = this.host.now().toISOString();
    if (!(await this.records.update(sessionId, { report: { kind, text: line, at } }))) {
      throw new HttpError(409, "not_a_worker", "No conversation started this Session as a worker.");
    }
  }

  /** The user has seen how it ended. */
  async check(conversation: string, id: string): Promise<void> {
    await this.records.update(await this.find(conversation, id), {
      checkedAt: this.host.now().toISOString(),
    });
    this.changed(conversation);
  }

  /** Ends what the worker does now, as its own Stop button does, and the runs of its subagents. */
  async stop(conversation: string, id: string): Promise<boolean> {
    const worker = await this.find(conversation, id);
    const { sessions } = this.host;
    const stopped = sessions.abortTask(worker);
    const children = sessions.subagentsOf(worker).filter((child) => child.running);
    await Promise.all(children.map((child) => sessions.abortSubagentRun(worker, child.sessionId)));
    return stopped || children.length > 0;
  }

  /** A worker of the conversation by its id or a unique part of it. */
  async find(conversation: string, id: string): Promise<string> {
    const workers = await this.records.workersOf(conversation);
    const found = workers.includes(id) ? [id] : workers.filter((each) => each.includes(id));
    if (id === "" || found.length !== 1) {
      throw new HttpError(
        404,
        "worker_not_found",
        `${found.length > 1 ? "More than one worker" : "No worker"} of this conversation has the id "${id}".`,
      );
    }
    return found[0]!;
  }

  /** The folders people work in in this Project, the last used first. */
  async folders(projectId: string): Promise<string[]> {
    const all = this.host.index.listByProject(projectId);
    // A background agent may work in a private folder below a scratchpad, which is no person's.
    const scratchpads = [...new Set(all.map((row) => row.agentId))].map(
      (agentId) => this.host.layout.scratchpadDir(projectId, agentId) + path.sep,
    );
    const rows = all
      .filter((row) => row.client !== "org" && !isTempWorkspace(row.workspace))
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
    const out: string[] = [];
    for (const workspace of new Set(rows.map((row) => row.workspace))) {
      if (out.length === FOLDERS_MAX) break;
      if (scratchpads.some((scratchpad) => workspace.startsWith(scratchpad))) continue;
      const there = await fs.stat(workspace).catch(() => null);
      if (there?.isDirectory() === true) out.push(homely(workspace));
    }
    return out;
  }
}

/** The folder a person or a model names, `~/work` included. */
async function folderAt(written: string): Promise<string> {
  const folder = written.trim().replace(/^~(?=[/\\]|$)/, () => os.homedir());
  if (!path.isAbsolute(folder)) {
    throw badRequest("--workspace takes the full path of a folder, or one that starts with ~/.");
  }
  const there = await fs.stat(folder).catch(() => null);
  if (there?.isDirectory() !== true) {
    throw badRequest(`There is no folder ${written}. Ask the user where it is.`);
  }
  return fs.realpath(folder);
}

/** A folder as people write it: the home directory as `~`. */
function homely(folder: string): string {
  const home = os.homedir();
  return folder === home || folder.startsWith(home + path.sep)
    ? `~${folder.slice(home.length)}`
    : folder;
}
