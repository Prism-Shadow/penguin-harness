/** An answer read again keeps the object that is held when it says the same (lib/keep-equal.ts). */
import { expect, it } from "vitest";
import { keepEqual } from "../src/lib/keep-equal";

const answer = () => ({
  scope: "p",
  value: { models: [{ id: "a", price: 1 }, { id: "b" }], none: null },
});

it("keeps what is held for an equal answer, and takes any other", () => {
  const held = answer();
  expect(keepEqual(held, answer())).toBe(held);
  const others: unknown[] = [null, [], {}, { ...answer(), scope: "q" }, { ...answer(), more: 1 }];
  const deep = answer();
  deep.value.models[1] = { id: "c" };
  const shorter = answer();
  shorter.value.models.pop();
  const gained = answer();
  gained.value.models[1] = { id: "b", price: 0 };
  for (const other of [...others, deep, shorter, gained])
    expect(keepEqual<unknown>(held, other)).toBe(other);
  expect(keepEqual<unknown>(null, held)).toBe(held);
  const none: unknown[] = [];
  expect(keepEqual<unknown>(none, [])).toBe(none);
  expect(keepEqual<unknown>(none, {})).not.toBe(none);
});
