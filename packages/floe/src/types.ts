/**
 * Floe: the shapes the language shares with everything that reads a reply — the renderer, the text
 * fallback, the checker.
 *
 * A reply is Markdown. A line that starts with `<Name`, where Name is a known component, opens a
 * block; everything else stays Markdown. The parser turns any prefix of a reply into a valid tree
 * (`FloeDoc`), and `resolveProps` turns an element's written attributes into the typed, defaulted
 * props below. A renderer reads only those two: it never sees source text or an expression.
 *
 * No model code runs. `{…}` holds a small expression language that this package parses and
 * evaluates itself, with bounded work.
 */

// ------------------------------------------------------------------ values and expressions

/** What an expression evaluates to, and what the reader's state holds: plain JSON-like data. */
export type FloeValue =
  null | boolean | number | string | readonly FloeValue[] | { readonly [key: string]: FloeValue };

/** A parsed expression. Opaque to a renderer: `evaluate` reads it. */
export type FloeExpr =
  | { op: "value"; value: FloeValue }
  | { op: "name"; name: string }
  | { op: "array"; items: readonly FloeExpr[] }
  | { op: "object"; entries: readonly (readonly [string, FloeExpr])[] }
  | { op: "template"; parts: readonly (string | FloeExpr)[] }
  | { op: "unary"; sign: "-" | "+" | "!"; of: FloeExpr }
  | { op: "binary"; sign: FloeBinary; left: FloeExpr; right: FloeExpr }
  | { op: "if"; test: FloeExpr; then: FloeExpr; else: FloeExpr }
  | { op: "member"; of: FloeExpr; key: FloeExpr }
  | { op: "call"; fn: string; args: readonly FloeExpr[] }
  /** `x => expr`, only as the second argument of `map` and `filter`. */
  | { op: "each"; params: readonly string[]; body: FloeExpr };

export type FloeBinary =
  "+" | "-" | "*" | "/" | "%" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "&&" | "||" | "??";

/** The names an expression can read: the reply's state, with the reader's changes on top. */
export interface FloeScope {
  /** Undefined for a name the reply does not declare. */
  get(name: string): FloeValue | undefined;
}

// ------------------------------------------------------------------ the tree

/**
 * A problem in a block. `message` tells the author what is wrong and how to write it instead.
 * An `error` means part of the block is not drawn as written; a `warning` costs the reader nothing.
 */
export interface FloeIssue {
  level: "error" | "warning";
  code: string;
  message: string;
  /** 1-based line in the reply. */
  line: number;
  /** The component the problem is in. */
  component?: string;
}

interface FloeNodeBase {
  /**
   * The node's place in the tree ("2", "2.0.1"). It never changes while the reply streams, so it
   * is the key to render and to keep a control's local state by.
   */
  id: string;
  /** 1-based line the node starts on. */
  line: number;
  /** Still being written: the reply ends inside this node. Always false once the reply is done. */
  open: boolean;
}

/** A run of Markdown between components. `markdownOf` gives its text for a scope. */
export interface FloeMarkdown extends FloeNodeBase {
  kind: "markdown";
  /** The text, cut at each `{expr}`; outside a component there is one string part. */
  parts: readonly (string | FloeExpr)[];
}

/** A component. `resolveProps` gives its typed props for a scope. */
export interface FloeElement<Name extends FloeName = FloeName> extends FloeNodeBase {
  kind: "element";
  name: Name;
  /** The attributes as written, by their written names. */
  attrs: Readonly<Record<string, FloeExpr>>;
  children: readonly FloeNode[];
  /**
   * The opening tag is complete, so no attribute can still arrive. Before that a list being
   * written already gives its finished items.
   */
  tagDone: boolean;
  /** What the parser found wrong in the tag itself; `resolveProps` adds what it finds in a value. */
  issues: readonly FloeIssue[];
}

export type FloeNode = FloeMarkdown | FloeElement;

/** One declared state name. */
export interface FloeStateName {
  name: string;
  /**
   * What it starts at. When the expression reads other names the value is computed: it follows
   * them, and no control can change it.
   */
  init: FloeExpr;
  computed: boolean;
}

/** A parsed reply. A node that did not change since the last parse is the same object. */
export interface FloeDoc {
  nodes: readonly FloeNode[];
  /** Every name the reply declares: each `<State>` attribute, then each control's `bind`. */
  state: readonly FloeStateName[];
  /** The reply is complete. Until then, what is not finished yet is not reported as a problem. */
  done: boolean;
  /** Every problem the parser found, in order. */
  issues: readonly FloeIssue[];
}

// ------------------------------------------------------------------ props

export type FloeTone = "neutral" | "info" | "success" | "warning" | "danger";
export type FloeStatus = "done" | "now" | "todo";

/** How a figure is written. `formatFigure` applies it. */
export interface FloeFigure {
  /**
   * `number` (default), `compact` (1.2M), `percent` (12 is "12%"), `ratio` (0.12 is "12%"), or an ISO currency code in
   * lower case (`usd`, `cny`).
   */
  format?: string;
  /** After the figure: "km", "days". */
  unit?: string;
  /** Digits after the decimal point; by default as many as the figure needs, at most 2. */
  digits?: number;
}

/** Where a figure comes from. */
export interface FloeEvidence {
  source?: string;
  /** An http(s) address of the source. */
  href?: string;
  /** When it was read or measured, as the reply writes it. */
  asOf?: string;
}

export interface FloeCardProps extends FloeEvidence {
  title?: string;
  subtitle?: string;
  tone?: FloeTone;
}

export interface FloeRowProps {
  align: "start" | "center" | "end" | "between";
}

export type FloeStackProps = Record<never, never>;

export interface FloeGridProps {
  /** 1–4; the most columns there is room for when absent. A narrow reply uses fewer. */
  columns?: number;
}

export type FloeTabsProps = Record<never, never>;

export interface FloeTabProps {
  label: string;
}

export interface FloeDetailsProps {
  title: string;
  /** Starts open. */
  open: boolean;
}

export interface FloeStatProps extends FloeFigure, FloeEvidence {
  label?: string;
  value: number | string;
  /** The value before: the reader sees from, to and the difference. */
  from?: number;
  /** Which direction is good news; colours the difference. */
  better?: "up" | "down";
  note?: string;
  tone?: FloeTone;
}

export type FloeChartKind = "line" | "bar" | "area" | "scatter" | "donut";

export interface FloeChartSeries {
  name: string;
  /** One per entry of `x`; null is a gap. */
  values: readonly (number | null)[];
}

/**
 * One shape whatever the author wrote (`x` + `series`, or rows in `data` with `x="column"` and
 * `y="column"`). A donut has one series, its slices named by `x`. A scatter's `x` is numbers.
 */
export interface FloeChartProps extends FloeFigure, FloeEvidence {
  kind: FloeChartKind;
  title?: string;
  x: readonly (string | number)[];
  series: readonly FloeChartSeries[];
  xLabel?: string;
  yLabel?: string;
  /** The value axis; from the data when absent. */
  min?: number;
  max?: number;
  /** bar, area: series on top of each other. */
  stacked: boolean;
  /** scatter: the name of each point, by the index of `x`. */
  labels?: readonly string[];
}

export interface FloeStepsProps {
  title?: string;
}

export interface FloeStepProps {
  title?: string;
  status?: FloeStatus;
}

export interface FloeCalloutProps {
  tone: FloeTone;
  title?: string;
}

export interface FloeProgressProps extends FloeFigure {
  label?: string;
  value: number;
  max: number;
  tone?: FloeTone;
}

export interface FloeBadgeProps {
  /** From `label` or the tag's text. */
  label: string;
  tone: FloeTone;
}

export interface FloeTimelineProps {
  title?: string;
}

export interface FloeEventProps extends FloeEvidence {
  time?: string;
  title?: string;
  status?: FloeStatus;
  tone?: FloeTone;
}

export interface FloeOption {
  label: string;
  /** What the state holds when it is picked; the label when the author gave none. */
  value: string | number | boolean;
  description?: string;
}

/** What every control has. Its current value is `scope.get(bind)`. */
export interface FloeControl {
  /** The state name it changes. A control the author did not bind gets a name of its own. */
  bind: string;
  label?: string;
  hint?: string;
  /** In a Form: must be answered before it is sent. */
  required: boolean;
}

export interface FloeSliderProps extends FloeControl, FloeFigure {
  min: number;
  max: number;
  step: number;
}

export interface FloeSelectProps extends FloeControl {
  options: readonly FloeOption[];
  placeholder?: string;
}

export interface FloeChoiceProps extends FloeControl {
  options: readonly FloeOption[];
  /** The state holds an array of values. */
  multiple: boolean;
  /** Picking puts the picked option in the composer. It never sends. */
  send: boolean;
}

export type FloeToggleProps = FloeControl;

export interface FloeInputProps extends FloeControl {
  type: "text" | "number" | "date" | "time" | "email" | "url";
  /** More than one line of text. */
  multiline: boolean;
  placeholder?: string;
  unit?: string;
  min?: number;
  max?: number;
}

export interface FloeFormProps {
  title?: string;
  /** The words on its button; the renderer has a default. Sending fills the composer (`formText`). */
  submit?: string;
}

export interface FloeButtonProps {
  /** From `label` or the tag's text. */
  label: string;
  /** State changes, evaluated for the scope it was resolved in. */
  set?: Readonly<Record<string, FloeValue>>;
  /** Text for the composer. It is put there and never sent. */
  send?: string;
  /**
   * What it asks for is not an answer to this reply, and its text says by itself what it means, so
   * it still works once the conversation has moved on (undoing one named upgrade). Absent = the
   * button closes with the question, as answers do. Written by scripts; the guide leaves it out.
   */
  anytime?: boolean;
}

// ------------------------------------------------------------------ Evolution

export type FloeEvolutionPhase = "baseline" | "review" | "optimize" | "verify" | "done";
export type FloeEvolutionOutcome = "improved" | "kept" | "rolled_back";

export interface FloeEvolutionScore {
  name: string;
  /** Raw points, one per entry of `versions`; null when a version has none. */
  values: readonly (number | null)[];
  max: number;
  /** The sum of the others. */
  total: boolean;
  /**
   * The points are the judges' opinion. Written on every row that is not `measured`; a row marked
   * neither way counts as judged too.
   */
  judged: boolean;
  /** Rests on something nobody could look up or run, so it has no points; false when it was checked. */
  unverified: boolean;
  /** Its points are the share of `trials` passed; false when judges gave them. Never on the total. */
  measured: boolean;
}

/** One frozen set of trials that every version ran: how many each passed. */
export interface FloeEvolutionTrials {
  /** One per entry of `versions`; null when a version did not run them. */
  passed: readonly (number | null)[];
  total: number;
}

export interface FloeEvolutionCheck {
  name?: string;
  from?: number;
  to?: number;
  max: number;
  /** `sibling`: another task of the same kind. `retest`: the same task once more. */
  kind: "sibling" | "retest";
}

export interface FloeEvolutionLesson {
  kind: "skill" | "agents_md";
  name?: string;
  summary?: string;
}

/** One thing that is better about the result in use, in words: how it was and how it is. */
export interface FloeEvolutionGain {
  what: string;
  before: string;
  after: string;
}

/** A scored version as the reader knows it. */
export interface FloeEvolutionVersion {
  /**
   * What the run calls it (`Round 2`). Where it wrote only `V1`, `V2`: the Agent's version (`v5`),
   * or `Attempt 1` for one that never became a version.
   */
  name: string;
  /** The number in a name the run gave, for a place too narrow for the name. */
  round?: number;
  adopted: boolean;
  /** Scored and turned down; false as well while the run is still deciding. */
  rejected: boolean;
  /** Why it was turned down, when the report says so. */
  reason?: string;
}

/**
 * A run of Self-Evolution Mode. A value that is not known is absent, never zero.
 *
 * A run that confirmed a gain speaks twice: `verify` with `best`, the scores and what is better,
 * as soon as the reader can have the result; later `done` without scores, for what became of the
 * version (`evolutionPart`). A run may also end with one report that holds everything.
 */
export interface FloeEvolutionProps {
  phase: FloeEvolutionPhase;
  /** Only when `phase` is `done`. */
  outcome?: FloeEvolutionOutcome;
  /** The Agent's version before and after; equal when it did not change. */
  agent?: { from: number; to: number };
  /** One key per scored version. What to call each is `evolutionVersions`' to say. */
  versions: readonly string[];
  /** The version whose result is in use, by index in `versions`; absent in an older report. */
  best?: number;
  /** The harder task the scores are about, where they are not about the reader's own. */
  task?: string;
  /** What is better about the result in use, the thing noticed first in front. */
  better: readonly FloeEvolutionGain[];
  scores: readonly FloeEvolutionScore[];
  /** Versions that were scored and not adopted, by index in `versions`. */
  rejected: readonly number[];
  /** Why a rejected version was not adopted, by its index in `versions`; only the ones given. */
  reasons?: Readonly<Record<number, string>>;
  trials?: FloeEvolutionTrials;
  check?: FloeEvolutionCheck;
  causes: readonly string[];
  lesson?: FloeEvolutionLesson;
  /** Files of the Agent that were changed without a test since `agent.from`. */
  untested?: number;
}

// ------------------------------------------------------------------ the catalog

/** Every component and its props. `State` declares names and draws nothing. */
/**
 * A board of Sessions and how each stands now. The tag names them; what it shows is the host's
 * live data, so a reader sees the present state in a reply written long ago.
 */
export interface FloeSessionsProps {
  title?: string;
  /** Absent: the ones the conversation started. */
  ids?: readonly string[];
}

export interface FloePropsMap {
  Card: FloeCardProps;
  Row: FloeRowProps;
  Stack: FloeStackProps;
  Grid: FloeGridProps;
  Tabs: FloeTabsProps;
  Tab: FloeTabProps;
  Details: FloeDetailsProps;
  Stat: FloeStatProps;
  Chart: FloeChartProps;
  Steps: FloeStepsProps;
  Step: FloeStepProps;
  Callout: FloeCalloutProps;
  Progress: FloeProgressProps;
  Badge: FloeBadgeProps;
  Timeline: FloeTimelineProps;
  Event: FloeEventProps;
  State: Record<never, never>;
  Slider: FloeSliderProps;
  Select: FloeSelectProps;
  Choice: FloeChoiceProps;
  Toggle: FloeToggleProps;
  Input: FloeInputProps;
  Form: FloeFormProps;
  Button: FloeButtonProps;
  Evolution: FloeEvolutionProps;
  Sessions: FloeSessionsProps;
}

export type FloeName = keyof FloePropsMap;

/** An element's props for one scope. */
export interface FloeResolved<Name extends FloeName = FloeName> {
  /**
   * The props, every value checked: a value that is not usable is left out and named in `issues`.
   * Null when there is nothing to draw without a missing one (a Chart with no data yet): keep a
   * quiet place for it while the element is `open`, and draw the fallback text after.
   */
  props: FloePropsMap[Name] | null;
  /** `show={false}`: draw nothing. Any component takes `show`. */
  hidden: boolean;
  issues: readonly FloeIssue[];
}

export type FloeLang = "zh" | "en";
