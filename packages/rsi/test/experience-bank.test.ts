/**
 * The experience bank (src/experience-bank.ts).
 *
 * - Given a lesson, When appended twice with the same content, Then it is banked once and
 *   both appends return the same entry; When the version or benchmark differs, Then it is a
 *   new entry.
 * - Given stored lessons, When append/list/export results are edited, Then the bank is
 *   untouched.
 * - Given several lessons, When listed, Then they read in append order.
 * - Given a persisted bank, When restored, Then entries survive and duplicates are dropped.
 */
import { describe, expect, it } from "vitest";
import { ExperienceBank } from "../src/index.js";

describe("append", () => {
  it("banks identical content once and keeps distinct contexts apart", async () => {
    const bank = new ExperienceBank();
    const content = { text: "Add the marker.", agent_state_version: "v1", benchmark_id: "b" };
    const first = await bank.append(content);
    const again = await bank.append({ ...content });
    expect(again).toEqual(first);
    expect(again).not.toBe(first);
    expect(bank.list()).toHaveLength(1);
    expect(first.id).toMatch(/^[0-9a-f]{64}$/);
    await bank.append({ ...content, agent_state_version: "v2" });
    await bank.append({ ...content, benchmark_id: "other" });
    expect(bank.list()).toHaveLength(3);
  });

  it("keeps stored entries private on append, list and export", async () => {
    const bank = new ExperienceBank();
    const content = { text: "original", agent_state_version: "v1", benchmark_id: "b" };
    const appended = await bank.append(content);
    appended.text = "modified";
    bank.list()[0]!.text = "modified";
    bank.toJSON().entries[0]!.text = "modified";
    const expected = { id: appended.id, ...content };
    expect(bank.list()).toEqual([expected]);
    const again = await bank.append({ ...content });
    expect(again).toEqual(expected);
    expect(bank.list()).toEqual([expected]);
  });

  it("lists lessons in append order and round-trips through JSON", async () => {
    const bank = new ExperienceBank();
    await bank.append({ text: "one", agent_state_version: null, benchmark_id: null });
    await bank.append({ text: "two", agent_state_version: "v1", benchmark_id: "b" });
    expect(bank.list().map((e) => e.text)).toEqual(["one", "two"]);
    const json = bank.toJSON();
    json.entries.push({ ...json.entries[0]! });
    const restored = ExperienceBank.fromJSON(JSON.parse(JSON.stringify(json)));
    expect(restored.list().map((e) => e.text)).toEqual(["one", "two"]);
  });
});
