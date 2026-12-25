/**
 * Scenarios (Given / When / Then):
 * - Given an empty database, when a user row is inserted via UsersRepo, then Users.findById and
 *   UserFinder.findById both return that row and unknown ids return null.
 * - Given multiple users inserted out of order, when list() and count() run, then rows come back
 *   ordered by createdAt ascending then userId ascending and count matches the total.
 * - Given an existing user with profile fields set, when updatePassword runs, then only
 *   passwordHash and passwordIsInitial change while userId and profile fields remain intact.
 * - Given an existing user with displayName and avatar set, when updateProfile omits a key, passes
 *   null, passes a new string, or passes an empty object, then omitted keys stay intact, null
 *   clears, strings replace, and an empty patch performs no update and preserves existing values.
 * - Given a user row containing a passwordHash and null profile fields, when toUserInfo projects
 *   it, then passwordHash is absent and null displayName/avatar keys are omitted rather than null.
 * - Given an existing user, when delete removes it, then findById returns null and count drops.
 */
import { describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { toUserInfo, UsersRepo } from "../src/index.js";
import type { UserFinder, UserRow } from "../src/index.js";

function setup() {
  const db = openDatabase(":memory:");
  const repo = wire(UsersRepo, { db });
  const finder: UserFinder = repo;
  return { db, repo, finder };
}

function user(overrides: Partial<UserRow> = {}): UserRow {
  return {
    userId: "alice",
    passwordHash: "scrypt$16384$8$1$salt$hash",
    isAdmin: false,
    passwordIsInitial: true,
    displayName: null,
    avatar: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("UsersRepo and toUserInfo", () => {
  it("returns inserted users from both Users and UserFinder and null for unknown ids", () => {
    const { repo, finder } = setup();
    const alice = user({ displayName: "Alice" });
    repo.insert(alice);

    expect(repo.findById("alice")).toEqual(alice);
    expect(finder.findById("alice")).toEqual(alice);
    expect(finder.findById("missing")).toBeNull();
  });

  it("lists users ordered by createdAt ascending then userId ascending and counts them", () => {
    const { repo } = setup();
    repo.insert(user({ userId: "zoe", createdAt: "2026-01-01T00:00:00.000Z" }));
    repo.insert(user({ userId: "bob", createdAt: "2026-01-02T00:00:00.000Z" }));
    repo.insert(user({ userId: "alice", createdAt: "2026-01-01T00:00:00.000Z" }));

    expect(repo.count()).toBe(3);
    expect(repo.list().map((r) => r.userId)).toEqual(["alice", "zoe", "bob"]);
  });

  it("updates only passwordHash and passwordIsInitial without changing userId or profile fields", () => {
    const { repo } = setup();
    repo.insert(user({ displayName: "Alice", avatar: "data:image/png;base64,AA==" }));

    repo.updatePassword("alice", "scrypt$16384$8$1$new$hash", false);

    expect(repo.findById("alice")).toEqual(
      user({
        passwordHash: "scrypt$16384$8$1$new$hash",
        passwordIsInitial: false,
        displayName: "Alice",
        avatar: "data:image/png;base64,AA==",
      }),
    );
  });

  it("patches only named profile fields, clears on null, and treats an empty patch as a no-op", () => {
    const { repo } = setup();
    repo.insert(user({ displayName: "Alice", avatar: "data:image/png;base64,AA==" }));

    repo.updateProfile("alice", {});
    expect(repo.findById("alice")?.displayName).toBe("Alice");
    expect(repo.findById("alice")?.avatar).toBe("data:image/png;base64,AA==");

    repo.updateProfile("alice", { displayName: "Alicia" });
    expect(repo.findById("alice")?.displayName).toBe("Alicia");
    expect(repo.findById("alice")?.avatar).toBe("data:image/png;base64,AA==");

    repo.updateProfile("alice", { avatar: null });
    expect(repo.findById("alice")?.displayName).toBe("Alicia");
    expect(repo.findById("alice")?.avatar).toBeNull();
  });

  it("projects UserRow to UserInfo without passwordHash or null profile keys", () => {
    const unset = toUserInfo(user());
    expect(unset).toEqual({
      userId: "alice",
      isAdmin: false,
      passwordIsInitial: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect("passwordHash" in unset).toBe(false);
    expect("displayName" in unset).toBe(false);
    expect("avatar" in unset).toBe(false);

    const set = toUserInfo(user({ displayName: "Alice", avatar: "data:image/png;base64,AA==" }));
    expect(set.displayName).toBe("Alice");
    expect(set.avatar).toBe("data:image/png;base64,AA==");
    expect("passwordHash" in set).toBe(false);
  });

  it("removes a deleted user from findById, list, and count", () => {
    const { repo } = setup();
    repo.insert(user());

    repo.delete("alice");

    expect(repo.findById("alice")).toBeNull();
    expect(repo.list()).toEqual([]);
    expect(repo.count()).toBe(0);
  });
});
