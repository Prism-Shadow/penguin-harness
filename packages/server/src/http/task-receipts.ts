import { createHash } from "node:crypto";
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
 */
export class TaskReceipts {
  private readonly receipts = new Map<string, Receipt>();

  constructor(
    private readonly capacity = 4096,
    private readonly lifetimeMs = 120_000,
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

    const key = JSON.stringify([scope.userId, scope.via, scope.sessionId, id]);
    // Hash the original JSON before resolving or consuming any staged uploads.
    const digest = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    const now = Date.now();
    const prior = this.receipts.get(key);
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

    // Never evict a live receipt to make room for a new send.
    if (this.receipts.size >= this.capacity) {
      for (const [k, receipt] of this.receipts) {
        if (receipt.expires <= now) this.receipts.delete(k);
      }
      if (this.receipts.size >= this.capacity) {
        throw new HttpError(
          429,
          "task_receipts_full",
          "Too many recent task requests. Try again later.",
        );
      }
    }

    const result = Promise.resolve().then(send);
    const entry: Receipt = { digest, result, expires: Infinity };
    this.receipts.set(key, entry);
    try {
      entry.result = await result;
      return entry.result;
    } catch (error) {
      // A refusal (e.g. busy) accepted no input. An unknown failure may follow
      // acceptance, so keep a marker instead of replaying the Task or storing the error.
      if (isHttpError(error) && error.status < 500) this.receipts.delete(key);
      else entry.result = undefined;
      throw error;
    } finally {
      entry.expires = Date.now() + this.lifetimeMs;
    }
  }
}
