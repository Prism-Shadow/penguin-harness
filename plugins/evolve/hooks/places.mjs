// The places of an answer its judges hold for false: which marks mean the same place, and what a
// correction changed. A judge names a place by its first words, so all of it goes by sentences.
import { sentencesOf, sentencesWith } from "./shown.mjs";
import { wordsOnly } from "./trials.mjs";

const isText = (v) => typeof v === "string" && v.trim() !== "";
const within = (a, b) => a.length > 0 && b.length > 0 && (a.includes(b) || b.includes(a));

/**
 * The places of `text` that `marks` call wrong, each `{ marks, sentences, both }`: the sentences are
 * empty where a judge used words of his own, and `both` says that more than one judge marked it.
 */
export function falsePlaces(text, marks) {
  const places = [];
  for (const mark of marks.filter((m) => m.wrong)) {
    const sentences = sentencesWith(text, mark.part) ?? [];
    const same = places.find((p) =>
      p.sentences.length > 0 && sentences.length > 0
        ? p.sentences.some((s) => sentences.some((t) => wordsOnly(s) === wordsOnly(t)))
        : p.marks.some((m) => within(wordsOnly(m.part), wordsOnly(mark.part))),
    );
    if (!same) {
      places.push({ marks: [mark], sentences, both: false });
      continue;
    }
    same.both ||= same.marks.some((m) => m.by !== mark.by);
    same.marks.push(mark);
    for (const s of sentences) if (!same.sentences.includes(s)) same.sentences.push(s);
  }
  return places;
}

/** The sentences that went and those that came, however their blanks and signs are set. */
export function changesIn(before, after) {
  const all = (text) => text.split("\n").flatMap(sentencesOf);
  const without = (from, others) => {
    const left = others.map(wordsOnly);
    return from.flatMap((sentence) => {
      const said = wordsOnly(sentence);
      if (said.length === 0) return [];
      const at = left.indexOf(said);
      if (at < 0) return [sentence.trim()];
      left.splice(at, 1);
      return [];
    });
  };
  return { out: without(all(before), all(after)), in: without(all(after), all(before)) };
}

/** How much longer an answer may get by a correction, in characters. */
export const MORE_ROOM = 300;
/** The most other sentences a correction may change; with more it is another answer. */
const MOST_ALSO = 6;

/** What is wrong with a correction: a false sentence still there, or something else changed unsaid. */
export function mendErrors({ before, after, places, also = [] }) {
  const now = after.split("\n").flatMap(sentencesOf).map(wordsOnly);
  const errors = places.flatMap(({ sentences }) =>
    sentences
      .filter((s) => now.includes(wordsOnly(s)))
      .map((s) => `"${s.trim().slice(0, 80)}" still stands there. Correct it or take it out`),
  );
  const { out, in: came } = changesIn(before, after);
  if (errors.length === 0 && out.length + came.length === 0)
    errors.push("nothing was changed; correct what is wrong or take it out");
  if (!Array.isArray(also) || !also.every((row) => isText(row?.before) && isText(row.why)))
    return [...errors, "log.json: every entry of `also` needs `before` and `why`"];
  const named = [...places.flatMap((p) => p.sentences), ...also.map((row) => row.before)];
  const unsaid = out.filter((s) => !named.some((n) => within(wordsOnly(n), wordsOnly(s))));
  // Where a judge used words of his own, nothing tells which sentence he meant.
  if (unsaid.length > 0 && places.every((p) => p.sentences.length > 0))
    errors.push(
      `these sentences are not what was wrong, and they were changed: ${unsaid
        .slice(0, 3)
        .map((s) => `"${s.slice(0, 80)}"`)
        .join(
          ", ",
        )}. Put them back word for word, or, where one rested on what was wrong, name it in \`also\``,
    );
  if (also.length > MOST_ALSO)
    errors.push(
      `\`also\` has ${also.length} entries; at most ${MOST_ALSO} may be needed. Put back what can stay`,
    );
  return errors;
}

/** The question whether the rest of an answer still holds together; it needs no source. */
export const REST = "rest";
/** The sheet of somebody who looks at places only. */
export const lookSheet = (ids) =>
  Object.fromEntries(
    ids.map((id) => [
      id,
      { stands: null, why: "", ...(id === REST ? {} : { source: "", ref: "" }) },
    ]),
  );
/** Reads it: `{ looked }`, or `{ errors }`. */
export function readLook(sheet, ids, wrongSource) {
  const errors = ids.flatMap((id) => {
    const row = sheet?.[id] ?? {};
    if (typeof row.stands !== "boolean") return [`look.json: "${id}".stands must be true or false`];
    if (!isText(row.why)) return [`look.json: "${id}".why is empty`];
    const wrong = id === REST ? null : wrongSource(row);
    return wrong ? [`look.json: the source of "${id}" ${wrong}`] : [];
  });
  return errors.length > 0
    ? { errors }
    : { looked: Object.fromEntries(ids.map((id) => [id, sheet[id]])) };
}
/** Whether a place was found right, with something to hold it against. */
export const stands = ({ looked, open }, id) => looked[id].stands && !open.includes(id);
