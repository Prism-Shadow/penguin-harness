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
  FloeEvolutionTrials,
  FloeEvolutionVersion,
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
  const written = read.value("rejected");
  const rejected =
    written === undefined
      ? inferRejected(phase, outcome, versions.length).map((index) => ({ index }))
      : listOf(written).flatMap((item) => rejectedOf(item, versions));
  const reasons = Object.fromEntries(
    rejected.flatMap(({ index, reason }: Rejected) =>
      reason === undefined ? [] : [[index, reason]],
    ),
  );
  const trials = trialsOf(rowOf(read.value("trials")), versions.length);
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
    rejected: rejected.map(({ index }) => index),
    ...known({
      outcome: phase === "done" ? outcome : undefined,
      agent: from !== undefined && to !== undefined ? { from, to } : undefined,
      reasons: Object.keys(reasons).length > 0 ? reasons : undefined,
      trials,
      check,
      lesson,
      untested: untested !== undefined && untested > 0 ? untested : undefined,
    }),
  };
}

interface Rejected {
  index: number;
  reason?: string;
}

/** `"V2"`, or `{version: "V2", reason: "..."}` when the report says why. */
function rejectedOf(item: FloeValue, versions: readonly string[]): Rejected[] {
  const row = rowOf(item);
  const name = row === undefined ? item : row.version;
  const index = typeof name === "number" ? name : versions.indexOf(String(name));
  if (versions[index] === undefined) return [];
  return [{ index, ...known({ reason: textOf(row?.reason) }) }];
}

/** Counts of whole trials: one that cannot be a count of this set is unknown. */
function trialsOf(row: Row | undefined, versions: number): FloeEvolutionTrials | undefined {
  const total = numberOf(row?.total);
  if (total === undefined || !Number.isInteger(total) || total <= 0) return undefined;
  const written = listOf(row?.passed);
  const passed = Array.from({ length: versions }, (_, i) => {
    const count = numberOf(written[i]);
    return count !== undefined && Number.isInteger(count) && count >= 0 && count <= total
      ? count
      : null;
  });
  return passed.some((count) => count !== null) ? { passed, total } : undefined;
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
      measured: row.measured === true,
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
  phase: FloeEvolutionPhase | undefined,
  outcome: FloeEvolutionOutcome | undefined,
  versions: number,
): number[] {
  if (phase !== "done") return [];
  const last = outcome === "rolled_back" ? versions : outcome === "improved" ? versions - 1 : 0;
  return Array.from({ length: Math.max(0, last - 1) }, (_, i) => i + 1);
}

const ATTEMPT: Record<FloeLang, (n: number) => string> = {
  en: (n) => `Attempt ${n}`,
  zh: (n) => `第 ${n} 次尝试`,
};

/**
 * What to call each entry of `versions`. The first was scored on the version the Agent was at, and
 * an adopted one is the version the Agent moved to; both carry the Agent's own number, the only
 * number there is. Anything else never became a version, so it is an attempt. A report that does
 * not give the Agent's version keeps the names it wrote.
 */
export function evolutionVersions(
  props: Pick<
    FloeEvolutionProps,
    "agent" | "outcome" | "phase" | "reasons" | "rejected" | "versions"
  >,
  lang: FloeLang,
): FloeEvolutionVersion[] {
  const { agent, outcome, phase, versions } = props;
  // A run that was rolled back adopted nothing, whatever it lists.
  const rejected = versions.map(
    (_, i) => i > 0 && (outcome === "rolled_back" || props.rejected.includes(i)),
  );
  const adopted = phase === "done" && outcome === "improved" ? rejected.lastIndexOf(false) : 0;
  return versions.map((written, i) => ({
    name:
      i > 0 && i !== adopted
        ? ATTEMPT[lang](i)
        : agent === undefined
          ? written
          : `v${i === 0 ? agent.from : agent.to}`,
    adopted: i === adopted && i > 0,
    rejected: rejected[i]!,
    ...known({ reason: rejected[i] ? props.reasons?.[i] : undefined }),
  }));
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

/** How a check came out, said by its two figures alone: "passed" would read as a mark of its own. */
export type FloeCheckResult = "higher" | "same" | "lower";

/**
 * What a report may say of its check; undefined without both figures. A run that adopted nothing
 * although the check held says none: one judge may have found the new version worse on it, and
 * the report holds only the mean of both.
 */
export function evolutionCheckResult(props: FloeEvolutionProps): FloeCheckResult | undefined {
  const { from, to, kind } = props.check ?? {};
  if (from === undefined || to === undefined) return undefined;
  const result = to > from ? "higher" : to < from ? "lower" : "same";
  const held = result === "higher" || (result === "same" && kind === "sibling");
  return held && props.outcome === "rolled_back" ? undefined : result;
}

/**
 * Whether judges gave points without knowing which version wrote what: once a new version was
 * held against the old one, on every criterion that no trial measured. A run that lost no points
 * has reviewers of one answer and nothing to compare.
 */
export function judgedBlind({ phase, outcome, scores }: FloeEvolutionProps): boolean {
  if (phase !== "done" || (outcome !== "improved" && outcome !== "rolled_back")) return false;
  const criteria = scores.filter(({ total }) => !total);
  return criteria.length === 0
    ? scores.length > 0
    : criteria.some(({ measured, unverified }) => !measured && !unverified);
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
    verify: "Self-evolution is running: redoing the task and comparing both versions.",
  },
  zh: {
    baseline: "自进化进行中：先按现在的水平完成任务。",
    review: "自进化进行中：正在给初版评分。",
    optimize: "自进化进行中：把丢分的原因总结成经验。",
    verify: "自进化进行中：正在带着经验重做，并比较两个版本。",
  },
};

/** What happened, in one sentence. */
export function evolutionSentence(props: FloeEvolutionProps, lang: FloeLang): string {
  if (props.phase !== "done") return RUNNING[lang][props.phase];
  const zh = lang === "zh";
  const total = evolutionTotal(props);
  const points = (value: number): string => formatFigure(value, {}, lang);
  const scores =
    total === null ? "" : `${points(total.from)} → ${points(total.to)} / ${points(total.max)}`;
  const inside = scores === "" ? "" : zh ? `（${scores}）` : ` (${scores})`;
  const { from, to } = props.agent ?? {};
  const stays =
    from === undefined ? "" : zh ? `Agent 保持 v${from}。` : ` The Agent stays on v${from}.`;
  switch (props.outcome) {
    case "improved": {
      const rise =
        total === null
          ? ""
          : zh
            ? `：总分 ${scores}（${formatChange(total.from, total.to, {}, lang).text}）`
            : `: the total went ${scores} (${formatChange(total.from, total.to, {}, lang).text})`;
      const version =
        from === undefined
          ? ""
          : zh
            ? `Agent 从 v${from} 升级到 v${to}。`
            : ` The Agent moved up from v${from} to v${to}.`;
      return zh
        ? `这次考得更好${rise}。${version}`
        : `It scored higher this time${rise}.${version}`;
    }
    case "rolled_back": {
      if (worseOnCheck(props)) {
        const again = props.check?.kind === "retest";
        return zh
          ? `本题得分更高${inside}，但${again ? "再测一次变低了" : "同类题变差了"}。${stays}`
          : `It scored higher here${inside} but lower ${again ? "when tested again" : "on a similar task"}.${stays}`;
      }
      // With two judges a run can be refused although the mean rose and the check held.
      if (total !== null && total.to > total.from) {
        return zh
          ? `提高没有得到确认${inside}。${stays}`
          : `The gain was not confirmed${inside}.${stays}`;
      }
      return zh
        ? `这次没有考得更好${inside}。${stays}`
        : `It did not score higher this time${inside}.${stays}`;
    }
    case "kept":
      // Full marks say what this review found, not that the answer is beyond question.
      if (total !== null && total.from === total.max) {
        return zh
          ? `这次评审没有丢分，未作改动。${stays}`
          : `No points were lost in this review, so nothing was changed.${stays}`;
      }
      return zh ? `未作改动。${stays}` : `Nothing was changed.${stays}`;
    default:
      return zh ? "自进化已结束。" : "The self-evolution run is over.";
  }
}
