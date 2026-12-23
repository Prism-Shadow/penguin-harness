/**
 * Repo for the messages a person sent and no run has recorded yet, one row each: steering not
 * delivered, follow-ups not started, and the input of a run that has not made its first request.
 * It is what is left of them after the process that held them.
 *
 * A row is written before the sender is told the message was taken, and goes when the message is
 * recalled or a run has recorded it in the Trace. A Session's deletion takes its rows along, and an id that
 * changes (`SessionsRepo.replaceId`) is followed: both are the table's foreign key.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { QueuedMessage, QueuedMessages, RecallStore } from "../session.js";

@Component()
export class QueuedMessagesRepo implements QueuedMessages {
  @Use() private readonly db!: Db;

  add(message: { id: string; sessionId: string; recall: RecallStore; sentAt: string }): void {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO queued_messages (id, session_id, recall, sent_at) VALUES (?, ?, ?, ?)",
      )
      .run(message.id, message.sessionId, JSON.stringify(message.recall), message.sentAt);
  }

  listBySession(sessionId: string): QueuedMessage[] {
    const rows = this.db
      .prepare(
        "SELECT id, recall, sent_at, taken_at FROM queued_messages WHERE session_id = ? ORDER BY seq",
      )
      .all(sessionId) as Array<{
      id: string;
      recall: string;
      sent_at: string;
      taken_at: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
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
