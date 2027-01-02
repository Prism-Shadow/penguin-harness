/**
 * Searching the knowledge base, and answering from it, without a model: sentences are weighed by
 * the words they share with the question, rare words more than common ones (BM25), and an answer is
 * the best of them as they stand in the file. In the app a model may write the answer instead
 * (`README.md`); what it may use is found the same way.
 */
import type { Base, Doc } from "./docs";

export interface Place {
  doc: Doc;
  part: number;
  /** Which sentence of the part. */
  line: number;
}
export interface Hit extends Place {
  text: string;
  score: number;
}

/** Words that tell nothing about a subject. */
const EMPTY = new Set(
  "a an the do does did i me my we you your it is are was be to of in on for and or what who when where which can need get happens happen how much many does up".split(
    " ",
  ),
);
/** Words people use for what the files call otherwise. */
const ALIKE: readonly (readonly string[])[] = [
  ["fixes", "fix", "repair", "broken"],
  ["hotel", "hotels"],
  ["vacation", "pto"],
  ["home", "remote"],
  ["spend", "cost", "limit"],
  ["retirement", "401"],
];

const stem = (word: string) => word.replace(/(?:'s|ies|es|s|ly)$/, "");

export const wordsOf = (text: string): string[] =>
  (text.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((word) => !EMPTY.has(word)).map(stem);

interface Line extends Place {
  text: string;
  /** Its own words, and those of its headings, which count for less. */
  words: string[];
  around: string[];
}

export class Index {
  readonly #lines: Line[];
  readonly #rare = new Map<string, number>();
  readonly #length: number;

  constructor(base: Base) {
    this.#lines = base.groups.flatMap(({ docs }) =>
      docs.flatMap((doc) =>
        doc.parts.flatMap(({ head, text, steps = [] }, part) =>
          [...text, ...steps].map((sentence, line) => ({
            doc,
            part,
            line,
            text: sentence,
            words: wordsOf(sentence),
            around: wordsOf(`${doc.title} ${head}`),
          })),
        ),
      ),
    );
    const seen = new Map<string, number>();
    for (const line of this.#lines)
      for (const word of new Set([...line.words, ...line.around]))
        seen.set(word, (seen.get(word) ?? 0) + 1);
    const all = this.#lines.length;
    for (const [word, count] of seen)
      this.#rare.set(word, Math.log(1 + (all - count + 0.5) / (count + 0.5)));
    this.#length = this.#lines.reduce((sum, { words }) => sum + words.length, 0) / all;
  }

  /** The sentences that have to do with `query`, best first. */
  search(query: string): Hit[] {
    const asked = new Map(wordsOf(query).map((word) => [word, 1]));
    for (const group of ALIKE) {
      const stems = group.flatMap((word) => wordsOf(word));
      if (stems.some((word) => asked.has(word)))
        for (const word of stems) if (!asked.has(word)) asked.set(word, 0.6);
    }
    return this.#lines
      .map((line) => {
        let score = 0;
        for (const [word, weight] of asked) {
          const rare = (this.#rare.get(word) ?? 0) * weight;
          const count = line.words.filter((one) => one === word).length;
          const long = 0.4 + (0.6 * line.words.length) / this.#length;
          score += (rare * (count * 2.2)) / (count + 1.2 * long);
          if (line.around.includes(word)) score += rare * 0.7;
        }
        return { doc: line.doc, part: line.part, line: line.line, text: line.text, score };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
  }

  /**
   * The answer: the part of a page that fits best, its sentences in their order, and a sentence of
   * another page if it fits nearly as well. Empty where the files say nothing of it.
   */
  answer(question: string): Hit[] {
    const hits = this.search(question);
    const best = hits[0];
    if (!best || best.score < 2.2) return [];
    const own = this.#lines
      .filter(({ doc, part }) => doc === best.doc && part === best.part)
      .slice(0, 3)
      .map(({ doc, part, line, text }) => ({ doc, part, line, text, score: best.score }));
    const other = hits.find(({ doc, score }) => doc !== best.doc && score > best.score * 0.62);
    return other ? [...own.slice(0, 2), other] : own;
  }
}
