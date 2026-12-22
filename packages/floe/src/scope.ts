/**
 * A reply's state: what its `<State>` tags declare, else the starting value of the control bound
 * to the name, with the reader's own changes on top of both. A declared value that mentions other
 * names follows them.
 */
import { evaluate } from "./evaluate.js";
import { asNumber } from "./read.js";
import type { FloeChanges, FloeData, FloeDoc, FloeElement, FloeNode, FloeScope } from "./types.js";

const MAX_CHAIN = 64;

/** The state name of a control: its `bind`, or one made from its place in the reply. */
export function bindOf(element: FloeElement): { bind: string; bound: boolean } {
  const given = element.attrs["bind"];
  if (given?.kind === "literal" && typeof given.value === "string" && given.value.trim() !== "") {
    return { bind: given.value.trim(), bound: true };
  }
  // `bind={nights}`: the name itself is what is meant.
  if (given?.kind === "name") return { bind: given.name, bound: true };
  return { bind: `#${element.id}`, bound: false };
}

export function isControl(element: FloeElement): boolean {
  return STARTS[element.name] !== undefined;
}

type Start = (read: (name: string) => FloeData | undefined) => FloeData | undefined;

/** What each control holds before the reader touches it, from its own attributes. */
const STARTS: Partial<Record<FloeElement["name"], Start>> = {
  Slider: (read) => numeric(read("value")) ?? numeric(read("min")) ?? 0,
  Select: (read) => read("value") ?? null,
  Choice: (read) => read("value") ?? null,
  Toggle: (read) => read("value") === true || read("value") === "true",
  Input: (read) => read("value") ?? "",
};

function numeric(value: FloeData | undefined): FloeData | undefined {
  return value === undefined || value === null ? undefined : asNumber(value);
}

/** The first control bound to each name, found once per doc and only when a name asks for it. */
const controls = new WeakMap<FloeDoc, ReadonlyMap<string, FloeElement>>();

function controlsOf(doc: FloeDoc): ReadonlyMap<string, FloeElement> {
  const known = controls.get(doc);
  if (known !== undefined) return known;
  const found = new Map<string, FloeElement>();
  const visit = (nodes: readonly FloeNode[]) => {
    for (const node of nodes) {
      if (node.type === "text") continue;
      if (isControl(node)) {
        const { bind } = bindOf(node);
        if (!found.has(bind)) found.set(bind, node);
      }
      visit(node.children);
    }
  };
  visit(doc.nodes);
  controls.set(doc, found);
  return found;
}

export function scopeOf(doc: FloeDoc, changes: FloeChanges = {}): FloeScope {
  const values = new Map<string, FloeData | undefined>();
  const running = new Set<string>();

  const start = (name: string): FloeData | undefined => {
    const declared = Object.hasOwn(doc.state, name) ? doc.state[name] : undefined;
    if (declared !== undefined) return evaluate(declared, scope).value;
    const control = controlsOf(doc).get(name);
    if (control === undefined) return undefined;
    return STARTS[control.name]?.((attribute) => {
      const expr = Object.hasOwn(control.attrs, attribute) ? control.attrs[attribute] : undefined;
      return expr === undefined ? undefined : evaluate(expr, scope).value;
    });
  };

  const scope: FloeScope = {
    done: doc.done,
    has: (name) =>
      Object.hasOwn(changes, name) || Object.hasOwn(doc.state, name) || controlsOf(doc).has(name),
    get: (name) => {
      if (Object.hasOwn(changes, name)) return changes[name];
      if (values.has(name)) return values.get(name);
      // A value that depends on itself has none, nor has one at the end of an endless chain.
      if (running.has(name) || running.size >= MAX_CHAIN) return undefined;
      running.add(name);
      const value = start(name);
      running.delete(name);
      values.set(name, value);
      return value;
    },
  };
  return scope;
}
