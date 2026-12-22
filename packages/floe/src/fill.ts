/**
 * What a pick or a filled form puts in the composer, and the way back. The text is what a person
 * would have typed (the option, or one `label: answer` line for each control), because the model
 * reads it next turn as an ordinary message. The message is also the only record of the answer:
 * an answered block reads it back, so a reload shows what the reader chose.
 */
import { resolve } from "./resolve.js";
import { isControl } from "./scope.js";
import { asNumber } from "./read.js";
import { formatValue } from "./format.js";
import type {
  FloeChoiceProps,
  FloeData,
  FloeElement,
  FloeInputProps,
  FloeLang,
  FloeNode,
  FloeOption,
  FloeScope,
  FloeSelectProps,
  FloeSliderProps,
  FloeToggleProps,
} from "./types.js";

const WORDS = {
  zh: { colon: "：", comma: "、", yes: "是", no: "否" },
  en: { colon: ": ", comma: ", ", yes: "Yes", no: "No" },
} as const;

const LANGS = [WORDS.en, WORDS.zh] as const;

/** One control of a form, with what the reader has answered. */
export interface FloeField {
  readonly element: FloeElement;
  readonly label: string;
  /** The state name the control writes. */
  readonly bind: string;
  readonly required: boolean;
  /** The answer as the composer text writes it; "" when there is none. */
  readonly answer: string;
}

/** Outside a Form and bound to nothing, a Choice asks the reader; anywhere else it sets state. */
export function asksReader(element: FloeElement, inForm: boolean): boolean {
  return element.name === "Choice" && !inForm && element.attrs["bind"] === undefined;
}

function labelsOf(options: readonly FloeOption[], picked: readonly (string | number)[]): string[] {
  return options.filter((each) => picked.includes(each.value)).map((each) => each.label);
}

/** The text a Choice's pick puts in the composer. */
export function choiceText(
  props: Pick<FloeChoiceProps, "options">,
  picked: readonly (string | number)[],
  lang: FloeLang,
): string {
  return labelsOf(props.options, picked).join(WORDS[lang].comma);
}

function answerOf(element: FloeElement, props: unknown, lang: FloeLang): string {
  switch (element.name) {
    case "Slider": {
      const { value, format } = props as FloeSliderProps;
      return formatValue(value, format);
    }
    case "Toggle":
      return (props as FloeToggleProps).value ? WORDS[lang].yes : WORDS[lang].no;
    case "Select": {
      const { options, value } = props as FloeSelectProps;
      return value === null ? "" : (labelsOf(options, [value])[0] ?? "");
    }
    case "Choice": {
      const choice = props as FloeChoiceProps;
      return choiceText(choice, choice.picked, lang);
    }
    default:
      return String((props as FloeInputProps).value).trim();
  }
}

/** The controls in a form, in the order they stand, wherever the layout puts them. */
export function fieldsOf(form: FloeElement, scope: FloeScope, lang: FloeLang): FloeField[] {
  const fields: FloeField[] = [];
  const visit = (nodes: readonly FloeNode[]) => {
    for (const node of nodes) {
      if (node.type === "text") continue;
      if (isControl(node)) {
        const props = resolve(node, scope).props as {
          label?: string;
          bind: string;
          required: boolean;
        };
        fields.push({
          element: node,
          label: props.label ?? (props.bind.startsWith("#") ? node.name : props.bind),
          bind: props.bind,
          required: props.required,
          answer: answerOf(node, props, lang),
        });
      }
      visit(node.children);
    }
  };
  visit(form.children);
  return fields;
}

/** The text a submitted form puts in the composer: a line for each answered control. */
export function formText(form: FloeElement, scope: FloeScope, lang: FloeLang): string {
  return fieldsOf(form, scope, lang)
    .filter((field) => field.answer !== "")
    .map((field) => {
      const lines = field.answer.split("\n");
      if (lines.length === 1) return `${field.label}${WORDS[lang].colon}${field.answer}`;
      return [`${field.label}${WORDS[lang].colon.trim()}`, ...lines.map((l) => `  ${l}`)].join(
        "\n",
      );
    })
    .join("\n");
}

/** The ids of required controls the reader has not answered. */
export function missingInForm(form: FloeElement, scope: FloeScope): string[] {
  return fieldsOf(form, scope, "en")
    .filter((field) => field.required && field.answer === "")
    .map((field) => field.element.id);
}

/* ------------------------------------------------------------------------ the way back --- */

/** The options a list names, in either language's separator; null when it names anything else. */
function namedOptions(options: readonly FloeOption[], text: string): (string | number)[] | null {
  const byLength = [...options].sort((a, b) => b.label.length - a.label.length);
  const found: (string | number)[] = [];
  let rest = text.trim();
  while (rest !== "") {
    const option = byLength.find((each) => {
      const label = each.label.trim();
      return (
        label !== "" && rest.startsWith(label) && /^\s*(?:$|[,、，])/.test(rest.slice(label.length))
      );
    });
    if (option === undefined) return null;
    found.push(option.value);
    rest = rest.slice(option.label.trim().length).replace(/^\s*[,、，]?\s*/, "");
  }
  return found.length === 0 ? null : found;
}

/** The options a message picked from a Choice, or null when the message is not a pick. */
export function readChoiceText(
  props: Pick<FloeChoiceProps, "options" | "multiple">,
  message: string,
): (string | number)[] | null {
  const picked = namedOptions(props.options, message);
  return picked === null || (picked.length > 1 && !props.multiple) ? null : picked;
}

function changeFrom(element: FloeElement, props: unknown, answer: string): FloeData | undefined {
  switch (element.name) {
    case "Slider":
      return asNumber(answer.replace(/^[A-Z]{1,3}[$ ]?(?=[\d-])/, ""));
    case "Toggle": {
      const word = answer.toLowerCase();
      if (LANGS.some((each) => each.yes.toLowerCase() === word)) return true;
      return LANGS.some((each) => each.no.toLowerCase() === word) ? false : undefined;
    }
    case "Select":
      return namedOptions((props as FloeSelectProps).options, answer)?.[0];
    case "Choice": {
      const choice = props as FloeChoiceProps;
      const picked = readChoiceText(choice, answer);
      return picked === null ? undefined : choice.multiple ? picked : picked[0];
    }
    default:
      return answer;
  }
}

/** A form's answers read back from the message they were sent in; null when it names no control. */
export function readFormText(
  form: FloeElement,
  scope: FloeScope,
  message: string,
): Record<string, FloeData> | null {
  // The longest label first, so that "Name" never takes the line of "Name of owner".
  const fields = fieldsOf(form, scope, "en").sort((a, b) => b.label.length - a.label.length);
  const lines = message.split(/\r?\n/);
  const changes: Record<string, FloeData> = {};
  let named = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const field = fields.find(
      ({ label }) => line.startsWith(label) && /^\s*[:：]/.test(line.slice(label.length)),
    );
    if (field === undefined || Object.hasOwn(changes, field.bind)) continue;
    named = true;
    let answer = line
      .slice(field.label.length)
      .replace(/^\s*[:：]\s*/, "")
      .trim();
    if (answer === "") {
      const block: string[] = [];
      while (i + 1 < lines.length && lines[i + 1]!.startsWith("  "))
        block.push(lines[++i]!.slice(2));
      answer = block.join("\n").trim();
    }
    if (answer === "") continue;
    const change = changeFrom(field.element, resolve(field.element, scope).props, answer);
    if (change !== undefined) changes[field.bind] = change;
  }
  return named ? changes : null;
}
