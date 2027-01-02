import type { DatabaseSync } from "node:sqlite";
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { DbModule, openDatabase, type DbSchema } from "../src/index.js";

/** Open an in-memory SQLite database initialized with the supplied domain schemas. */
export function openMemoryTestDb(schemas: readonly DbSchema[] = []): DatabaseSync {
  return openDatabase(":memory:", schemas);
}

@Module()
export class DbTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/db",
    modules: [DbModule],
  };
}
