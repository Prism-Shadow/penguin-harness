// What became of the situations a first result does not handle when it is good already and gets no
// second version. The two readers who look for false statements say of each what is behind it: a
// false statement is put right (mend.mjs), and anything else stays as it is, with the reason. So
// the user reads of every such situation either the new wording or why nothing was changed.
import { sentencesOf, sentencesWith } from "./shown.mjs";
import { wordsOnly } from "./trials.mjs";

const isText = (v) => typeof v === "string" && v.trim() !== "";
/** What can be behind it, the one that weighs most first; readers who differ are taken at that one. */
const FINDINGS = ["false", "missing", "unclear", "there"];

/** The rows of a reader's sheet: what is right, and what those went by who got it wrong. */
export const leftRows = (list) =>
  list.map(({ id, situation, right, readers_went_by }) => ({
    id,
    situation,
    right,
    readers_went_by,
    finding: "",
    part: "",
  }));

/** Reads them: `{ findings }` by situation, or `{ errors }`. `wrong` are the passages he marked. */
export function readLeft(rows, ids, text, wrong) {
  const findings = {};
  const errors = [];
  const marked = wrong.flatMap(({ part }) => sentencesWith(text, part) ?? []).map(wordsOnly);
  ids.forEach((id, i) => {
    const row = rows?.[i];
    if (row?.id !== id) return errors.push(`situations[${i}] must be "${id}", as it was laid out`);
    if (!FINDINGS.includes(row.finding))
      return errors.push(`"${id}".finding must be one of ${FINDINGS.join(", ")}`);
    if (row.finding !== "false") return (findings[id] = { finding: row.finding });
    const said = isText(row.part) ? (sentencesWith(text, row.part) ?? []) : [];
    if (!said.some((sentence) => marked.includes(wordsOnly(sentence))))
      return errors.push(
        `"${id}".part must be the first words of a passage that stands under \`wrong\` or \`ruled_out\`, too`,
      );
    findings[id] = { finding: "false", part: row.part.trim() };
  });
  return errors.length > 0 ? { errors } : { findings };
}

const flat = (text) =>
  text
    .split("\n")
    .flatMap(sentencesOf)
    .filter((s) => wordsOnly(s) !== "");
/** What stands in a text now where `sentences` stood before; empty when they were taken out. */
export function nowInPlaceOf(sentences, before, after) {
  const [old, now] = [flat(before), flat(after)];
  const same = now.map(wordsOnly);
  const gone = sentences.map(wordsOnly);
  const kept = old.map((s) => same.indexOf(wordsOnly(s)));
  const at = old.findIndex((s) => gone.includes(wordsOnly(s)));
  const last = old.findLastIndex((s) => gone.includes(wordsOnly(s)));
  if (at < 0) return "";
  const from = Math.max(-1, ...kept.slice(0, at));
  const to = kept.slice(last + 1).find((i) => i > from) ?? now.length;
  return now
    .slice(from + 1, to)
    .join("")
    .trim();
}

/**
 * What became of each: `corrected`, every false place that was put right, with its wording before
 * and after and the situation it was behind, and `left`, the other situations, each with a reason.
 * `sheets` has the findings of each reader, `wrong` the places they hold for false, `before` the text
 * they read and `after` the corrected one, where a correction held.
 */
export function whatBecame({ list, sheets, wrong, before, after }) {
  const places = wrong.map((place) => ({
    ...place,
    upheld: place.marks.every((m) => m.upheld),
    behind: [],
  }));
  const placeOf = (part) => {
    const said = sentencesWith(before, part).map(wordsOnly);
    return places.find((p) => p.sentences.some((s) => said.includes(wordsOnly(s))));
  };
  const left = list.flatMap(({ id, situation, cause }) => {
    const all = sheets.map((findings) => findings[id]);
    const place = all.filter((f) => f.part).map((f) => placeOf(f.part))[0];
    if (place && !place.upheld && after) {
      place.behind.push(situation);
      return [];
    }
    const why = place
      ? place.upheld
        ? "upheld"
        : "failed"
      : FINDINGS.find((finding) => all.some((f) => f.finding === finding));
    return [{ cause, why }];
  });
  const corrected = !after
    ? []
    : places
        .filter((p) => !p.upheld)
        .map(({ behind, sentences, marks }) => {
          const was = sentences.length > 0 ? sentences : [marks[0].part];
          return {
            ...(behind.length > 0 ? { situation: behind[0] } : { why: marks[0].why }),
            before: was.join(" "),
            after: nowInPlaceOf(was, before, after),
          };
        });
  return { corrected, left };
}
