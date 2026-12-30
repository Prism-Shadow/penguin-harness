// What a lesson may be: a Skill (a method for a kind of task) or a paragraph for AGENTS.md (a
// standing habit), general enough to be worth keeping. The author writes the text; the front
// matter, the limits and the check for leaked case data are here.
import { readText } from "./files.mjs";
import { sentencesWith } from "./shown.mjs";

const NAME = /^[a-z][a-z0-9-]{2,48}$/;
/** How many causes a report names. */
const MAX_CAUSES = 4;
/** How many differences to the first result it names. */
const MAX_BETTER = 3;
const LIMITS = { skill: [120, 7000], agents_md: [30, 900], page: [300, 3500] };
/** The most characters the page beside a worked example may have. */
export const LONGEST_PAGE = LIMITS.page[1];

/** Figures of the case that a general method has no business naming: 4 digits or more, years left out. */
export function caseFigures(text) {
  const found = new Set();
  for (const [raw] of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const figure = raw
      .replaceAll(",", "")
      .replace(/(\.\d*?)0+$/, "$1")
      .replace(/\.$/, "");
    const digits = figure.replace(".", "");
    if (digits.length < 4 || /^(19|20)\d\d$/.test(figure)) continue;
    found.add(figure);
  }
  return found;
}

const squash = (text) => text.toLowerCase().replace(/[\s\p{P}]+/gu, "");

/**
 * Reads an author's folder: `lesson.json` (`{ kind, name?, description?, summary, better, causes }`) and
 * `lesson.md`. Returns `{ lesson }` or `{ errors }` written for the author to act on.
 * `taskText` is the user's task, `checks` the rubric's statements, `taken(name)` whether a Skill
 * of that name belongs to someone else. `causes` are the reviewers' own, of which he picks by number,
 * and `after` is the better answer his `better` has to stand in; a lesson from a program has neither.
 * The `page` beside a worked example may name the figures of its task, for they stand in the example.
 */
export function readLesson(meta, bodyFile, { taskText, checks, taken, causes, after, page }) {
  const errors = [];
  if (!meta) return { errors: ["lesson.json is missing or is not a JSON object"] };
  if (meta.kind !== "skill" && meta.kind !== "agents_md") {
    return { errors: ['lesson.json: `kind` must be "skill" or "agents_md"'] };
  }
  if (page && meta.kind !== "skill") return { errors: ['lesson.json: `kind` must be "skill"'] };
  const text = (readText(bodyFile) ?? "").trim();
  const [min, max] = LIMITS[page ? "page" : meta.kind];
  if (text.length < min || text.length > max) {
    errors.push(`lesson.md must have ${min} to ${max} characters, it has ${text.length}`);
  }
  if (text.startsWith("---"))
    errors.push("lesson.md must not have front matter; it is added for you");
  if (page && !text.includes("example/"))
    errors.push("lesson.md does not say where in `example/` anything stands");
  const summary = String(meta.summary ?? "").trim();
  if (!summary || summary.length > 300)
    errors.push("lesson.json: `summary` needs one sentence of at most 300 characters");
  if (/^((the|this) agent|(has )?learn(ed|t|s)\b|agent|智能体|学会|学到|学习)/i.test(summary))
    errors.push("lesson.json: `summary` must be an instruction that begins with what to do");
  const description = String(meta.description ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (meta.kind === "skill") {
    if (!NAME.test(String(meta.name ?? ""))) {
      errors.push(
        "lesson.json: `name` must be lowercase words joined by hyphens, like `monthly-figures`",
      );
    } else if (taken(meta.name)) {
      errors.push(
        `the Skill \`${meta.name}\` already exists and was not written by this mode; choose another name`,
      );
    }
    if (description.length < 20 || description.length > 400) {
      errors.push(
        "lesson.json: `description` needs 20 to 400 characters and must say when to use the Skill",
      );
    }
  }
  const { errors: untold, told } = causes
    ? readTold(meta, causes, after)
    : { errors: [], told: {} };
  errors.push(...untold);
  const all = `${description}\n${text}`;
  const figures = page ? [] : [...caseFigures(all)].filter((f) => caseFigures(taskText).has(f));
  if (figures.length > 0) {
    errors.push(
      `the lesson repeats figures of this one case (${figures.join(", ")}); write the method without them`,
    );
  }
  const copied = checks.filter((c) => squash(c).length >= 16 && squash(all).includes(squash(c)));
  if (copied.length > 0) {
    errors.push(
      `the lesson copies the scoring checks word for word ("${copied[0]}"); say how to work, not what is scored`,
    );
  }
  if (errors.length > 0) return { errors };
  return {
    lesson: {
      kind: meta.kind,
      ...(meta.kind === "skill" ? { name: meta.name, description } : {}),
      summary,
      text,
      ...told,
    },
  };
}

/** What the user is told of the result: why the first one lost points, and what is better now. */
function readTold(meta, causes, after) {
  const errors = [];
  const picked = [...new Set(Array.isArray(meta.causes) ? meta.causes : [])];
  if (
    (picked.length === 0 && causes.length > 0) ||
    picked.length > MAX_CAUSES ||
    !picked.every((n) => Number.isInteger(n) && causes[n - 1])
  )
    errors.push(
      `lesson.json: \`causes\` needs 1 to ${MAX_CAUSES} numbers from 1 to ${causes.length}, of the entries of \`causes\` in gained.json`,
    );
  const isText = (v) => typeof v === "string" && v.trim() !== "";
  const better = (Array.isArray(meta.better) ? meta.better : []).filter(
    (b) => isText(b?.what) && isText(b.before) && isText(b.after) && isText(b.words),
  );
  if (better.length === 0 || better.length > MAX_BETTER)
    errors.push(
      `lesson.json: \`better\` needs 1 to ${MAX_BETTER} entries, each with \`what\`, \`before\`, \`after\` and \`words\``,
    );
  for (const { what, words } of better)
    if (!sentencesWith(after ?? "", words))
      errors.push(`lesson.json, \`better\`, "${what}": its \`words\` do not stand in after/`);
  return {
    errors,
    told: {
      causes: picked.map((n) => causes[n - 1]),
      better: better.map(({ what, before, after, words }) => ({
        what: what.trim(),
        before: before.trim(),
        after: after.trim(),
        words: words.trim(),
      })),
    },
  };
}

/** Today's dated version, counted up when the Skill was already written today. */
export function skillVersion(previous, now = new Date()) {
  const day = now.toISOString().slice(0, 10).replaceAll("-", ".");
  const match = /^version:\s*(\S+)\.(\d+)\s*$/m.exec(previous ?? "");
  return `${day}.${match && match[1] === day ? Number(match[2]) + 1 : 1}`;
}

/** The SKILL.md of a Skill lesson. */
export const skillFile = (lesson, previous) =>
  [
    "---",
    `name: ${lesson.name}`,
    `description: ${JSON.stringify(lesson.description)}`,
    `version: ${skillVersion(previous)}`,
    "---",
    "",
    lesson.text,
    "",
  ].join("\n");
