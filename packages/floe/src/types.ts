/**
 * Floe: UI blocks in a streamed reply, written as JSX-like tags in ordinary Markdown.
 *
 * This file is the shape every part of the package and its renderers share: the tree the parser
 * yields, the props each component resolves to, and the diagnostics. It holds types only.
 *
 * How the pieces fit, for a renderer:
 *
 * 1. The parser turns reply text into a `FloeDoc`. It is append-only: a node keeps its `id` while
 *    text arrives, and a node that is no longer `open` is the same object in every later doc.
 * 2. `scopeOf(doc, changes)` gives the reply's state: what the reply declares, with the reader's
 *    own changes on top. A renderer stores only the changes.
 * 3. `resolve(element, scope)` gives an element's typed props, with defaults filled in, and the
 *    problems found. It never throws. `textOf(node, scope)` gives a text node's Markdown.
 */

/** A value an expression can produce. There are no functions and no class instances. */
export type FloeData =
  string | number | boolean | null | readonly FloeData[] | { readonly [key: string]: FloeData };

/* ------------------------------------------------------------------ expressions --- */

export type FloeUnaryOp = "-" | "+" | "!";
export type FloeBinaryOp =
  "+" | "-" | "*" | "/" | "%" | "<" | "<=" | ">" | ">=" | "==" | "!=" | "&&" | "||" | "??";

/** A parsed expression. `===` and `!==` parse to `==` and `!=`; equality never converts types. */
export type FloeExpr =
  | { readonly kind: "literal"; readonly value: string | number | boolean | null }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "array"; readonly items: readonly FloeExpr[] }
  | { readonly kind: "object"; readonly entries: readonly (readonly [string, FloeExpr])[] }
  | { readonly kind: "template"; readonly parts: readonly (string | FloeExpr)[] }
  | { readonly kind: "member"; readonly object: FloeExpr; readonly key: FloeExpr }
  | { readonly kind: "unary"; readonly op: FloeUnaryOp; readonly operand: FloeExpr }
  | {
      readonly kind: "binary";
      readonly op: FloeBinaryOp;
      readonly left: FloeExpr;
      readonly right: FloeExpr;
    }
  | {
      readonly kind: "conditional";
      readonly test: FloeExpr;
      readonly then: FloeExpr;
      readonly else: FloeExpr;
    }
  | { readonly kind: "call"; readonly name: string; readonly args: readonly FloeExpr[] };

/* ------------------------------------------------------------------------- tree --- */

/**
 * A run of Markdown. Outside every component it is the reply's own prose, untouched, and has one
 * part. Inside a component, `{expr}` splits it; `textOf` joins the parts for the current state.
 */
export interface FloeText {
  readonly type: "text";
  readonly id: string;
  readonly parts: readonly FloeTextPart[];
  /** More text may still arrive. */
  readonly open: boolean;
}

/** Markdown as written (dedented inside a component), or an expression with its source text. */
export type FloeTextPart = string | { readonly expr: FloeExpr; readonly source: string };

export interface FloeElement<N extends FloeComponentName = FloeComponentName> {
  readonly type: "element";
  /**
   * Stable for the life of the reply: the node's place among its siblings, joined by dots
   * ("2", "2.0", "2.1.0"). Use it as the React key and to key any state of the block itself.
   */
  readonly id: string;
  readonly name: N;
  /** Attributes received so far, unresolved. An unfinished one is absent, or a shorter array. */
  readonly attrs: Readonly<Record<string, FloeExpr>>;
  readonly children: readonly FloeNode[];
  /** The opening tag has fully arrived: no attribute is still to come. */
  readonly tagDone: boolean;
  /** The closing tag has not arrived. False once the reply ends, closed or not. */
  readonly open: boolean;
  /** Syntax problems in this element. `resolve` adds the problems of its values. */
  readonly problems: readonly FloeProblem[];
  /** 1-based line of the opening tag in the reply. */
  readonly line: number;
}

export type FloeNode = FloeText | FloeElement;

export interface FloeDoc {
  readonly nodes: readonly FloeNode[];
  /** Every `<State>` value in the reply; the first declaration of a name wins. */
  readonly state: Readonly<Record<string, FloeExpr>>;
  /** Problems that belong to no element (a stray closing tag). */
  readonly problems: readonly FloeProblem[];
  /** The reply has ended: every node is closed. */
  readonly done: boolean;
}

/* ------------------------------------------------------------------------ state --- */

/** What the reader changed, by state name. The only thing a renderer has to store. */
export type FloeChanges = Readonly<Record<string, FloeData>>;

/** The values expressions see. A name that has not arrived yet reads as undefined. */
export interface FloeScope {
  get(name: string): FloeData | undefined;
  has(name: string): boolean;
  /** The reply has ended, so an unknown name is a problem rather than text still to come. */
  readonly done: boolean;
}

/* ------------------------------------------------------------------ diagnostics --- */

export type FloeProblemCode =
  /** The expression does not parse, or uses something the language does not have. */
  | "bad-expression"
  /** A name no State declares and no control binds. */
  | "unknown-name"
  /** Not an attribute of this component. */
  | "unknown-attribute"
  /** The attribute's value has the wrong type or is not one of the allowed words. */
  | "bad-value"
  /** The component needs this attribute to say anything. */
  | "missing-attribute"
  /** The tag itself is malformed. */
  | "bad-tag"
  /** The component was never closed, or its closing tag matches nothing. */
  | "unclosed"
  | "stray-close"
  /** The component does not belong here (a Tab outside Tabs). */
  | "misplaced"
  /** A tag in the middle of a sentence; it shows as its text. */
  | "inline-tag"
  /** Too deep, too long, or too much work. */
  | "too-large";

export interface FloeProblem {
  readonly code: FloeProblemCode;
  /** An error lost something the author wrote; a warning did not. */
  readonly severity: "error" | "warning";
  /** English, one sentence that says what is wrong and how to write it instead. */
  readonly message: string;
  readonly component?: string;
  readonly attribute?: string;
  /** 1-based line in the reply. */
  readonly line: number;
}

/** What `resolve` returns: typed props with defaults, and every problem of the element. */
export interface FloeResolved<N extends FloeComponentName = FloeComponentName> {
  readonly props: FloeProps[N];
  readonly problems: readonly FloeProblem[];
}

/** The whole-reply check, for tests, scripts and the guide's examples. */
export interface FloeReport {
  /** No errors; warnings may remain. */
  readonly ok: boolean;
  /** Top-level blocks, and how many of them (with everything inside) have no error. */
  readonly blocks: number;
  readonly validBlocks: number;
  readonly problems: readonly FloeProblem[];
}

/* ------------------------------------------------------------------- components --- */

/** Card and Badge. neutral is the default. */
export type FloeTone = "neutral" | "info" | "success" | "warning" | "danger";
export type FloeCalloutTone = "note" | "tip" | "caution" | "warning";

/**
 * How a number is written: "number" (1,234.5), "integer", "percent" (42 is 42%), or a currency
 * code in lower case ("usd", "cny", "eur"). `formatValue` applies it.
 */
export type FloeFormat = string;

export interface FloeCardProps {
  title?: string;
  subtitle?: string;
  tone: FloeTone;
}

/** Children side by side, wrapping when narrow. */
export type FloeRowProps = Record<never, never>;
/** Children on top of one another. */
export type FloeStackProps = Record<never, never>;

export interface FloeGridProps {
  /** 1 to 4; the renderer uses fewer on a narrow column. Default 2. */
  cols: number;
}

/** Holds Tab elements. The open tab is the renderer's own state. */
export type FloeTabsProps = Record<never, never>;
export interface FloeTabProps {
  label?: string;
}

export interface FloeDetailsProps {
  summary?: string;
}

/** One figure. `from` shows a change as from, to and difference. */
export interface FloeStatProps {
  label?: string;
  value?: string | number;
  format?: FloeFormat;
  from?: string | number;
  /**
   * The difference as given, or value minus from when both are numbers. A number takes the
   * Stat's format; text is shown as written.
   */
  delta?: string | number;
  source?: string;
  /** When the figure was true, as written ("2026-12-22", "Q3"). */
  asOf?: string;
}

export type FloeChartKind = "line" | "bar" | "area" | "scatter" | "donut";

export interface FloeChartSeries {
  readonly name: string;
  /** One per x; null is a gap. May be shorter than x while the reply streams. */
  readonly values: readonly (number | null)[];
  readonly unit?: string;
}

/** scatter: x is numeric and values are the y of each point. donut: x names the slices. */
export interface FloeChartProps {
  kind: FloeChartKind;
  title?: string;
  /** Never empty when there are values: 1, 2, 3… when the reply gives none. */
  x: readonly (string | number)[];
  series: readonly FloeChartSeries[];
  yMin?: number;
  yMax?: number;
  source?: string;
}

/** Holds Step elements. */
export interface FloeStepsProps {
  title?: string;
}
export type FloeStepState = "todo" | "active" | "done" | "failed";
export interface FloeStepProps {
  title?: string;
  /** Absent when the reply gives none: a plain numbered instruction, not a progress list. */
  state?: FloeStepState;
}

export interface FloeCalloutProps {
  tone: FloeCalloutTone;
  title?: string;
}

export interface FloeProgressProps {
  label?: string;
  value: number;
  /** Default 100. Above 0. */
  max: number;
}

/** Its children are its text. */
export interface FloeBadgeProps {
  tone: FloeTone;
}

/** Holds Event elements. */
export interface FloeTimelineProps {
  title?: string;
}
export interface FloeEventProps {
  /** When, as written. */
  at?: string;
  title?: string;
}

/** Declares state by its attributes; draws nothing. */
export type FloeStateProps = Readonly<Record<string, FloeData>>;

/** What every control has. */
export interface FloeControlProps {
  label?: string;
  /**
   * The state name the control reads and writes. When the reply names none it is one made from
   * the element's id, so a control always works; `bound` says which.
   */
  bind: string;
  bound: boolean;
  required: boolean;
}

export interface FloeSliderProps extends FloeControlProps {
  value: number;
  min: number;
  max: number;
  step: number;
  format?: FloeFormat;
}

export interface FloeOption {
  readonly value: string | number;
  readonly label: string;
  readonly note?: string;
}

export interface FloeSelectProps extends FloeControlProps {
  value: string | number | null;
  options: readonly FloeOption[];
}

/**
 * Options in view. With `bind`, or inside a Form, a pick changes state. On its own it is a
 * question to the reader, and the pick puts `choiceText` in the composer.
 */
export interface FloeChoiceProps extends FloeControlProps {
  options: readonly FloeOption[];
  multiple: boolean;
  /** The picked options' values, also when only one can be picked. */
  picked: readonly (string | number)[];
}

export interface FloeToggleProps extends FloeControlProps {
  value: boolean;
}

export type FloeInputType = "text" | "number" | "date" | "long";
export interface FloeInputProps extends FloeControlProps {
  /** "" when empty; a number input stores a number once it has one. */
  value: string | number;
  type: FloeInputType;
  placeholder?: string;
}

/** Holds controls. Submitting puts `formText` in the composer; it sends nothing. */
export interface FloeFormProps {
  title?: string;
  /** The button's words; the renderer has a localized default. */
  submit?: string;
}

/** Its children, or `label`, are its text. */
export interface FloeButtonProps {
  label?: string;
  /** New state values, already worked out for the current state: merge them into the changes. */
  set?: Readonly<Record<string, FloeData>>;
  /** Text for the composer. Never sent by itself. */
  send?: string;
}

/* -------------------------------------------------------------------- evolution --- */

export type FloeEvolutionPhase = "baseline" | "review" | "optimize" | "verify" | "done";
export type FloeEvolutionOutcome = "improved" | "kept" | "rolled_back";

export interface FloeEvolutionScore {
  readonly name: string;
  /** Raw points, one per entry of `versions`; null when that version has no score. */
  readonly values: readonly (number | null)[];
  readonly max: number;
  readonly total: boolean;
}

/**
 * A second task of the same kind, kept sealed from whoever wrote the lesson and done by both
 * versions. `from` is the old version's score and `to` the new one's, in points out of `max`.
 */
export interface FloeEvolutionCheck {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly max: number;
}

/** One run of Self-Evolution Mode. What is not known yet is absent, never zero. */
export interface FloeEvolutionProps {
  phase: FloeEvolutionPhase;
  /** Only with phase "done". */
  outcome?: FloeEvolutionOutcome;
  /** Agent versions before and after; equal when the version did not change. */
  agent?: { readonly from: number; readonly to: number };
  versions: readonly string[];
  scores: readonly FloeEvolutionScore[];
  causes: readonly string[];
  /** Absent until both versions have been scored on it. */
  check?: FloeEvolutionCheck;
  lesson?: {
    readonly kind: "skill" | "agents_md";
    readonly name?: string;
    readonly summary?: string;
  };
}

/** `evolutionView(props)`: the arithmetic the card, its table and the text fallback share. */
export interface FloeEvolutionView {
  /**
   * The versions on the x axis. The first is the baseline; a run stops at the first version it
   * accepts, so a later one is adopted only when it is the last of an improved run, and every
   * other scored one was rejected.
   */
  readonly points: readonly {
    readonly name: string;
    readonly role: "baseline" | "adopted" | "rejected" | "pending";
  }[];
  /** The total first, then the criteria in the order given. */
  readonly rows: readonly {
    readonly name: string;
    readonly total: boolean;
    readonly max: number;
    readonly values: readonly (number | null)[];
    /** 0 to 100, each value as a share of this row's own maximum. */
    readonly percents: readonly (number | null)[];
    /** Last scored point minus the first, in points; absent with fewer than two scores. */
    readonly change?: number;
  }[];
  /** The second task, worked out like a row. `held`: the new version did no worse on it. */
  readonly check?: FloeEvolutionCheck & {
    readonly percents: { readonly from: number; readonly to: number };
    readonly change: number;
    readonly held: boolean;
  };
}

/* ----------------------------------------------------------------- name → props --- */

export interface FloeProps {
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
  State: FloeStateProps;
  Slider: FloeSliderProps;
  Select: FloeSelectProps;
  Choice: FloeChoiceProps;
  Toggle: FloeToggleProps;
  Input: FloeInputProps;
  Form: FloeFormProps;
  Button: FloeButtonProps;
  Evolution: FloeEvolutionProps;
}

export type FloeComponentName = keyof FloeProps;

/** The languages Floe words its own text in (fallback, composer text). */
export type FloeLang = "zh" | "en";
