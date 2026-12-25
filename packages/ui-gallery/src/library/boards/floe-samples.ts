/**
 * The replies the Floe and Evolution boards draw, written as a model writes them. The words come
 * from the dictionaries; every figure is made up for the board (the boards say so).
 */
import type { GalleryStrings } from "../../strings";

type FloeStringsTable = GalleryStrings["library"]["floe"];

const js = (value: unknown): string => JSON.stringify(value);

/** The button pair a report ends with, as the evolution script prints them. */
const reportButtons = (
  t: FloeStringsTable,
  undo: boolean,
  [label, send] = [t.missed, t.missedSend],
): string =>
  [
    // As the script writes it: a label for each language, and the reader's is taken.
    `<Button label={${js({ en: label, zh: label })}} send=${js(send)} />`,
    ...(undo ? [`<Button label=${js(t.undo)} send=${js(t.undoSend)} anytime />`] : []),
  ].join("\n\n");

export interface EvolutionSample {
  id: string;
  caption: string;
  reply: string;
  /** The conversation shows that the upgrade was taken back after the report. */
  undone?: boolean;
}

export function evolutionSamples(t: FloeStringsTable): EvolutionSample[] {
  const [total, first, second, third] = t.criteria;
  const scores = (
    rows: readonly (readonly (number | null)[])[],
    /** Nobody could look the last one up. */
    open = false,
  ): string =>
    js([
      { name: total, values: rows[0], max: 100, total: true },
      { name: first, values: rows[1], max: 40, judged: true },
      { name: second, values: rows[2], max: 40, judged: true },
      {
        name: third,
        values: rows[3],
        max: 20,
        judged: true,
        ...(open ? { unverified: true } : {}),
      },
    ]);
  const causes = `causes={${js(t.causes)}}`;
  const check = (from: number, to: number) =>
    `check={{ name: ${js(t.sibling)}, from: ${from}, to: ${to}, max: 100, kind: "sibling" }}`;
  const lesson = `lesson={{ kind: "skill", name: "noncompete-settlement", summary: ${js(t.lesson)} }}`;
  /** A run in rounds: its totals, which one is in use, and why others are not. */
  const rounds = (
    run: { phase?: string; outcome?: string; from: number; to: number; best: number },
    rows: readonly (readonly (number | null)[])[],
    refused: readonly number[],
    more: string,
  ): string => {
    const totals = rows[0]!.map(Number);
    const rejected = totals.flatMap((score, i) => {
      if (i === 0 || i === run.best) return [];
      const before = Math.max(...totals.slice(0, i));
      if (score > before && !refused.includes(i)) return [];
      const reason = refused.includes(i) ? t.roundRefused : t.roundLost(score, before);
      return [{ version: t.round(i), reason }];
    });
    return `<Evolution phase="${run.phase ?? "done"}"${run.outcome ? ` outcome="${run.outcome}"` : ""} agent={{ from: ${run.from}, to: ${run.to} }}
  versions={${js(totals.map((_, i) => t.round(i)))}} best=${js(t.round(run.best))} rejected={${js(rejected)}}
  scores={${scores(rows)}}
  ${causes} ${more} />`;
  };
  const better = `better={${js(t.better)}}`;
  /** The second report of a run that handed over its result first. */
  const versionOnly = (outcome: string, to: number): string =>
    `<Evolution phase="done" outcome="${outcome}" agent={{ from: 1, to: ${to} }}
  versions={${js([0, 1, 2, 3].map((i) => t.round(i)))}} best=${js(t.round(3))}`;
  return [
    {
      id: "rounds",
      caption: t.rounds,
      reply: `${rounds(
        { outcome: "improved", from: 1, to: 2, best: 6 },
        [
          [12, 94, 65, 71, 85, 88, 96],
          [0, 40, 25, 25, 40, 40, 40],
          [4, 34, 32, 30, 29, 34, 38],
          [8, 20, 8, 16, 16, 14, 18],
        ],
        [1],
        `${better} ${check(65, 88)} ${lesson}`,
      )}

${reportButtons(t, true)}`,
    },
    {
      id: "handover",
      caption: t.handover,
      reply: `${rounds(
        { phase: "verify", from: 1, to: 1, best: 3 },
        [
          [48, 61, 55, 89],
          [15, 25, 20, 40],
          [25, 28, 25, 32],
          [8, 8, 10, 17],
        ],
        [],
        better,
      )}`,
    },
    {
      id: "handover-upgraded",
      caption: t.handoverUpgraded,
      reply: `${versionOnly("improved", 2)} ${check(65, 88)} ${lesson} />

${reportButtons(t, true)}`,
    },
    {
      id: "handover-stays",
      caption: t.handoverStays,
      reply: `${versionOnly("rolled_back", 1)} ${check(80, 64)} />

${reportButtons(t, false)}`,
    },
    {
      id: "handover-cut",
      caption: t.handoverCut,
      reply: `${versionOnly("rolled_back", 1)} />

${reportButtons(t, false)}`,
    },
    {
      id: "rounds-better-only",
      caption: t.roundsBetterOnly,
      reply: `${rounds(
        { outcome: "rolled_back", from: 4, to: 4, best: 3 },
        [
          [48, 61, 55, 89, 72],
          [15, 25, 20, 40, 30],
          [25, 28, 25, 32, 28],
          [8, 8, 10, 17, 14],
        ],
        [],
        `${better} ${check(80, 64)}`,
      )}

${reportButtons(t, false)}`,
    },
    {
      id: "rounds-harder",
      caption: t.roundsHarder,
      reply: `${rounds(
        { outcome: "improved", from: 2, to: 3, best: 2 },
        [
          [55, 51, 90],
          [15, 10, 40],
          [25, 26, 32],
          [15, 15, 18],
        ],
        [],
        `task=${js(t.harderTask)} ${better} ${check(70, 85)} ${lesson}`,
      )}

${reportButtons(t, true)}`,
    },
    {
      id: "rounds-none",
      caption: t.roundsNone,
      reply: `${rounds(
        { outcome: "rolled_back", from: 4, to: 4, best: 0 },
        [
          [78, 74, 82, 70, 76],
          [30, 30, 32, 26, 30],
          [32, 30, 34, 30, 32],
          [16, 14, 16, 14, 14],
        ],
        [2],
        "",
      )}

${reportButtons(t, false)}`,
    },
    {
      id: "improved",
      caption: t.improved,
      reply: `<Evolution phase="done" outcome="improved" agent={{ from: 4, to: 5 }} versions={["V1", "V2"]}
  scores={${scores([
    [60, 100],
    [0, 40],
    [40, 40],
    [20, 20],
  ])}}
  ${check(70, 85)} ${causes} ${lesson} />

${reportButtons(t, true)}`,
    },
    {
      id: "undone",
      caption: t.undone,
      undone: true,
      reply: `<Evolution phase="done" outcome="improved" agent={{ from: 4, to: 5 }} versions={["V1", "V2"]}
  scores={${scores([
    [60, 100],
    [0, 40],
    [40, 40],
    [20, 20],
  ])}}
  ${check(70, 85)} ${causes} ${lesson} />

${reportButtons(t, true)}`,
    },
    {
      id: "rolled-back",
      caption: t.rolledBack,
      reply: `<Evolution phase="done" outcome="rolled_back" agent={{ from: 4, to: 4 }} versions={["V1", "V2", "V3"]}
  rejected={${js(t.rolledBackReasons.map((reason, i) => ({ version: `V${i + 2}`, reason })))}}
  scores={${scores(
    [
      [62, 58, 60],
      [32, 28, 30],
      [30, 30, 30],
      [0, 0, 0],
    ],
    true,
  )}}
  ${causes} />

${reportButtons(t, false)}`,
    },
    ...(
      [
        ["attempts-apart", t.attemptsApart, [79.4, 65.8, 55.7]],
        ["attempts-tied", t.attemptsTied, [91, 74.3, 74.3]],
        ["attempts-level", t.attemptsLevel, [90, 90, 90]],
      ] as const
    ).map(([id, caption, values]) => ({
      id,
      caption,
      reply: `<Evolution phase="done" outcome="rolled_back" agent={{ from: 1, to: 1 }} versions={["V1", "V2", "V3"]}
  scores={${js([{ name: total, values, max: 100, total: true }])}} />`,
    })),
    {
      id: "rolled-back-check",
      caption: t.rolledBackCheck,
      reply: `<Evolution phase="done" outcome="rolled_back" agent={{ from: 4, to: 4 }} versions={["V1", "V2"]}
  scores={${scores([
    [60, 88],
    [12, 36],
    [32, 36],
    [16, 16],
  ])}}
  ${check(80, 64)} ${causes} />

${reportButtons(t, false)}`,
    },
    {
      id: "second-attempt",
      caption: t.secondAttempt,
      reply: `<Evolution phase="done" outcome="improved" agent={{ from: 7, to: 8 }} versions={["V1", "V2", "V3"]} rejected={["V2"]}
  scores={${scores([
    [58, 54, 91],
    [16, 12, 38],
    [30, 30, 36],
    [12, 12, 17],
  ])}}
  ${check(66, 78)} ${causes} ${lesson} />

${reportButtons(t, true)}`,
    },
    {
      id: "turned-down",
      caption: t.turnedDown,
      reply: `<Evolution phase="done" outcome="improved" agent={{ from: 1, to: 2 }} versions={["V1", "V2", "V3"]}
  rejected={[{ version: "V2", reason: ${js(t.turnedDownReason)} }]}
  scores={${scores([
    [72, 94, 94],
    [24, 40, 40],
    [30, 36, 36],
    [18, 18, 18],
  ])}}
  ${check(80, 86)} ${causes} ${lesson} />

${reportButtons(t, true)}`,
    },
    {
      id: "measured",
      caption: t.measured,
      reply: `<Evolution phase="done" outcome="improved" agent={{ from: 1, to: 2 }} versions={["V1", "V2", "V3"]}
  rejected={[{ version: "V2", reason: ${js(t.measuredReason)} }]}
  trials={{ passed: [9, 12, 14], total: 16 }}
  scores={${js([
    { name: total, values: [55.5, 73, 83.5], max: 100, total: true },
    { name: t.measuredCriteria[0], values: [22.5, 35, 37.5], max: 40, measured: true },
    { name: t.measuredCriteria[1], values: [20, 25, 30], max: 40, measured: true },
    { name: t.measuredCriteria[2], values: [13, 13, 16], max: 20, judged: true },
  ])}}
  ${lesson} />

${reportButtons(t, true)}`,
    },
    {
      id: "kept",
      caption: t.kept,
      reply: `<Evolution phase="done" outcome="kept" agent={{ from: 4, to: 4 }} versions={["V1"]}
  scores={${scores([[100], [40], [40], [20]])}} />

${reportButtons(t, false)}`,
    },
    {
      id: "situations-gain",
      caption: t.situationsGain,
      reply: `<Evolution phase="verify" agent={{ from: 4, to: 4 }} versions={["${t.round(0)}", "${t.round(1)}"]} best="${t.round(1)}"
  situations={{ passed: [58, 73], total: 80 }} better={${js(t.better)}} causes={${js(t.situationsCauses)}} />`,
    },
    {
      id: "situations-tie",
      caption: t.situationsTie,
      reply: `<Evolution phase="done" outcome="rolled_back" agent={{ from: 4, to: 4 }} versions={["${t.round(0)}", "${t.round(1)}"]} best="${t.round(0)}"
  situations={{ passed: [58, 60], total: 80 }} rejected={[{ version: "${t.round(1)}", reason: ${js(t.situationsReason)} }]}
  causes={${js(t.situationsCauses)}} />

${reportButtons(t, false, [t.situationMissing, t.situationSend])}`,
    },
    {
      id: "situations-later",
      caption: t.situationsLater,
      reply: `<Evolution phase="done" outcome="improved" agent={{ from: 4, to: 5 }} versions={["${t.round(0)}", "${t.round(1)}", "${t.round(2)}"]} best="${t.round(2)}"
  situations={{ passed: [58, 60, 73], total: 80 }} rejected={[{ version: "${t.round(1)}", reason: ${js(t.situationsReason)} }]}
  better={${js(t.better)}} causes={${js(t.situationsCauses)}} ${check(70, 85)} ${lesson} />

${reportButtons(t, true, [t.situationMissing, t.situationSend])}`,
    },
    {
      id: "situations-corrected",
      caption: t.situationsCorrected,
      reply: `<Evolution phase="done" outcome="kept" agent={{ from: 4, to: 4 }} versions={["${t.round(0)}"]} best="${t.round(0)}"
  situations={{ passed: [57], total: 60 }} better={${js(t.situationsMended)}} causes={${js(t.situationsLeft)}} />

${reportButtons(t, false, [t.situationMissing, t.situationSend])}`,
    },
    {
      id: "situations-kept",
      caption: t.situationsKept,
      reply: `<Evolution phase="done" outcome="kept" agent={{ from: 4, to: 4 }} versions={["${t.round(0)}"]} best="${t.round(0)}"
  situations={{ passed: [58], total: 60 }} causes={${js(t.situationsLeft)}} />

${reportButtons(t, false, [t.situationMissing, t.situationSend])}`,
    },
    {
      id: "running-review",
      caption: t.runningReview,
      reply: `<Evolution phase="review" agent={{ from: 4, to: 4 }} />`,
    },
    {
      id: "running-verify",
      caption: t.runningVerify,
      reply: `<Evolution phase="verify" agent={{ from: 4, to: 4 }} versions={["V1"]}
  scores={${scores([[60], [0], [40], [20]])}} ${causes} />`,
    },
  ];
}
