import type { ModelsResponse } from "@prismshadow/penguin-server/api";
import { catalogDelta } from "./model-catalog-sync";
import { presetUpdateTodo, type Todo } from "./todo-badges";

const known = new WeakMap<ModelsResponse, Todo | null>();

/**
 * The to-do of the presets a saved table lacks, worked out once per answer of the server: it walks
 * the whole built-in catalog (3 to 5 ms), and every badge asks for it, again each time the sidebar
 * comes back. It holds model references and no words, so it is the same in every language.
 */
export function presetTodoOf(answer: ModelsResponse): Todo | null {
  let todo = known.get(answer);
  if (todo === undefined) {
    todo = presetUpdateTodo(catalogDelta(answer.models));
    known.set(answer, todo);
  }
  return todo;
}
