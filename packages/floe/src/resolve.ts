/**
 * An element's attributes as the props its component takes: expressions worked out against the
 * scope, each value read by its schema, defaults filled in, and every problem named. It never
 * throws, and a prop that could not be read is simply absent, so what was valid still shows.
 */
import { evaluate } from "./evaluate.js";
import { asNumber, figure } from "./read.js";
import { SCHEMA, type AttributeSchema } from "./schema.js";
import { bindOf } from "./scope.js";
import { toText } from "./functions.js";
import type {
  FloeChartProps,
  FloeChoiceProps,
  FloeComponentName,
  FloeData,
  FloeElement,
  FloeInputProps,
  FloeOption,
  FloeProblem,
  FloeProps,
  FloeResolved,
  FloeScope,
  FloeSelectProps,
  FloeSliderProps,
  FloeStatProps,
  FloeText,
  FloeToggleProps,
} from "./types.js";

type Values = Record<string, unknown>;

interface Context {
  readonly element: FloeElement;
  readonly scope: FloeScope;
  readonly problems: FloeProblem[];
}

function report(
  { element, problems }: Context,
  code: FloeProblem["code"],
  severity: FloeProblem["severity"],
  message: string,
  attribute?: string,
): void {
  problems.push({
    code,
    severity,
    message,
    component: element.name,
    ...(attribute === undefined ? {} : { attribute }),
    line: element.line,
  });
}

/** One attribute's value; undefined when it is absent, unreadable or still to come. */
function readAttribute(context: Context, name: string, schema: AttributeSchema): unknown {
  const { element, scope } = context;
  const expr = Object.hasOwn(element.attrs, name) ? element.attrs[name] : undefined;
  if (expr === undefined) {
    if (schema.needed !== undefined && element.tagDone) {
      const example = `<${element.name} ${name}=… >`.replace(" >", ">");
      report(
        context,
        "missing-attribute",
        schema.needed,
        `${element.name} needs \`${name}\` (${schema.reader.type}), as in ${example}`,
        name,
      );
    }
    return schema.fallback;
  }
  const { value, problem } = evaluate(expr, scope);
  if (problem !== undefined) {
    report(context, problem.code, "error", `\`${name}\`: ${problem.message}`, name);
  }
  if (value === undefined || value === null) return schema.fallback;
  const result = schema.reader.read(value);
  if ("value" in result) return result.value;
  // A list that has only begun to arrive has no entry to read yet.
  if (element.tagDone) {
    const given = toText(value).slice(0, 40);
    report(
      context,
      "bad-value",
      "error",
      `\`${name}\` of ${element.name} wants ${result.wants}; it is ${given === "" ? "empty" : `\`${given}\``}`,
      name,
    );
  }
  return schema.fallback;
}

/** Drops absent entries, so that a prop is either there with a value or not there. */
function present(values: Values): Values {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

/* ----------------------------------------------- what a component works out itself --- */

function stat(props: FloeStatProps, context: Context): FloeStatProps {
  if (
    props.format === "percent" &&
    context.element.tagDone &&
    typeof props.value === "number" &&
    props.value !== 0 &&
    Math.abs(props.value) < 1
  ) {
    report(
      context,
      "bad-value",
      "warning",
      `\`value\` of a percent is written as it reads: 42 is 42%, so ${props.value} shows as ${props.value}%`,
      "value",
    );
  }
  if (props.delta !== undefined || props.from === undefined || props.value === undefined) {
    return props;
  }
  const from = asNumber(props.from);
  const to = asNumber(props.value);
  if (from === undefined || to === undefined) return props;
  return { ...props, delta: Number((to - from).toPrecision(12)) };
}

function chart(props: Omit<FloeChartProps, "x"> & Partial<FloeChartProps>, context: Context) {
  const series = props.series ?? [];
  const longest = Math.max(0, ...series.map((each) => each.values.length));
  const x = props.x ?? Array.from({ length: longest }, (_, i) => i + 1);
  if (props.x !== undefined && context.element.tagDone) {
    const off = series.find((each) => each.values.length !== x.length);
    if (off !== undefined) {
      report(
        context,
        "bad-value",
        "error",
        `\`series\` "${off.name}" has ${off.values.length} values for ${x.length} entries of \`x\`; give one value for each, null for a gap`,
        "series",
      );
    }
  }
  const named = series.map((each) =>
    each.name === "" ? { ...each, name: props.title ?? "" } : each,
  );
  return { ...props, x, series: named };
}

function slider(props: FloeSliderProps, held: FloeData | undefined): FloeSliderProps {
  const min = props.min;
  const wanted = props.max ?? Math.max(100, min + 100);
  const max = wanted > min ? wanted : min + 1;
  const step = props.step ?? (max - min <= 1 ? (max - min) / 20 : 1);
  const value = Math.min(max, Math.max(min, asNumber(held) ?? min));
  return { ...props, min, max, step: Math.min(step, max - min), value };
}

/** The option a stored value stands for: by value, else by label, whatever type it was typed in. */
export function pickedOption(
  options: readonly FloeOption[],
  value: FloeData | undefined,
): FloeOption | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const wanted = String(value);
  return (
    options.find((each) => String(each.value) === wanted) ??
    options.find((each) => each.label === wanted)
  );
}

function choice(props: FloeChoiceProps, held: FloeData | undefined): FloeChoiceProps {
  const options = props.options ?? [];
  const values = Array.isArray(held) ? (held as readonly FloeData[]) : [held];
  const picked = options
    .filter((each) => values.some((value) => pickedOption(options, value) === each))
    .map((each) => each.value);
  return { ...props, options, picked: props.multiple ? picked : picked.slice(0, 1) };
}

function select(props: FloeSelectProps, held: FloeData | undefined): FloeSelectProps {
  const options = props.options ?? [];
  return { ...props, options, value: pickedOption(options, held)?.value ?? null };
}

function toggle(props: FloeToggleProps, held: FloeData | undefined): FloeToggleProps {
  return { ...props, value: held === true || held === "true" };
}

function input(props: FloeInputProps, held: FloeData | undefined): FloeInputProps {
  const read = held === undefined || held === null ? undefined : figure.read(held);
  const value = read !== undefined && "value" in read ? read.value : "";
  return { ...props, value: props.type === "number" ? value : String(value) };
}

/** What a component's own props need beyond reading its attributes. */
function finish(name: FloeComponentName, props: Values, context: Context): Values {
  const { element, scope } = context;
  const as = <T>() => props as unknown as T;
  const done = (value: object) => value as Values;
  switch (name) {
    case "Stat":
      return done(stat(as<FloeStatProps>(), context));
    case "Chart":
      return done(chart(as<FloeChartProps>(), context));
    case "Evolution":
      if (props["phase"] !== "done") delete props["outcome"];
      return props;
    case "Slider":
    case "Select":
    case "Choice":
    case "Toggle":
    case "Input": {
      Object.assign(props, bindOf(element));
      const held = scope.get(props["bind"] as string);
      if (name === "Slider") return done(slider(as<FloeSliderProps>(), held));
      if (name === "Select") return done(select(as<FloeSelectProps>(), held));
      if (name === "Choice") return done(choice(as<FloeChoiceProps>(), held));
      if (name === "Toggle") return done(toggle(as<FloeToggleProps>(), held));
      return done(input(as<FloeInputProps>(), held));
    }
    default:
      return props;
  }
}

export function resolve<N extends FloeComponentName>(
  element: FloeElement<N>,
  scope: FloeScope,
): FloeResolved<N> {
  const context: Context = { element, scope, problems: [...element.problems] };
  const props: Values = {};
  if (element.name === "State") {
    for (const [name, expr] of Object.entries(element.attrs)) {
      const { value, problem } = evaluate(expr, scope);
      if (problem !== undefined) report(context, problem.code, "error", problem.message, name);
      props[name] = value;
    }
  } else {
    const attributes = SCHEMA[element.name as FloeComponentName].attributes;
    for (const [name, schema] of Object.entries(
      attributes as Readonly<Record<string, AttributeSchema>>,
    )) {
      // The state name is read by its own rule, and names, not values, belong in it.
      if (name !== "bind") props[name] = readAttribute(context, name, schema);
    }
  }
  const finished = finish(element.name, present(props), context);
  return { props: finished as unknown as FloeProps[N], problems: context.problems };
}

/** A text node's Markdown for the current state. */
export function textOf(node: FloeText, scope: FloeScope): string {
  return node.parts
    .map((part) => {
      if (typeof part === "string") return part;
      const { value, problem } = evaluate(part.expr, scope);
      // A name nobody declared was never state: show what was written.
      return problem?.code === "unknown-name" ? `{${part.source}}` : toText(value);
    })
    .join("");
}
