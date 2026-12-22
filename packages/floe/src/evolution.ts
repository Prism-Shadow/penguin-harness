/**
 * `<Evolution>`: one run of Self-Evolution Mode. Its attributes are written by a script, so they
 * are read strictly: a value that does not fit is absent, never guessed and never zero.
 */
import type { AttrReader } from "./attr-reader.js";
import { formatChange, formatFigure } from "./format.js";
import type {
  FloeEvolutionCheck,
  FloeEvolutionLesson,
  FloeEvolutionOutcome,
  FloeEvolutionPhase,
  FloeEvolutionProps,
  FloeEvolutionScore,
  FloeLang,
  FloeValue,
} from "./types.js";

const PHASES: Readonly<Record<string, FloeEvolutionPhase>> = {
  baseline: "baseline",
  review: "review",
  optimize: "optimize",
  verify: "verify",
  done: "done",
};
const OUTCOMES: Readonly<Record<string, FloeEvolutionOutcome>> = {
  improved: "improved",
  kept: "kept",
  rolled_back: "rolled_back",
};

type Row = Readonly<Record<string, FloeValue>>;

const rowOf = (value: FloeValue | undefined): Row | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
const listOf = (value: FloeValue | undefined): readonly FloeValue[] =>
  Array.isArray(value) ? (value as readonly FloeValue[]) : [];
const numberOf = (value: FloeValue | undefined): number | undefined =>
  typeof value === "number" ? value : undefined;
const textOf = (value: FloeValue | undefined): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** Only what is known, under its key. */
function known<T extends object>(fields: { [K in keyof T]: T[K] | undefined }): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export function evolutionProps(read: AttrReader): FloeEvolutionProps | null {
  const phase = read.oneOf("phase", PHASES);
  const outcome = read.oneOf("outcome", OUTCOMES);
  const agent = rowOf(read.value("agent"));
  const versions = listOf(read.value("versions")).flatMap((name) => textOf(name) ?? []);
  const scores = listOf(read.value("scores")).flatMap((item) => scoreOf(item, versions.length));
  const rejected = read.value("rejected");
  const check = checkOf(rowOf(read.value("check")));
  const causes = listOf(read.value("causes")).flatMap((cause) => textOf(cause) ?? []);
  const lesson = lessonOf(rowOf(read.value("lesson")));
  const untested = read.number("untested");
  if (phase === undefined) {
    read.missing("phase", 'phase="review"');
    return null;
  }
  const from = numberOf(agent?.from);
  const to = numberOf(agent?.to);
  return {
    phase,
    versions,
    scores,
    causes,
    rejected:
      rejected === undefined
        ? inferRejected(phase, outcome, versions.length)
        : listOf(rejected).flatMap((name) => {
            const index = typeof name === "number" ? name : versions.indexOf(String(name));
            return index >= 0 && index < versions.length ? [index] : [];
          }),
    ...known({
      outcome: phase === "done" ? outcome : undefined,
      agent: from !== undefined && to !== undefined ? { from, to } : undefined,
      check,
      lesson,
      untested: untested !== undefined && untested > 0 ? untested : undefined,
    }),
  };
}

function scoreOf(item: FloeValue, versions: number): FloeEvolutionScore[] {
  const row = rowOf(item);
  const name = textOf(row?.name);
  const max = numberOf(row?.max);
  if (row === undefined || name === undefined || max === undefined || max <= 0) return [];
  const written = listOf(row.values).map((value) => numberOf(value) ?? null);
  return [
    {
      name,
      max,
      values: Array.from(
        { length: Math.max(versions, written.length) },
        (_, i) => written[i] ?? null,
      ),
      total: row.total === true,
      judged: row.judged === true,
      unverified: row.unverified === true,
    },
  ];
}

function checkOf(row: Row | undefined): FloeEvolutionCheck | undefined {
  if (row === undefined) return undefined;
  const kind = row.kind === "retest" ? "retest" : "sibling";
  return {
    kind,
    max: numberOf(row.max) ?? 100,
    ...known({ name: textOf(row.name), from: numberOf(row.from), to: numberOf(row.to) }),
  };
}

function lessonOf(row: Row | undefined): FloeEvolutionLesson | undefined {
  if (row === undefined || (row.kind !== "skill" && row.kind !== "agents_md")) return undefined;
  return { kind: row.kind, ...known({ name: textOf(row.name), summary: textOf(row.summary) }) };
}

/** An attempt that was scored and is not the version in use was not adopted. */
function inferRejected(
  phase: FloeEvolutionPhase,
  outcome: FloeEvolutionOutcome | undefined,
  versions: number,
): number[] {
  if (phase !== "done") return [];
  const last = outcome === "rolled_back" ? versions : outcome === "improved" ? versions - 1 : 0;
  return Array.from({ length: Math.max(0, last - 1) }, (_, i) => i + 1);
}

/** The first and the deciding total: the adopted version's, or the last attempt's. */
export function evolutionTotal(
  props: FloeEvolutionProps,
): { from: number; to: number; max: number } | null {
  const total = props.scores.find((score) => score.total);
  const from = total?.values[0];
  const last = total?.values.findLast((value) => value !== null);
  if (total === undefined || typeof from !== "number" || typeof last !== "number") return null;
  return { from, to: last, max: total.max };
}

/** The check fell although the task itself did not: the other reason a version is not adopted. */
export const worseOnCheck = (props: FloeEvolutionProps): boolean => {
  const total = evolutionTotal(props);
  const { from, to } = props.check ?? {};
  return (
    total !== null && total.to > total.from && from !== undefined && to !== undefined && to < from
  );
};

const RUNNING: Record<FloeLang, Record<Exclude<FloeEvolutionPhase, "done">, string>> = {
  en: {
    baseline: "Self-evolution is running: doing the task as the Agent does it today.",
    review: "Self-evolution is running: scoring the first answer.",
    optimize: "Self-evolution is running: turning the lost points into a lesson.",
    verify: "Self-evolution is running: testing the new version blind.",
  },
  zh: {
    baseline: "自进化进行中：先按现在的水平完成任务。",
    review: "自进化进行中：正在给初版评分。",
    optimize: "自进化进行中：把丢分的原因总结成经验。",
    verify: "自进化进行中：正在盲测新版本。",
  },
};

/** What happened, in one sentence. */
export function evolutionSentence(props: FloeEvolutionProps, lang: FloeLang): string {
  if (props.phase !== "done") return RUNNING[lang][props.phase];
  const zh = lang === "zh";
  const total = evolutionTotal(props);
  const points = (value: number): string => formatFigure(value, {}, lang);
  const change =
    total === null ? "" : `${points(total.from)} → ${points(total.to)} / ${points(total.max)}`;
  const { from, to } = props.agent ?? {};
  switch (props.outcome) {
    case "improved": {
      const rise =
        total === null
          ? ""
          : zh
            ? `，总分 ${change}（${formatChange(total.from, total.to, {}, lang).text}）`
            : `: the total went ${change} (${formatChange(total.from, total.to, {}, lang).text})`;
      const version =
        from === undefined
          ? ""
          : zh
            ? `Agent 从 v${from} 升级到 v${to}。`
            : ` The Agent is now v${to} (was v${from}).`;
      return zh ? `已改进${rise}。${version}` : `Improved${rise}.${version}`;
    }
    case "rolled_back": {
      // With two judges a run can be refused although the mean rose and the check held.
      const higher = total !== null && total.to > total.from;
      const why = worseOnCheck(props)
        ? zh
          ? `本题更高（${change}），但检验题变差`
          : `it scored higher here (${change}) but worse on the check`
        : higher
          ? zh
            ? `分数更高（${change}），但提升未得到确认`
            : `it scored higher (${change}), but the gain was not confirmed`
          : zh
            ? `新版本没有得到更高的分数${change === "" ? "" : `（${change}）`}`
            : `the new version did not score higher${change === "" ? "" : ` (${change})`}`;
      const version =
        from === undefined ? "" : zh ? `Agent 仍是 v${from}。` : ` The Agent is still v${from}.`;
      return zh ? `未采用：${why}。${version}` : `Not adopted: ${why}.${version}`;
    }
    case "kept": {
      const version =
        from === undefined ? "" : zh ? `Agent 仍是 v${from}。` : ` The Agent is still v${from}.`;
      const full = total !== null && total.from === total.max;
      if (full)
        return zh
          ? `初版已是满分，没有改动。${version}`
          : `The first answer already had full marks, so nothing was changed.${version}`;
      return zh ? `没有改动。${version}` : `Nothing was changed.${version}`;
    }
    default:
      return zh ? "自进化已结束。" : "The self-evolution run is over.";
  }
}
