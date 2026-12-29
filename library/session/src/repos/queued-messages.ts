/**
 * Repo for the messages a person sent and no run has recorded yet, one row each: steering not
 * delivered, follow-ups not started, and the input of a run that has not made its first request.
 * It is what is left of them after the process that held them.
 *
 * A row is written before the sender is told the message was taken, and goes when the message is
 * recalled or a run has recorded it in the Trace. The deletion of its Session or of its sender
 * takes it along, and a Session id that changes (`SessionsRepo.replaceId`) is followed: the
 * table's foreign keys do both.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { QueuedMessage, QueuedMessages, RecallStore } from "../session.js";

@Component()
export class QueuedMessagesRepo implements QueuedMessages {
  @Use() private readonly db!: Db;

  add(message: Parameters<QueuedMessages["add"]>[0]): void {
    const { id, sessionId, sender, recall, sentAt, takenAt } = message;
    this.db
      .prepare(
        "INSERT OR REPLACE INTO queued_messages (id, session_id, sender, recall, sent_at, taken_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(id, sessionId, sender, JSON.stringify(recall), sentAt, takenAt);
  }

  listBySession(sessionId: string): QueuedMessage[] {
    const rows = this.db
      .prepare(
        "SELECT id, sender, recall, sent_at, taken_at FROM queued_messages WHERE session_id = ? ORDER BY seq",
      )
      .all(sessionId) as Array<{
      id: string;
      sender: string | null;
      recall: string;
      sent_at: string;
      taken_at: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      sender: r.sender,
      recall: JSON.parse(r.recall) as RecallStore,
      sentAt: r.sent_at,
      takenAt: r.taken_at,
    }));
  }

  setTaken(id: string, takenAt: string | null): void {
    this.db.prepare("UPDATE queued_messages SET taken_at = ? WHERE id = ?").run(takenAt, id);
  }

  remove(id: string): void {
    this.db.prepare("DELETE FROM queued_messages WHERE id = ?").run(id);
  }
}
