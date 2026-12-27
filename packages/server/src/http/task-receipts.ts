import { createHash, type Hash } from "node:crypto";
import { HttpError, isHttpError } from "@prismshadow/penguin-library-http/errors";
import type { TaskCreateResponse } from "../api/types.js";
import { optionalString } from "./validate.js";

interface Receipt {
  digest: string;
  result?: Promise<TaskCreateResponse> | TaskCreateResponse;
  expires: number;
}

/**
 * A browser can replay a POST on a fresh connection before it sees response headers.
 * Each server remembers the result of a numbered send if the connection disappears.
 * After completion it retains only the request digest and the small Task response.
 *
 * Receipts stay in this process, beside the in-memory follow-up queue they protect.
 * A restart drops both. Each user has a bounded share of the table so one caller
 * cannot fill it and refuse every other user.
 */
export class TaskReceipts {
  private readonly byUser = new Map<string, Map<string, Receipt>>();
  private size = 0;
  private sinceSweep = 0;

  constructor(
    private readonly capacity = 4096,
    private readonly lifetimeMs = 120_000,
    private readonly perUserCapacity = 256,
  ) {}

  async submit(
    scope: { userId: string; via: string; sessionId: string },
    body: Record<string, unknown>,
    send: () => Promise<TaskCreateResponse>,
  ): Promise<TaskCreateResponse> {
    const id = optionalString(body, "clientRequestId", {
      maxLen: 128,
      pattern: /^[A-Za-z0-9._:-]+$/,
    });
    if (id === undefined) return send();

    const key = JSON.stringify([scope.via, scope.sessionId, id]);
    // Hash the parsed fields before resolving or consuming any staged uploads.
    // Key order does not change the digest, and large inline strings are hashed in place.
    const digest = digestRequest(body);
    const now = Date.now();
    const userReceipts = this.byUser.get(scope.userId);
    const prior = userReceipts?.get(key);
    if (prior && prior.expires > now) {
      if (prior.digest !== digest) {
        throw new HttpError(
          400,
          "request_id_mismatch",
          "This clientRequestId belongs to a different task request.",
        );
      }
      if (!prior.result) {
        throw new HttpError(
          503,
          "task_acceptance_unknown",
          "Check the Session before sending this task again.",
        );
      }
      return prior.result;
    }
    if (prior) this.drop(scope.userId, key);

    this.makeRoom(scope.userId, now);

    const result = Promise.resolve().then(send);
    const entry: Receipt = { digest, result, expires: Infinity };
    this.put(scope.userId, key, entry);
    try {
      entry.result = await result;
      return entry.result;
    } catch (error) {
      // A refusal (e.g. busy) accepted no input. An unknown failure may follow
      // acceptance, so keep a marker instead of replaying the Task or storing the error.
      if (isHttpError(error) && error.status < 500) this.drop(scope.userId, key);
      else entry.result = undefined;
      throw error;
    } finally {
      entry.expires = Date.now() + this.lifetimeMs;
    }
  }

  private makeRoom(userId: string, now: number): void {
    this.pruneUser(userId, now);
    const userSize = this.byUser.get(userId)?.size ?? 0;
    if (userSize >= this.perUserCapacity) {
      throw receiptsFull();
    }
    if (this.size >= this.capacity) {
      this.sweep(now);
      if (this.size >= this.capacity) throw receiptsFull();
    } else if (++this.sinceSweep >= 64) {
      this.sweep(now);
    }
  }

  private put(userId: string, key: string, entry: Receipt): void {
    let userReceipts = this.byUser.get(userId);
    if (!userReceipts) {
      userReceipts = new Map();
      this.byUser.set(userId, userReceipts);
    }
    if (!userReceipts.has(key)) this.size += 1;
    userReceipts.set(key, entry);
  }

  private drop(userId: string, key: string): void {
    const userReceipts = this.byUser.get(userId);
    if (!userReceipts?.delete(key)) return;
    this.size -= 1;
    if (userReceipts.size === 0) this.byUser.delete(userId);
  }

  private pruneUser(userId: string, now: number): void {
    const userReceipts = this.byUser.get(userId);
    if (!userReceipts) return;
    for (const [key, receipt] of userReceipts) {
      if (receipt.expires <= now) this.drop(userId, key);
    }
  }

  private sweep(now: number): void {
    this.sinceSweep = 0;
    for (const userId of this.byUser.keys()) this.pruneUser(userId, now);
  }
}

function receiptsFull(): HttpError {
  return new HttpError(
    429,
    "task_receipts_full",
    "Too many recent task requests. Try again later.",
  );
}

/** Stable digest of a parsed JSON body: object key order is ignored, arrays keep theirs. */
function digestRequest(body: Record<string, unknown>): string {
  const hash = createHash("sha256");
  updateDigest(hash, body);
  return hash.digest("hex");
}

function updateDigest(hash: Hash, value: unknown): void {
  if (value === null) {
    hash.update("n");
    return;
  }
  switch (typeof value) {
    case "string":
      hash.update("s");
      hash.update(String(value.length));
      hash.update(":");
      hash.update(value);
      return;
    case "number":
      hash.update("d");
      hash.update(String(value));
      return;
    case "boolean":
      hash.update(value ? "t" : "f");
      return;
    case "object": {
      if (Array.isArray(value)) {
        hash.update("a");
        hash.update(String(value.length));
        hash.update(":");
        for (const item of value) updateDigest(hash, item);
        return;
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).sort();
      hash.update("o");
      hash.update(String(keys.length));
      hash.update(":");
      for (const key of keys) {
        hash.update(String(key.length));
        hash.update(":");
        hash.update(key);
        updateDigest(hash, obj[key]);
      }
      return;
    }
    default:
      hash.update("u");
  }
}
