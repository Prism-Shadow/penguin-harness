/**
 * The components: what each one is for, what it holds and what its attributes are. The single
 * source the parser, `resolve`, the check and the guide all read. An attribute's `doc` is written
 * for the model, so it says what the reader sees, in as few words as do it.
 */
import * as read from "./read.js";
import type { Reader } from "./read.js";
import { isFormat } from "./format.js";
import type {
  FloeCalloutTone,
  FloeChartKind,
  FloeComponentName,
  FloeData,
  FloeEvolutionOutcome,
  FloeEvolutionPhase,
  FloeInputType,
  FloeProps,
  FloeStepState,
  FloeTone,
} from "./types.js";

export interface AttributeSchema {
  readonly reader: Reader<unknown>;
  /** "error": without it the component says nothing. "warning": it reads worse without. */
  readonly needed?: "error" | "warning";
  readonly fallback?: FloeData;
  /** Other spellings read as this attribute. */
  readonly also?: readonly string[];
  readonly doc?: string;
}

export interface ComponentSchema<N extends FloeComponentName = FloeComponentName> {
  readonly group: "layout" | "content" | "input" | "evolution";
  readonly doc: string;
  /** Has no content: `<Stat …>` ends where its tag does, with or without the slash. */
  readonly empty?: boolean;
  /** Belongs directly or indirectly inside this one. A second one ends the first. */
  readonly inside?: FloeComponentName;
  readonly attributes: { readonly [K in Exclude<keyof FloeProps[N], "bound">]?: AttributeSchema };
}

const TONES: Reader<FloeTone> = read.oneOf(["neutral", "info", "success", "warning", "danger"], {
  default: "neutral",
  muted: "neutral",
  note: "info",
  primary: "info",
  tip: "success",
  good: "success",
  positive: "success",
  caution: "warning",
  warn: "warning",
  attention: "warning",
  bad: "danger",
  negative: "danger",
  error: "danger",
  critical: "danger",
});

const CALLOUT_TONES: Reader<FloeCalloutTone> = read.oneOf(["note", "tip", "caution", "warning"], {
  info: "note",
  neutral: "note",
  important: "note",
  success: "tip",
  danger: "warning",
  error: "warning",
});

const STEP_STATES: Reader<FloeStepState> = read.oneOf(["todo", "active", "done", "failed"], {
  pending: "todo",
  upcoming: "todo",
  current: "active",
  in_progress: "active",
  running: "active",
  complete: "done",
  completed: "done",
  success: "done",
  error: "failed",
});

const CHART_KINDS: Reader<FloeChartKind> = read.oneOf(["line", "bar", "area", "scatter", "donut"], {
  pie: "donut",
  column: "bar",
});

const INPUT_TYPES: Reader<FloeInputType> = read.oneOf(["text", "number", "date", "long"], {
  textarea: "long",
  multiline: "long",
});

const FORMAT: Reader<string> = {
  type: "usd|cny|…|percent|integer|number",
  read(value) {
    return typeof value === "string" && isFormat(value.trim())
      ? { value: value.trim().toLowerCase() }
      : { wants: 'a currency code ("usd"), "percent", "integer" or "number"' };
  },
};

const title = (doc?: string): AttributeSchema => ({
  reader: read.text,
  ...(doc === undefined ? {} : { doc }),
});

/** Every control: its words, the state it drives, and whether a form insists on it. */
const CONTROL = {
  label: { reader: read.text, needed: "warning", also: ["title", "question"] },
  bind: { reader: read.text, also: ["name", "id"] },
  required: { reader: read.flag, fallback: false },
} satisfies Record<string, AttributeSchema>;

export const SCHEMA: { readonly [N in FloeComponentName]: ComponentSchema<N> } = {
  Card: {
    group: "layout",
    doc: "one object: a title and what belongs to it",
    attributes: {
      title: { reader: read.text, also: ["label"] },
      subtitle: { reader: read.text, also: ["description"] },
      tone: { reader: TONES, fallback: "neutral" },
    },
  },
  Row: { group: "layout", doc: "side by side", attributes: {} },
  Stack: { group: "layout", doc: "one under another", attributes: {} },
  Grid: {
    group: "layout",
    doc: "columns of equal width",
    attributes: { cols: { reader: read.columns, fallback: 2, also: ["columns"] } },
  },
  Tabs: { group: "layout", doc: "alternatives, one at a time; holds Tab", attributes: {} },
  Tab: {
    group: "layout",
    doc: "one alternative",
    inside: "Tabs",
    attributes: { label: { reader: read.text, needed: "warning", also: ["title", "name"] } },
  },
  Details: {
    group: "layout",
    doc: "folded until opened",
    attributes: { summary: { reader: read.text, needed: "warning", also: ["title", "label"] } },
  },
  Stat: {
    group: "content",
    doc: "one figure",
    empty: true,
    attributes: {
      label: { reader: read.text, needed: "warning", also: ["title", "name"] },
      value: { reader: read.figure, needed: "error" },
      format: { reader: FORMAT },
      from: { reader: read.figure, also: ["previous"], doc: "earlier value; shows the change" },
      delta: { reader: read.figure, also: ["change"] },
      source: { reader: read.text },
      asOf: { reader: read.text, also: ["asof", "date"] },
    },
  },
  Chart: {
    group: "content",
    doc: "a chart with its table",
    empty: true,
    attributes: {
      kind: { reader: CHART_KINDS, fallback: "line", also: ["type"] },
      title: title(),
      x: { reader: read.labels, also: ["labels", "categories"] },
      series: { reader: read.series, needed: "error", also: ["data", "values"] },
      yMin: { reader: read.number },
      yMax: { reader: read.number },
      source: { reader: read.text },
    },
  },
  Steps: {
    group: "content",
    doc: "a procedure or a plan; holds Step",
    attributes: { title: title() },
  },
  Step: {
    group: "content",
    doc: "one step, its text inside",
    inside: "Steps",
    attributes: {
      title: { reader: read.text, also: ["label", "name"] },
      state: { reader: STEP_STATES, also: ["status"] },
    },
  },
  Callout: {
    group: "content",
    doc: "the one thing not to miss, its text inside",
    attributes: {
      tone: { reader: CALLOUT_TONES, fallback: "note", also: ["type", "kind"] },
      title: title(),
    },
  },
  Progress: {
    group: "content",
    doc: "how far along",
    empty: true,
    attributes: {
      label: { reader: read.text, also: ["title"] },
      value: { reader: read.number, needed: "error", fallback: 0 },
      max: { reader: read.positive, fallback: 100, also: ["total"] },
    },
  },
  Badge: {
    group: "content",
    doc: "a short status word, its text inside",
    attributes: { tone: { reader: TONES, fallback: "neutral", also: ["color", "variant"] } },
  },
  Timeline: {
    group: "content",
    doc: "what happens when; holds Event",
    attributes: { title: title() },
  },
  Event: {
    group: "content",
    doc: "one moment, its text inside",
    inside: "Timeline",
    attributes: {
      at: { reader: read.text, needed: "warning", also: ["time", "date", "when"] },
      title: { reader: read.text, also: ["label", "name"] },
    },
  },
  State: {
    group: "input",
    doc: "declares names and starting values",
    empty: true,
    attributes: {},
  },
  Slider: {
    group: "input",
    doc: "a number in a range",
    empty: true,
    attributes: {
      ...CONTROL,
      min: { reader: read.number, fallback: 0 },
      max: { reader: read.number },
      step: { reader: read.positive },
      format: { reader: FORMAT },
      value: { reader: read.number },
    },
  },
  Select: {
    group: "input",
    doc: "one of many, in a menu",
    empty: true,
    attributes: {
      ...CONTROL,
      options: { reader: read.options, needed: "error", also: ["items", "choices"] },
      value: { reader: read.figure },
    },
  },
  Choice: {
    group: "input",
    doc: "one of a few, all in view",
    empty: true,
    attributes: {
      ...CONTROL,
      options: { reader: read.options, needed: "error", also: ["items", "choices"] },
      multiple: { reader: read.flag, fallback: false },
    },
  },
  Toggle: {
    group: "input",
    doc: "on or off",
    empty: true,
    attributes: { ...CONTROL, value: { reader: read.flag, also: ["checked"] } },
  },
  Input: {
    group: "input",
    doc: "typed text",
    empty: true,
    attributes: {
      ...CONTROL,
      type: { reader: INPUT_TYPES, fallback: "text", also: ["kind"] },
      placeholder: { reader: read.text },
      value: { reader: read.figure },
    },
  },
  Form: {
    group: "input",
    doc: "holds inputs; submitting puts the answers in the reader's message box",
    attributes: {
      title: title(),
      submit: { reader: read.text, also: ["submitLabel", "action"] },
    },
  },
  Button: {
    group: "input",
    doc: "changes state or suggests a message; never sends",
    attributes: {
      label: { reader: read.text, also: ["title"] },
      set: { reader: read.changes, doc: "{name: value}" },
      send: { reader: read.text, doc: "text for the message box" },
    },
  },
  Evolution: {
    group: "evolution",
    doc: "a run of Self-Evolution Mode, printed by its script",
    empty: true,
    attributes: {
      phase: {
        reader: read.oneOf<FloeEvolutionPhase>([
          "baseline",
          "review",
          "optimize",
          "verify",
          "done",
        ]),
        needed: "error",
        fallback: "baseline",
      },
      outcome: { reader: read.oneOf<FloeEvolutionOutcome>(["improved", "kept", "rolled_back"]) },
      agent: { reader: read.agentVersions },
      versions: { reader: read.texts, fallback: [] },
      scores: { reader: read.scores, fallback: [] },
      causes: { reader: read.texts, fallback: [] },
      check: { reader: read.secondTask },
      lesson: { reader: read.lesson },
    },
  },
};

export const COMPONENT_NAMES = Object.keys(SCHEMA) as readonly FloeComponentName[];

const NAMES: ReadonlySet<string> = new Set(COMPONENT_NAMES);

export function isComponentName(name: string): name is FloeComponentName {
  return NAMES.has(name);
}

/** Attributes any JSX element may carry out of habit; they mean nothing here and do no harm. */
export const IGNORED_ATTRIBUTES: ReadonlySet<string> = new Set([
  "key",
  "className",
  "class",
  "style",
  "width",
  "height",
  "icon",
]);

/** The attribute a spelling stands for, with its schema. */
export function attributeOf(
  component: FloeComponentName,
  spelling: string,
): { name: string; schema: AttributeSchema } | undefined {
  const attributes = SCHEMA[component].attributes as Readonly<Record<string, AttributeSchema>>;
  if (Object.hasOwn(attributes, spelling)) return { name: spelling, schema: attributes[spelling]! };
  for (const [name, schema] of Object.entries(attributes)) {
    if (schema.also?.includes(spelling) === true) return { name, schema };
  }
  return undefined;
}
