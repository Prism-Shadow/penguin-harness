/**
 * The state of one reply: each declared name with its starting value, the reader's changes on
 * top, and the names whose value is computed from others.
 */
import { evaluate } from "./evaluate.js";
import type { FloeDoc, FloeScope, FloeStateName, FloeValue } from "./types.js";

/** `changes` holds what the reader changed, by state name. A computed name ignores a change. */
export function createScope(
  doc: Pick<FloeDoc, "state">,
  changes: Readonly<Record<string, FloeValue>> = {},
): FloeScope {
  const declared = new Map<string, FloeStateName>(doc.state.map((entry) => [entry.name, entry]));
  const known = new Map<string, FloeValue>();
  const pending = new Set<string>();
  const scope: FloeScope = {
    get(name) {
      const ready = known.get(name);
      if (ready !== undefined) return ready;
      const entry = declared.get(name);
      if (entry === undefined) return undefined;
      if (!entry.computed && Object.hasOwn(changes, name)) {
        known.set(name, changes[name]!);
        return changes[name]!;
      }
      // Two names computed from each other have no value.
      if (pending.has(name)) return null;
      pending.add(name);
      const { value } = evaluate(entry.init, scope);
      pending.delete(name);
      known.set(name, value);
      return value;
    },
  };
  return scope;
}
