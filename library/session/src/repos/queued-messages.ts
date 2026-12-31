/**
 * Repo for the messages a person sent and no run has recorded yet (see QueuedMessages). The
 * table's foreign keys take a row along with its Session or its sender.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { QueuedMessage, QueuedMessages, RecallStore } from "../session.js";

@Component()
export class QueuedMessagesRepo implements QueuedMessages {
  @Use() private readonly db!: Db;

  add(sessionId: string, { id, sender, recall }: QueuedMessage): void {
    this.db
      .prepare("INSERT INTO queued_messages (id, session_id, sender, recall) VALUES (?, ?, ?, ?)")
      .run(id, sessionId, sender, JSON.stringify(recall));
  }

  listBySession(sessionId: string): QueuedMessage[] {
    return this.db
      .prepare("SELECT id, sender, recall FROM queued_messages WHERE session_id = ? ORDER BY seq")
      .all(sessionId)
      .map((r) => ({
        id: r.id as string,
        sender: r.sender as string | null,
        recall: JSON.parse(r.recall as string) as RecallStore,
      }));
  }

  remove(id: string): void {
    this.db.prepare("DELETE FROM queued_messages WHERE id = ?").run(id);
  }
}
