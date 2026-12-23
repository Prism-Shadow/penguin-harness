/** The presets' to-do is worked out once per answer of the server, whoever asks (preset-todo.ts). */
import { expect, it, vi } from "vitest";
import * as sync from "../src/lib/model-catalog-sync";
import { presetTodoOf } from "../src/lib/preset-todo";

type Answer = Parameters<typeof presetTodoOf>[0];
const answer = (models: { provider: string; modelId: string }[]) => ({ models }) as Answer;

it("walks the catalog once per answer, and again for a new one", () => {
  const walks = vi.spyOn(sync, "catalogDelta");
  const empty = answer([]);
  const first = presetTodoOf(empty)!;
  expect(presetTodoOf(empty)).toBe(first);
  expect(walks).toHaveBeenCalledTimes(1);

  const [provider, ...id] = first.items[0]!.split("/");
  const next = presetTodoOf(answer([{ provider: provider!, modelId: id.join("/") }]))!;
  expect(next.count).toBe(first.count - 1);
  expect(walks).toHaveBeenCalledTimes(2);
});

it("remembers that nothing is missing", () => {
  const all = sync.catalogDelta([]).refs.map((ref) => {
    const [provider, ...id] = ref.split("/");
    return { provider: provider!, modelId: id.join("/") };
  });
  const walks = vi.spyOn(sync, "catalogDelta");
  walks.mockClear();
  const full = answer(all);
  expect(presetTodoOf(full)).toBeNull();
  expect(presetTodoOf(full)).toBeNull();
  expect(walks).toHaveBeenCalledTimes(1);
});
