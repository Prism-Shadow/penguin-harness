/**
 * Readers: each turns the value a reply gave for an attribute into the type its component takes,
 * or says in words what the attribute wants. They are lenient about spelling and strict about
 * meaning: "42" is 42 and "success" is a tone of a callout, but a value that would have to be
 * guessed is refused.
 */
import type { FloeData, FloeEvolutionCheck, FloeEvolutionScore, FloeOption } from "./types.js";

/** `wants` completes "`label` wants …". */
export interface Refused {
  readonly wants: string;
}
export type Read<T> = { readonly value: T } | Refused;

export interface Reader<T> {
  /** The type as the guide prints it. */
  readonly type: string;
  read(value: FloeData): Read<T>;
}

type Fields = { readonly [key: string]: FloeData };

function isFields(value: FloeData | undefined): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A number, or text that is one: "1,200", "$180" and "42%" are, "3 nights" is not. */
export function asNumber(value: FloeData | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const text = value
    .trim()
    .replace(/^([-+]?)[$¥€£]/, "$1")
    .replace(/%$/, "");
  if (!/^[-+]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return undefined;
  return Number(text.replaceAll(",", ""));
}

function asText(value: FloeData | undefined): string | undefined {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  return typeof value === "number" ? String(value) : undefined;
}

export const text: Reader<string> = {
  type: "text",
  read(value) {
    const found = asText(value);
    return found === undefined ? { wants: 'text, as in name="text"' } : { value: found };
  },
};

export const number: Reader<number> = {
  type: "number",
  read(value) {
    const found = asNumber(value);
    return found === undefined ? { wants: "a number, as in name={3}" } : { value: found };
  },
};

export const positive: Reader<number> = {
  type: "number",
  read(value) {
    const found = asNumber(value);
    return found === undefined || found <= 0 ? { wants: "a number above 0" } : { value: found };
  },
};

export const columns: Reader<number> = {
  type: "1-4",
  read(value) {
    const found = asNumber(value);
    return found === undefined
      ? { wants: "a number from 1 to 4" }
      : { value: Math.min(4, Math.max(1, Math.round(found))) };
  },
};

/** A figure: a number, or text when the figure is not one ("3 nights", "TBD"). */
export const figure: Reader<string | number> = {
  type: "number or text",
  read(value) {
    // Only bare digits become a number, so that "$180" keeps its sign.
    if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
      return { value: Number(value) };
    }
    if (typeof value === "number" && Number.isFinite(value)) return { value };
    const found = asText(value);
    return found === undefined ? { wants: "a number or text" } : { value: found };
  },
};

export const flag: Reader<boolean> = {
  type: "true or false",
  read(value) {
    if (typeof value === "boolean") return { value };
    if (value === "true" || value === "false") return { value: value === "true" };
    return { wants: "true or false" };
  },
};

/** One of `words`; `others` maps further words a model reaches for onto them. */
export function oneOf<T extends string>(
  words: readonly T[],
  others: Readonly<Record<string, T>> = {},
): Reader<T> {
  return {
    type: words.join("|"),
    read(value) {
      const word =
        typeof value === "string" ? value.trim().toLowerCase().replaceAll(/[\s-]/g, "_") : "";
      const found = words.find((each) => each === word);
      if (found !== undefined) return { value: found };
      return Object.hasOwn(others, word)
        ? { value: others[word]! }
        : { wants: `one of ${words.join(", ")}` };
    },
  };
}

function option(value: FloeData): FloeOption | undefined {
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim() === "" ? undefined : { value, label: String(value) };
  }
  if (!isFields(value)) return undefined;
  const label = asText(value["label"]) ?? asText(value["name"]) ?? asText(value["title"]);
  const own = value["value"];
  const picked = typeof own === "string" || typeof own === "number" ? own : label;
  if (picked === undefined) return undefined;
  const note = asText(value["note"]) ?? asText(value["description"]);
  return { value: picked, label: label ?? String(picked), ...(note === undefined ? {} : { note }) };
}

export const options: Reader<readonly FloeOption[]> = {
  type: "list of text or {value, label, note}",
  read(value) {
    const list = Array.isArray(value) ? (value as readonly FloeData[]).map(option) : [];
    const found = list.filter((each): each is FloeOption => each !== undefined);
    const unique = found.filter(
      (each, i) => found.findIndex((other) => other.value === each.value) === i,
    );
    return unique.length === 0
      ? { wants: 'a list, as in options={["A", "B"]}' }
      : { value: unique };
  },
};

export const texts: Reader<readonly string[]> = {
  type: "list of text",
  read(value) {
    if (typeof value === "string") return { value: [value] };
    if (!Array.isArray(value)) return { wants: 'a list of text, as in name={["a", "b"]}' };
    return {
      value: (value as readonly FloeData[]).map(asText).filter((each) => each !== undefined),
    };
  },
};

export const labels: Reader<readonly (string | number)[]> = {
  type: "list of text or numbers",
  read(value) {
    if (!Array.isArray(value)) return { wants: 'a list, as in x={["Mon", "Tue"]}' };
    return {
      value: (value as readonly FloeData[]).map((each) =>
        typeof each === "number" ? each : (asText(each) ?? ""),
      ),
    };
  },
};

function reading(value: FloeData): number | null {
  return asNumber(value) ?? null;
}

export interface SeriesRead {
  readonly name: string;
  readonly values: readonly (number | null)[];
  readonly unit?: string;
}

function oneSeries(value: FloeData, place: number): SeriesRead | undefined {
  if (!isFields(value)) return undefined;
  const values = value["values"] ?? value["data"];
  if (!Array.isArray(values)) return undefined;
  const unit = asText(value["unit"]);
  return {
    name: asText(value["name"]) ?? asText(value["label"]) ?? `${place + 1}`,
    values: (values as readonly FloeData[]).map(reading),
    ...(unit === undefined ? {} : { unit }),
  };
}

export const series: Reader<readonly SeriesRead[]> = {
  type: "list of {name, values, unit?}",
  read(value) {
    const list = Array.isArray(value) ? (value as readonly FloeData[]) : [value];
    // A bare list of numbers is one series that nobody named.
    if (list.length > 0 && list.every((each) => typeof each === "number" || each === null)) {
      return { value: [{ name: "", values: list.map(reading) }] };
    }
    const found = list
      .map(oneSeries)
      .filter((each): each is SeriesRead => each !== undefined && each.values.length > 0);
    return found.length === 0
      ? { wants: 'a list of series, as in series={[{name: "Sales", values: [3, 5]}]}' }
      : { value: found };
  },
};

export const agentVersions: Reader<{ readonly from: number; readonly to: number }> = {
  type: "{from, to}",
  read(value) {
    const from = isFields(value) ? asNumber(value["from"]) : undefined;
    const to = isFields(value) ? asNumber(value["to"]) : undefined;
    return from === undefined
      ? { wants: "Agent versions, as in agent={{from: 4, to: 5}}" }
      : { value: { from, to: to ?? from } };
  },
};

export const scores: Reader<readonly FloeEvolutionScore[]> = {
  type: "list of {name, values, max, total?}",
  read(value) {
    const list = Array.isArray(value) ? (value as readonly FloeData[]) : [];
    const found = list.flatMap((each): FloeEvolutionScore[] => {
      if (!isFields(each) || !Array.isArray(each["values"])) return [];
      const name = asText(each["name"]);
      const max = asNumber(each["max"]) ?? 100;
      if (name === undefined || max <= 0) return [];
      const values = (each["values"] as readonly FloeData[]).map(reading);
      return [{ name, values, max, total: each["total"] === true }];
    });
    return found.length === 0
      ? { wants: 'a list of scores, as in scores={[{name: "Total", values: [60], max: 100}]}' }
      : { value: found };
  },
};

export const secondTask: Reader<FloeEvolutionCheck> = {
  type: "{name, from, to, max}",
  read(value) {
    const fields = isFields(value) ? value : {};
    const name = asText(fields["name"]);
    const from = asNumber(fields["from"]);
    const to = asNumber(fields["to"]);
    const max = asNumber(fields["max"]) ?? 100;
    return name === undefined || from === undefined || to === undefined || max <= 0
      ? {
          wants:
            'both scores of the second task, as in check={{name: "…", from: 70, to: 90, max: 100}}',
        }
      : { value: { name, from, to, max } };
  },
};

export interface LessonRead {
  readonly kind: "skill" | "agents_md";
  readonly name?: string;
  readonly summary?: string;
}

export const lesson: Reader<LessonRead> = {
  type: "{kind, name, summary}",
  read(value) {
    const kind = isFields(value) ? value["kind"] : undefined;
    if (!isFields(value) || (kind !== "skill" && kind !== "agents_md")) {
      return { wants: 'where the lesson was saved, as in lesson={{kind: "skill", name: "…"}}' };
    }
    const name = asText(value["name"]);
    const summary = asText(value["summary"]);
    return {
      value: {
        kind,
        ...(name === undefined ? {} : { name }),
        ...(summary === undefined ? {} : { summary }),
      },
    };
  },
};

/** The new values of a Button: any object of state names. */
export const changes: Reader<Readonly<Record<string, FloeData>>> = {
  type: "{name: value}",
  read(value) {
    return isFields(value) ? { value } : { wants: "new state values, as in set={{nights: 3}}" };
  },
};
