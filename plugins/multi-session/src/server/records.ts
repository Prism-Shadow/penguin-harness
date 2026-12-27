/**
 * Whose worker a Session is, and what it reported: two small files, each in the scratchpad of the
 * Session it is about, so they last through a restart and go when the Session is deleted.
 *
 *   <conversation>/multi-session/workers.json   the ids of its workers, oldest first
 *   <worker>/multi-session/worker.json          its conversation, its task, its last report, the
 *                                               user's tick
 *   <worker>/multi-session/turn.json            when the last message reached it; written by
 *                                               hooks/worker.mjs, read here
 *
 * Only this module writes the first two. A file that cannot be read counts as absent.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { WorkerReport } from "./state.js";

export interface WorkerRecord {
  conversation: string;
  title: string;
  report?: WorkerReport;
  checkedAt?: string;
}

const FOLDER = "multi-session";

async function read(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = JSON.parse(await fs.readFile(file, "utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export class Records {
  /** Changes to one file, one after the other. */
  private readonly queue = new Map<string, Promise<unknown>>();

  /** `scratchpad`: the scratchpad folder of a Session. */
  constructor(private readonly scratchpad: (sessionId: string) => string) {}

  private file(sessionId: string, name: string): string {
    return path.join(this.scratchpad(sessionId), FOLDER, name);
  }

  async workersOf(conversation: string): Promise<string[]> {
    const value = (await read(this.file(conversation, "workers.json")))?.workers;
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  }

  async worker(sessionId: string): Promise<WorkerRecord | null> {
    const value = await read(this.file(sessionId, "worker.json"));
    return typeof value?.conversation === "string" && typeof value.title === "string"
      ? (value as unknown as WorkerRecord)
      : null;
  }

  async turnAt(sessionId: string): Promise<string | undefined> {
    const at = (await read(this.file(sessionId, "turn.json")))?.at;
    return typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : undefined;
  }

  /** Notes a new worker; true when it is the conversation's first. */
  async add(sessionId: string, record: WorkerRecord): Promise<boolean> {
    await this.write(this.file(sessionId, "worker.json"), () => Promise.resolve(record));
    let first = false;
    await this.write(this.file(record.conversation, "workers.json"), async () => {
      const workers = await this.workersOf(record.conversation);
      first = workers.length === 0;
      return { workers: [...workers, sessionId] };
    });
    return first;
  }

  /** Changes a worker's record; false when it has none. */
  async update(sessionId: string, change: Partial<WorkerRecord>): Promise<boolean> {
    let known = true;
    await this.write(this.file(sessionId, "worker.json"), async () => {
      const record = await this.worker(sessionId);
      known = record !== null;
      return record === null ? null : { ...record, ...change };
    });
    return known;
  }

  /** Replaces a file with what `next` gives once every earlier change is in it; null leaves it. */
  private async write(file: string, next: () => Promise<object | null>): Promise<void> {
    const before = this.queue.get(file) ?? Promise.resolve();
    const mine = before
      .catch(() => {})
      .then(async () => {
        const value = await next();
        if (value === null) return;
        await fs.mkdir(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
        await fs.rename(tmp, file);
      });
    this.queue.set(file, mine);
    try {
      await mine;
    } finally {
      if (this.queue.get(file) === mine) this.queue.delete(file);
    }
  }
}
