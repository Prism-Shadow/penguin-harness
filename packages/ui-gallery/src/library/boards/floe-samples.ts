/**
 * The replies the Floe and Evolution boards draw, written as a model writes them. The words come
 * from the dictionaries; every figure is made up for the board (the boards say so).
 */
import type { GalleryStrings } from "../../strings";

type FloeStringsTable = GalleryStrings["library"]["floe"];

const js = (value: unknown): string => JSON.stringify(value);

/** The button pair a report ends with, as the evolution script prints them. */
const reportButtons = (t: FloeStringsTable, undo: boolean): string =>
  [
    `<Button label=${js(t.missed)} send=${js(t.missedSend)} />`,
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
  return [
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
