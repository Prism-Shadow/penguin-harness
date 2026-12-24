/**
 * A form's answers as the text it puts in the composer, one `label: answer` line per control, and
 * the inverse: the answers read back out of the message the reader sent. The message is the only
 * record of what was answered, and it is the reader's own to edit, so the reading takes either
 * language's punctuation, lines in any order, and ignores what names no control.
 */
import { isControl, type FloeControlName } from "./catalog.js";
import { toNumber, toText } from "./functions.js";
import { resolveProps } from "./props.js";
import { createScope } from "./scope.js";
import type {
  FloeControl,
  FloeDoc,
  FloeElement,
  FloeLang,
  FloeNode,
  FloeOption,
  FloeScope,
  FloeValue,
} from "./types.js";

const WORDS = {
  en: { colon: ": ", separator: ", ", yes: "Yes", no: "No" },
  zh: { colon: "：", separator: "、", yes: "是", no: "否" },
} as const;

/** A control with its props, in the order written. */
export interface FloeField {
  name: FloeControlName;
  props: FloeControl;
  options?: readonly FloeOption[];
  multiple: boolean;
  /** Holds a number. */
  numeric: boolean;
}

/** The visible controls in some nodes, `<Form>`s included or alone. */
export function fieldsIn(nodes: readonly FloeNode[], scope: FloeScope): FloeField[] {
  return nodes.flatMap((node) => {
    if (node.kind === "markdown") return [];
    if (!isControl(node.name)) {
      return resolveProps(node, scope).hidden ? [] : fieldsIn(node.children, scope);
    }
    const { props } = resolveProps(node as FloeElement<FloeControlName>, scope);
    if (props === null) return [];
    return [
      {
        name: node.name,
        props,
        ...("options" in props ? { options: props.options } : {}),
        multiple: "multiple" in props && props.multiple,
        numeric: node.name === "Slider" || ("type" in props && props.type === "number"),
      },
    ];
  });
}

/** A value as the reader sees it: the option's label, Yes or No, or the text itself. */
export function answerText(field: FloeField, value: FloeValue | undefined, lang: FloeLang): string {
  const words = WORDS[lang];
  if (field.name === "Toggle") return value ? words.yes : words.no;
  if (Array.isArray(value)) {
    return (value as readonly FloeValue[])
      .map((item) => labelOf(field, item))
      .filter((label) => label !== "")
      .join(words.separator);
  }
  return labelOf(field, value ?? null);
}

const labelOf = (field: FloeField, value: FloeValue): string =>
  field.options?.find((option) => option.value === value)?.label ?? toText(value).trim();

/** What a Form puts in the composer. A question left open has no line. */
export function formText(form: FloeElement, scope: FloeScope, lang: FloeLang): string {
  return fieldsIn(form.children, scope)
    .map((field) => {
      const answer = answerText(field, scope.get(field.props.bind), lang);
      const name = field.props.label ?? field.props.bind;
      return answer === "" ? "" : `${name.replace(/[:：]\s*$/, "")}${WORDS[lang].colon}${answer}`;
    })
    .filter((line) => line !== "")
    .join("\n");
}

/** The state names of required questions that have no answer yet. */
export function missingAnswers(form: FloeElement, scope: FloeScope): string[] {
  return fieldsIn(form.children, scope)
    .filter(({ name, props }) => {
      const value = scope.get(props.bind);
      return (
        props.required &&
        name !== "Toggle" &&
        (value === null ||
          value === undefined ||
          value === "" ||
          (Array.isArray(value) && value.length === 0))
      );
    })
    .map(({ props }) => props.bind);
}

/** The changes a message that answered this reply stands for, by state name; `{}` when it is not an answer. */
export function readAnswers(doc: FloeDoc, message: string): Record<string, FloeValue> {
  const scope = createScope(doc);
  const out = new Map<string, FloeValue>();
  const text = message.trim();
  const lines = text.split(/\r?\n/);
  for (const node of elements(doc.nodes)) {
    if (node.name === "Choice") {
      const [field] = fieldsIn([node], scope);
      const { props } = resolveProps(node as FloeElement<"Choice">, scope);
      const picked = field !== undefined && props?.send ? answerOf(field, text) : undefined;
      if (picked !== undefined) out.set(field!.props.bind, picked);
    }
    if (node.name !== "Form") continue;
    for (const field of fieldsIn(node.children, scope)) {
      const label = (field.props.label ?? field.props.bind).replace(/[:：]\s*$/, "");
      for (const line of lines) {
        const rest = line.trim();
        if (!rest.startsWith(label)) continue;
        const answer = /^\s*[:：]\s*(.+)$/.exec(rest.slice(label.length))?.[1];
        const value = answer === undefined ? undefined : answerOf(field, answer.trim());
        if (value !== undefined) out.set(field.props.bind, value);
      }
    }
  }
  return Object.fromEntries(out);
}

function elements(nodes: readonly FloeNode[]): FloeElement[] {
  return nodes.flatMap((node) =>
    node.kind === "markdown" ? [] : [node, ...elements(node.children)],
  );
}

/** One written answer as the value its control holds; undefined when the control has no such answer. */
function answerOf(field: FloeField, text: string): FloeValue | undefined {
  if (field.name === "Toggle") {
    if (text === WORDS.en.yes || text === WORDS.zh.yes) return true;
    return text === WORDS.en.no || text === WORDS.zh.no ? false : undefined;
  }
  if (field.numeric) return toNumber(text) ?? undefined;
  const { options } = field;
  if (options === undefined) return text;
  const whole = options.find(({ label }) => label === text);
  if (whole !== undefined) return field.multiple ? [whole.value] : whole.value;
  return field.multiple ? listOf(options, text) : undefined;
}

/** Labels joined by a separator, the longest first: a label may contain a comma of its own. */
function listOf(options: readonly FloeOption[], text: string): FloeValue[] | undefined {
  const byLength = [...options].sort((a, b) => b.label.length - a.label.length);
  const picked = new Set<FloeOption>();
  let rest = text;
  while (rest !== "") {
    const next = byLength.find(({ label }) => rest.startsWith(label));
    if (next === undefined) return undefined;
    picked.add(next);
    rest = rest.slice(next.label.length).trimStart();
    if (rest === "") break;
    const separator = /^[,，、]\s*/.exec(rest);
    if (separator === null) return undefined;
    rest = rest.slice(separator[0].length);
  }
  return options.filter((option) => picked.has(option)).map(({ value }) => value);
}
