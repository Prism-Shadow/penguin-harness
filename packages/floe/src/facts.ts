/** What a tree declares: its state names and its parse problems, kept per node so a long reply is walked once. */
import { isControl, type FloeControlName } from "./catalog.js";
import { NAME, namesIn } from "./expr.js";
import type { FloeElement, FloeExpr, FloeIssue, FloeNode, FloeStateName } from "./types.js";

interface Facts {
  /** From `<State>`. */
  declared: readonly FloeStateName[];
  /** From a control's `bind`. */
  bound: readonly FloeStateName[];
  issues: readonly FloeIssue[];
}

const cache = new WeakMap<FloeNode, Facts>();
const NONE: Facts = { declared: [], bound: [], issues: [] };

/** The facts of a list of closed nodes, kept by the list itself: while a block streams, all before it is unchanged. */
const settledFacts = new WeakMap<readonly FloeNode[], Facts>();

/** `settled` are the closed nodes the tree begins with, `rest` the ones still open. */
export function factsOf(
  settled: readonly FloeNode[],
  rest: readonly FloeNode[],
): {
  state: readonly FloeStateName[];
  issues: readonly FloeIssue[];
} {
  let before = settledFacts.get(settled);
  if (before === undefined) {
    before = merge(settled.map(nodeFacts));
    settledFacts.set(settled, before);
  }
  const open = merge(rest.map(nodeFacts));
  if (open === NONE) return { state: stateOf(before), issues: before.issues };
  const all = merge([before, open]);
  return { state: stateOf(all), issues: all.issues };
}

const states = new WeakMap<Facts, readonly FloeStateName[]>();

/** The first declaration of a name holds, and a `<State>` anywhere comes before a control. */
function stateOf(facts: Facts): readonly FloeStateName[] {
  let state = states.get(facts);
  if (state === undefined) {
    const seen = new Set<string>();
    state = [...facts.declared, ...facts.bound].filter(
      ({ name }) => !seen.has(name) && seen.add(name),
    );
    states.set(facts, state);
  }
  return state;
}

function merge(all: readonly Facts[]): Facts {
  const some = all.filter((facts) => facts !== NONE);
  if (some.length <= 1) return some[0] ?? NONE;
  return {
    declared: some.flatMap((facts) => facts.declared),
    bound: some.flatMap((facts) => facts.bound),
    issues: some.flatMap((facts) => facts.issues),
  };
}

function nodeFacts(node: FloeNode): Facts {
  if (node.kind === "markdown") return NONE;
  let facts = cache.get(node);
  if (facts === undefined) {
    const own: Facts = {
      declared: node.name === "State" ? declaredBy(node) : [],
      bound: isControl(node.name)
        ? [stateName(bindOf(node).name, initOf(node as FloeElement<FloeControlName>))]
        : [],
      issues: node.issues,
    };
    facts = merge([own, ...node.children.map(nodeFacts)]);
    cache.set(node, facts);
  }
  return facts;
}

const stateName = (name: string, init: FloeExpr): FloeStateName => ({
  name,
  init,
  computed: namesIn(init).size > 0,
});

/** `<State nights={3} />`, and the other way it gets written: `<State name="nights" value={3} />`. */
function declaredBy(node: FloeElement): FloeStateName[] {
  const { show: _, ...attrs } = node.attrs;
  const { name, ...others } = attrs;
  const [key, ...more] = Object.keys(others);
  if (
    name?.op === "value" &&
    typeof name.value === "string" &&
    NAME.test(name.value) &&
    more.length === 0 &&
    (key === "value" || key === "initial" || key === "default")
  ) {
    return [stateName(name.value, others[key]!)];
  }
  return Object.entries(attrs)
    .filter(([each]) => NAME.test(each))
    .map(([each, init]) => stateName(each, init));
}

const FIRST_VALUE = ["value", "default", "defaultValue", "checked", "initial"] as const;

/** The state name a control changes, and what is wrong with the one that was written. */
export function bindOf(node: FloeElement): { name: string; issue?: string } {
  const own = `#${node.id}`;
  const { bind, name, value } = node.attrs;
  if (bind !== undefined) {
    const written = bind.op === "name" ? bind.name : bind.op === "value" ? bind.value : null;
    if (typeof written === "string" && NAME.test(written)) return { name: written };
    return { name: own, issue: '`bind` takes one plain name, as in bind="nights"' };
  }
  // `value={nights}` on a control means the same thing.
  if (value?.op === "name") return { name: value.name };
  if (name?.op === "value" && typeof name.value === "string" && NAME.test(name.value)) {
    return { name: name.value };
  }
  return { name: own };
}

function initOf(node: FloeElement<FloeControlName>): FloeExpr {
  const written = FIRST_VALUE.map((key) => node.attrs[key]).find((expr) => expr !== undefined);
  if (written !== undefined && written.op !== "name") return written;
  switch (node.name) {
    case "Slider":
      return node.attrs.min ?? { op: "value", value: 0 };
    case "Toggle":
      return { op: "value", value: false };
    case "Choice":
      return node.attrs.multiple !== undefined
        ? { op: "value", value: [] }
        : { op: "value", value: null };
    case "Select":
      return { op: "value", value: null };
    default:
      return { op: "value", value: "" };
  }
}
