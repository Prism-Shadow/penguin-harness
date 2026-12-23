/**
 * user_fonts table repo: the font files a user brought, kept beside the background image and with
 * the same rights: one user's, read by that user's own requests, gone with the user. The bytes are
 * read only by the route that serves one file; every other read leaves them out.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { StoredFont, UserFontsStore } from "../account-data.js";
import type { FontFormat } from "../font-facts.js";

@Component()
export class UserFontsRepo implements UserFontsStore {
  @Use() private readonly db!: Db;

  list(userId: string): StoredFont[] {
    return this.db
      .prepare(
        `SELECT font_id AS id, name, format, weight, italic, variable, length(bytes) AS size
         FROM user_fonts WHERE user_id = ? ORDER BY added_at, font_id`,
      )
      .all(userId)
      .map((row) => ({
        ...(row as unknown as StoredFont),
        italic: row.italic === 1,
        variable: row.variable === 1,
      }));
  }

  file(userId: string, fontId: string): { bytes: Uint8Array; format: FontFormat } | null {
    const row = this.db
      .prepare("SELECT bytes, format FROM user_fonts WHERE user_id = ? AND font_id = ?")
      .get(userId, fontId);
    return (row as { bytes: Uint8Array; format: FontFormat } | undefined) ?? null;
  }

  add(userId: string, font: StoredFont, bytes: Uint8Array): void {
    this.db
      .prepare(
        `INSERT INTO user_fonts (user_id, font_id, name, format, weight, italic, variable, bytes, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, font_id) DO NOTHING`,
      )
      .run(
        userId,
        font.id,
        font.name,
        font.format,
        font.weight,
        font.italic ? 1 : 0,
        font.variable ? 1 : 0,
        bytes,
        new Date().toISOString(),
      );
  }

  remove(userId: string, fontId: string): void {
    this.db.prepare("DELETE FROM user_fonts WHERE user_id = ? AND font_id = ?").run(userId, fontId);
  }
}
