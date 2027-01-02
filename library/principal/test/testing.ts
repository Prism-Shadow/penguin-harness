import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { DbTestModule } from "../../db/test/testing.js";
import { UsersRepo, type UserRow } from "../src/index.js";

/**
 * Build a minimal valid {@link UserRow} for tests with deterministic defaults.
 */
export function makeTestUserRow(userId = "user", overrides: Partial<UserRow> = {}): UserRow {
  return {
    userId,
    passwordHash: "test-hash",
    isAdmin: false,
    passwordIsInitial: false,
    displayName: null,
    avatar: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

@Module()
export class PrincipalTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/principal",
    modules: [UsersRepo],
    deps: [DbTestModule],
  };
}
