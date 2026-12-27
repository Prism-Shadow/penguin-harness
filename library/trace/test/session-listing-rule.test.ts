/**
 * The listing rule: which list a Session is in, computed on every read from its source and the
 * user's two marks, so nothing on disk is rewritten to move a Session between lists.
 *
 * - A person's conversation is active until the user archives it.
 * - A Session a program opened (api / schedule / cli) is in the background with nothing written.
 * - Once the user keeps it, it is active; once the user archives it, it is archived.
 * - A subagent or company Session is in no list, whatever marks its row carries.
 * - A row whose Trace has not been read yet (no source known) is active, as a person's would be.
 */
import { describe, expect, it } from "vitest";
import type { SessionSource } from "@prismshadow/penguin-core";
import { listCategory } from "../src/listing.js";

const unmarked = { archivedAt: null, keptAt: null };
const archived = { archivedAt: "2026-10-11T08:00:00.000Z", keptAt: null };
const kept = { archivedAt: null, keptAt: "2026-10-11T09:00:00.000Z" };

describe("the listing rule", () => {
  it("lists a person's conversation as active until the user archives it", () => {
    expect(listCategory("user", unmarked)).toBe("active");
    expect(listCategory("user", archived)).toBe("archived");
  });

  it.each(["api", "schedule", "cli"] as const)(
    "lists a %s Session in the background until the user keeps or archives it",
    (source) => {
      expect(listCategory(source, unmarked)).toBe("background");
      expect(listCategory(source, kept)).toBe("active");
      expect(listCategory(source, archived)).toBe("archived");
    },
  );

  it.each(["subagent", "company"] as const)(
    "lists a %s Session nowhere, whatever its marks",
    (source: SessionSource) => {
      for (const marks of [unmarked, archived, kept])
        expect(listCategory(source, marks)).toBe(null);
    },
  );

  it("lists a row whose Trace has not been read yet as active", () => {
    expect(listCategory(undefined, unmarked)).toBe("active");
    expect(listCategory(undefined, archived)).toBe("archived");
  });
});
