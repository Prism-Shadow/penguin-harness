import type { DatabaseSync } from "node:sqlite";
import {
  Interface,
  Module,
  Opaque,
  Provide,
  type ClassCtx,
  type Slot,
} from "@prismshadow/penguin-core/kernel";

/** Resource registry key where the host publishes the single authoritative SQLite connection. */
export const PLATFORM_DB_RESOURCE_ID = "platform.db";

/** The SQLite handle (single-writer, one per process). Statements are host objects. */
@Interface()
export abstract class Db {
  abstract prepare(sql: string): Opaque<"StatementSync", ReturnType<DatabaseSync["prepare"]>>;
  abstract exec(sql: string): void;
}

export interface DbSlots {
  /** Idempotent table and index creation SQL, independent of contribution order. */
  schemas: Slot<{}, string>;
}

/** Contribute schemas to the host connection before publishing its query capability. */
@Module()
export class DbModule {
  @Provide() db!: Db;
  constructor(private readonly raw?: DatabaseSync) {}

  setup(ctx: ClassCtx) {
    const raw = this.raw ?? ctx.resources.claim<DatabaseSync>(PLATFORM_DB_RESOURCE_ID);
    if (raw === undefined) {
      throw new Error(
        `DbModule requires a DatabaseSync instance or '${PLATFORM_DB_RESOURCE_ID}' host resource`,
      );
    }
    for (const { id, code } of ctx.contributions.schemas ?? []) {
      if (typeof code !== "string") throw new TypeError(`Expected SQL for schema '${id}'`);
      raw.exec(code);
    }
    this.db = {
      prepare: raw.prepare.bind(raw),
      exec: raw.exec.bind(raw),
    };
  }
}
