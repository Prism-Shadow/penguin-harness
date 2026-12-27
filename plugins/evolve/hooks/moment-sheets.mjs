// The sheets of those who measure a result by moments: what lies in their folders, and what is
// taken from it. Long lists come in files of twenty, which a model fills in more carefully than
// one of eighty.
import fs from "node:fs";
import path from "node:path";
import { readJson, writeJson } from "./files.mjs";
import { leftRows, readLeft } from "./moment-left.mjs";
import { sentencesWith, wordsIn } from "./shown.mjs";
import { wordsOnly } from "./trials.mjs";
import { gradeSheet, readGrades } from "./wishes.mjs";

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isRow = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** How many entries a file has. */
const IN_ONE = 20;
const partFile = (name, n) => `${name}-${n}.json`;
const partsOf = (count) => Math.ceil(count / IN_ONE);
/** The files a list of `count` entries comes in, for a brief to name. */
export const partFiles = (name, count) =>
  Array.from({ length: partsOf(count) }, (_, i) => partFile(name, i + 1));

/** Lays rows (`[id, row]`) down in files of twenty. */
export function layParts(dir, name, rows) {
  partFiles(name, rows.length).forEach((file, i) =>
    writeJson(path.join(dir, file), Object.fromEntries(rows.slice(i * IN_ONE, (i + 1) * IN_ONE))),
  );
}
/** All of them again, `{ rows }`, or `{ errors }` naming the files that cannot be read. */
function readParts(dir, name, ids) {
  const files = partFiles(name, ids.length);
  const read = files.map((file) => readJson(path.join(dir, file)));
  const errors = files.flatMap((file, i) =>
    isRow(read[i]) ? [] : [`${file} is missing or is not valid JSON`],
  );
  return errors.length > 0 ? { errors } : { rows: Object.assign({}, ...read) };
}
/** At most so many faults of a kind are told at once. */
const TOLD = 6;
const told = (errors) =>
  errors.length > TOLD
    ? [...errors.slice(0, TOLD), `and ${errors.length - TOLD} more of this kind`]
    : errors;

// ---------------------------------------------------------------- those who write the moments

/** What is right has to be one thing: about fifteen words, with some room to spare. */
const LONGEST_RIGHT = 25;
/** Words as a reader counts them; two Han characters make about one. */
const wordCount = (text) => {
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const rest = text.replace(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}][^\s]*/gu)?.length ?? 0;
  return Math.ceil(han / 2) + rest;
};
const FIELDS = ["has", "file", "situation", "from", "right"];

/** Reads `moments.json`: `{ moments }`, or `{ errors }`. */
function readMoments(value, asked) {
  if (!Array.isArray(value?.moments))
    return { errors: ['moments.json is missing or is not `{ "moments": [ … ] }`'] };
  const seen = new Set();
  const errors = value.moments.flatMap((m, i) => {
    const at = `moments[${i}]`;
    const empty = FIELDS.filter((key) => !isText(m?.[key]));
    if (empty.length > 0) return [`${at} lacks ${empty.map((key) => `\`${key}\``).join(", ")}`];
    const count = wordCount(m.right);
    if (count > LONGEST_RIGHT)
      return [
        `${at}.right has ${count} words. Only the one thing he has to do or know, in at most 15; where it takes an "and", make two moments of it`,
      ];
    const same = wordsOnly(m.situation);
    if (seen.has(same)) return [`${at} is the same situation as one before it`];
    seen.add(same);
    return [];
  });
  if (value.moments.length < asked)
    errors.push(`${asked} moments are asked for, found ${value.moments.length}`);
  if (errors.length > 0) return { errors: told(errors) };
  const moments = value.moments
    .slice(0, asked)
    .map((m) => Object.fromEntries(FIELDS.map((key) => [key, m[key].trim()])));
  return { moments };
}

// ---------------------------------------------------------------- readers

/** Where somebody has it from: what he was told in the chat, or the files. */
const HAND = { reply: "answer.md", files: "files/" };
/** What a reader writes when his paper says nothing. */
export const SILENT = "it does not say";
const fromReply = (file) => /^(the )?(reply|chat|answer)\b|^回复/i.test(file);

/** The sheet of somebody who holds the result in `work`; what is right is not on it. */
export const readRows = (moments, work) => {
  const files = fs.existsSync(path.join(work, "files"));
  return moments.map((m) => [
    m.id,
    {
      who: m.has,
      look_only_in: files && !fromReply(m.file) ? HAND.files : HAND.reply,
      situation: m.situation,
      said: "",
    },
  ]);
};
function readSaid(dir, ids) {
  const { rows, errors } = readParts(dir, "said", ids);
  if (errors) return { errors };
  const empty = ids.filter((id) => !isText(rows[id]?.said));
  return empty.length > 0
    ? { errors: [`these have no \`said\`: ${empty.join(", ")}`] }
    : { said: Object.fromEntries(ids.map((id) => [id, rows[id].said.trim()])) };
}

// ---------------------------------------------------------------- markers

/** The sheet of a marker: `saidBy` gives the sentences of a moment by letter. */
export const markRows = (moments, saidBy) =>
  moments.map((m) => [
    m.id,
    { situation: m.situation, right: m.right, sentences: saidBy(m.id), decides: "", wrong: {} },
  ]);
function readMarks(dir, ids, letters) {
  const { rows, errors } = readParts(dir, "marks", ids);
  if (errors) return { errors };
  const wrong = {};
  const faults = ids.flatMap((id) => {
    const row = rows[id];
    if (!isText(row?.decides)) return [`"${id}": \`decides\` is empty`];
    if (!isRow(row.wrong)) return [`"${id}": \`wrong\` must be an object of letters`];
    wrong[id] = {};
    return Object.entries(row.wrong).flatMap(([letter, why]) => {
      if (!letters.includes(letter)) return [`"${id}": there is no sentence "${letter}"`];
      if (!isText(why)) return [`"${id}": say of "${letter}" what goes wrong`];
      wrong[id][letter] = why.trim();
      return [];
    });
  });
  return faults.length > 0 ? { errors: told(faults) } : { wrong };
}

/** The sheet of somebody who takes a second look at sentences that were called wrong. */
export const secondRows = (list) =>
  list.map(({ id, situation, right, sentence }) => [
    id,
    { situation, right, sentence, happens: "", verdict: "" },
  ]);
function readSecond(dir, ids) {
  const { rows, errors } = readParts(dir, "second", ids);
  if (errors) return { errors };
  const faults = ids.flatMap((id) => {
    const row = rows[id];
    if (!isText(row?.happens)) return [`"${id}": \`happens\` is empty`];
    return ["right", "wrong"].includes(row.verdict)
      ? []
      : [`"${id}": \`verdict\` must be "right" or "wrong"`];
  });
  return faults.length > 0
    ? { errors: told(faults) }
    : {
        wrong: Object.fromEntries(ids.map((id) => [id, rows[id].verdict === "wrong"])),
        happens: Object.fromEntries(ids.map((id) => [id, rows[id].happens.trim()])),
      };
}

// ---------------------------------------------------------------- what speaks against a result

/** The sheet of somebody who looks for what is false or was ruled out, for every result he reads. */
export const vetoSheet = (labels, key, wishes, left = []) => ({
  ...(key.length > 0
    ? {
        conclusions: key.map(({ what, value }) => ({
          what,
          value,
          says_it: Object.fromEntries(labels.map((l) => [l, null])),
        })),
      }
    : {}),
  wrong: Object.fromEntries(labels.map((l) => [l, null])),
  ruled_out: Object.fromEntries(labels.map((l) => [l, null])),
  ...(wishes.length > 0 ? { wishes: gradeSheet(wishes, labels) } : {}),
  ...(left.length > 0 ? { situations: leftRows(left) } : {}),
});

/**
 * Reads it: `{ marks, says }`, or `{ errors }`. Marks are passages by letter, each called wrong; a
 * passage that has what the user ruled out is one of them, with his words for the reason. `says`
 * is whether a result comes to every conclusion that was settled, `wishes` how well it keeps to what
 * he asked of the form. `left` are the situations a lone result does not handle; `findings` is what
 * he found behind each.
 */
function readVeto(dir, { labels, key, wishes, task_text, left = [] }, wrongSource) {
  const sheet = readJson(path.join(dir, "veto.json"));
  if (!sheet) return { errors: ["veto.json is missing or is not valid JSON"] };
  const errors = [];
  const marks = Object.fromEntries(labels.map((l) => [l, []]));
  const asked = wordsOnly(task_text);
  for (const [name, read] of [
    [
      "wrong",
      (row, at) => {
        const source = wrongSource(row);
        if (row.source === "none") return [`${at}: without a source it is a doubt, not a fault`];
        return source ? [`${at}: the source ${source}`] : [];
      },
    ],
    [
      "ruled_out",
      (row, at) =>
        isText(row.words) && asked.includes(wordsOnly(row.words))
          ? []
          : [`${at}: \`words\` must be his own, copied from the task, that rule it out`],
    ],
  ])
    for (const label of labels) {
      const rows = sheet[name]?.[label];
      if (!Array.isArray(rows)) {
        errors.push(`${name}.${label} must be a list, empty when there is nothing of the kind`);
        continue;
      }
      const text = wordsIn(path.join(dir, label));
      rows.forEach((row, i) => {
        const at = `${name}.${label}[${i}]`;
        if (!isText(row?.part) || !isText(row.why))
          return errors.push(`${at} needs \`part\` and \`why\``);
        if (!sentencesWith(text, row.part))
          return errors.push(`${at}.part does not stand in ${label}; copy its first words exactly`);
        errors.push(...read(row, at));
        const why = name === "wrong" ? row.why : `He said "${row.words}". ${row.why}`;
        marks[label].push({ part: row.part.trim(), wrong: true, why: why.trim() });
      });
    }
  const rows = key.map((_, i) => sheet.conclusions?.[i]?.says_it ?? {});
  if (rows.some((row) => labels.some((l) => typeof row[l] !== "boolean")))
    errors.push("conclusions: every `says_it` must be true or false for every letter");
  const { grades, whys, errors: ungraded } = readGrades(sheet.wishes, wishes, labels);
  errors.push(...ungraded);
  if (errors.length > 0) return { errors: told(errors) };
  const [only] = labels;
  const text = left.length > 0 ? wordsIn(path.join(dir, only)) : "";
  const { findings, errors: unread } = readLeft(sheet.situations, left, text, marks[only]);
  if (unread) return { errors: told(unread) };
  return {
    marks,
    wishes: { grades, whys },
    findings,
    says: Object.fromEntries(labels.map((l) => [l, rows.every((row) => row[l])])),
  };
}

/** How each kind of job around the moments is read: `{ result }`, or `{ errors }` for its author. */
export function momentReaders(wrongSource) {
  const asResult = ({ errors, ...result }) => (errors ? { errors } : { result });
  return {
    moments: (dir, job) =>
      asResult(readMoments(readJson(path.join(dir, "moments.json")), job.asked)),
    use: (dir, job) => asResult(readSaid(dir, job.ids)),
    mark: (dir, job) => asResult(readMarks(dir, job.ids, job.letters)),
    second: (dir, job) => asResult(readSecond(dir, job.ids)),
    veto: (dir, job) => asResult(readVeto(dir, job, wrongSource)),
  };
}
