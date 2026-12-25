// How a result that cannot be run gets better. While it is made, others write moments of its use
// with what is right in each; the first result is tried on them. Where there is something to win, one
// subagent works it over thoroughly, with the moments that went wrong in hand. Whether that is a gain
// is decided on other moments, sealed from everybody who works on the result (moment-rule.mjs), and
// two more readers can only refuse it: for a false statement, or for what the user ruled out.
import fs from "node:fs";
import path from "node:path";
import { briefOf, freeze, textOf, trialsNamed, wishesFor, wishRoom } from "./cases.mjs";
import { lengthOf, listFiles, writeJson } from "./files.mjs";
import { copyWork, roomFor } from "./jobs.mjs";
import { answerOf, sameWork } from "./judges.mjs";
import { worseIn } from "./confirm.mjs";
import { clear, wrongIn } from "./mend.mjs";
import {
  markBrief,
  momentsBrief,
  readBrief,
  reworkBrief,
  secondBrief,
  vetoBrief,
} from "./moment-briefs.mjs";
import { whatBecame } from "./moment-left.mjs";
import {
  afterFirst,
  CHECKERS,
  isGain,
  LEAST_SEALED,
  MARKERS,
  OPEN,
  READERS,
  SEALED,
  SECONDS,
  settleMarks,
} from "./moment-rule.mjs";
import {
  layParts,
  markRows,
  partFiles,
  readRows,
  secondRows,
  SILENT,
  vetoSheet,
} from "./moment-sheets.mjs";
import {
  doneJob,
  frozenWork,
  LETTERS,
  need,
  neutral,
  pending,
  resultOf,
  RunError,
  shuffled,
  want,
} from "./steps.mjs";
import { tally } from "./tally.mjs";
import { wordsIn } from "./shown.mjs";
import { wordsOnly } from "./trials.mjs";
import { distinct } from "./variety.mjs";
import { graded } from "./wishes.mjs";

/** The steps of several who do the same: `name-tag-1`, `name-tag-2` and so on. */
export const seats = (name, tag, count) =>
  Array.from({ length: count }, (_, i) => `${name}-${tag}-${i + 1}`);

// ---------------------------------------------------------------- the moments

/** The first result's files as they may lie in the Workspace by now, but for those the user has himself. */
const placed = (run, c) => {
  if (!doneJob(run, c.base)) return [];
  const his = (file) => !run.wrote?.[file] && fs.existsSync(path.join(run.workspace, file));
  return listFiles(path.join(frozenWork(run, c.base), "files")).filter((file) => !his(file));
};

const SETS = {
  open: { ...OPEN, id: "o", least: 1 },
  sealed: { ...SEALED, id: "s", least: LEAST_SEALED },
};
const fileOf = (set) => `moments-${set}`;

/**
 * The moments of a set, frozen before anybody is tried on them; null while they are written, and an
 * empty list when too few came back. A sealed one that nearly repeats an open one is left out: whoever
 * worked the result over has seen that one.
 */
export function momentsOf(run, c, set) {
  if (c.sets?.[set]) return trialsNamed(run, fileOf(set));
  const { authors, asked, id, least } = SETS[set];
  const steps = authors.map((n) => `moments-${n}`);
  authors.forEach((author, i) =>
    want(run, steps[i], "moments", { asked }, (dir, check) =>
      momentsBrief({
        dir,
        check,
        author,
        asked,
        closed: placed(run, c),
        // One of them writes it down, so that it is there once.
        named: author === 1 && run.named === true,
        ...briefOf(run, c),
      }),
    ),
  );
  if (steps.some((step) => pending(run, step))) return null;
  const written = steps.flatMap((step) => resultOf(run, step)?.moments ?? []);
  const asInput = (m) => ({ ...m, stdin: [m.situation] });
  const kept =
    set === "open"
      ? written
      : distinct(written.map(asInput), momentsOf(run, c, "open").map(asInput)).map(
          ({ stdin, ...m }) => m,
        );
  if (kept.length < least) return [];
  freeze(run, fileOf(set), { trials: kept.map((m, i) => ({ id: `${id}${i + 1}`, ...m })) });
  (c.sets ??= {})[set] = kept.length;
  return trialsNamed(run, fileOf(set));
}

// ---------------------------------------------------------------- trying a version on them

/** What each reader of a version says in every moment; null while they are at it. */
function read(run, set, tag, version, moments) {
  const ids = moments.map((m) => m.id);
  const steps = seats(`${set}read`, tag, READERS);
  for (const step of steps)
    need(run, step, "use", { ids }, (dir, check, real) => {
      copyWork(frozenWork(run, version), real, neutral(run));
      layParts(real, "said", readRows(moments, real));
      const files = partFiles("said", ids.length);
      return readBrief({ dir, check, lang: run.language, files });
    });
  return steps.every((step) => doneJob(run, step))
    ? steps.map((step) => resultOf(run, step).said)
    : null;
}

const isSilent = (sentence) => wordsOnly(sentence) === wordsOnly(SILENT);

/**
 * Which moments each version gets right, and what goes wrong in the others; null while that is found
 * out. `said` has what the readers of each version said, by step. Every marker has all sentences of
 * a moment before him under letters, in an order of his own.
 */
function mark(run, set, tag, moments, said) {
  const ids = moments.map((m) => m.id);
  const versions = Object.keys(said);
  const people = versions.flatMap((version) =>
    said[version].map((_, i) => ({ version, reader: i + 1 })),
  );
  const letters = people.map((_, i) => LETTERS[i]);
  const sentence = ({ version, reader }, id) => said[version][reader - 1][id];
  const steps = seats(`${set}mark`, tag, MARKERS);
  const orders = (run.orders ??= {});
  for (const step of steps) {
    const order = (orders[step] ??= shuffled(people));
    need(run, step, "mark", { ids, letters }, (dir, check, real) => {
      const saidBy = (id) =>
        Object.fromEntries(order.map((person, i) => [letters[i], sentence(person, id)]));
      layParts(real, "marks", markRows(moments, saidBy));
      return markBrief({ dir, check, files: partFiles("marks", ids.length) });
    });
  }
  if (!steps.every((step) => doneJob(run, step))) return null;
  const sheets = steps.map((step) => {
    const { wrong } = resultOf(run, step);
    return (version, reader, id) => {
      const at = orders[step].findIndex((p) => p.version === version && p.reader === reader);
      return wrong[id][letters[at]];
    };
  });

  // What several said in the same words is looked at once. Who does not know needs no second look.
  const doubts = moments.flatMap((m) => {
    const called = people.filter((p) =>
      sheets.some((why) => why(p.version, p.reader, m.id) !== undefined),
    );
    return [...new Set(called.map((p) => sentence(p, m.id)))]
      .filter((text) => !isSilent(text))
      .map((text) => ({ of: m.id, situation: m.situation, right: m.right, sentence: text }));
  });
  const list = doubts.map((d, i) => ({ ...d, id: `d${i + 1}` }));
  const looks = list.length > 0 ? seats(`${set}second`, tag, SECONDS) : [];
  for (const step of looks)
    need(run, step, "second", { ids: list.map((d) => d.id) }, (dir, check, real) => {
      layParts(real, "second", secondRows(list));
      return secondBrief({ dir, check, files: partFiles("second", list.length) });
    });
  if (!looks.every((step) => doneJob(run, step))) return null;
  const seconds = looks.map((step) => resultOf(run, step));
  const idOf = (id, text) => list.find((d) => d.of === id && d.sentence === text)?.id;
  const upheld = (version, reader, id) => {
    const text = sentence({ version, reader }, id);
    if (isSilent(text)) return true;
    const at = idOf(id, text);
    return seconds.filter((s) => s.wrong[at]).length * 2 > seconds.length;
  };
  return {
    right: settleMarks({
      versions,
      ids,
      sheets: sheets.map(
        (why) =>
          (...of) =>
            why(...of) !== undefined,
      ),
      upheld,
    }),
    /** What goes wrong for a reader of a version in a moment, in a marker's words. */
    why: (version, id) => {
      for (const { reader } of people.filter((p) => p.version === version))
        if (upheld(version, reader, id))
          for (const sheet of sheets) {
            const said = sheet(version, reader, id);
            if (said) return said;
          }
      return "";
    },
  };
}

const count = (passed) => Object.values(passed).filter(Boolean).length;

/** The most moments that are kept as reasons why the first result was not better. */
const CAUSES = 8;
/** The most of them the user is told where a second version is made. */
const TOLD = 4;
const bare = (sentence) => sentence.trim().replace(/[.。]$/, "");
const causeText = {
  en: (situation, why) => `"${bare(situation)}": ${bare(why)}`,
  zh: (situation, why) => `「${bare(situation)}」：${bare(why)}`,
};

/** Tries the first result on the open moments; true once `c.first` is there. */
function tryFirst(run, c) {
  if (c.first) return true;
  const moments = momentsOf(run, c, "open");
  if (moments === null || !doneJob(run, c.base)) return false;
  if (moments.length === 0) throw new RunError("nobody wrote moments to try the result on");
  const said = read(run, "open", 0, c.base, moments);
  if (!said) return false;
  const marks = mark(run, "open", 0, moments, { [c.base]: said });
  if (!marks) return false;
  const passed = marks.right[c.base];
  const cause = causeText[run.language];
  const wrong = moments.filter((m) => !passed[m.id]).slice(0, CAUSES);
  const causes = wrong.map((m) => cause(m.situation, marks.why(c.base, m.id)));
  c.first = {
    moments: { right: count(passed), of: moments.length },
    passed,
    causes,
    behind: wrong.map((m) => m.id),
    told: causes.slice(0, TOLD).map((text) => ({ cause: text })),
    missing: [],
  };
  c.then = afterFirst(c.first.moments);
  return true;
}

// ---------------------------------------------------------------- what can refuse a gain

/**
 * What two readers hold against some versions, by step: `doubted`, passages that are false or were
 * ruled out; `says`, whether the version comes to what was settled as the conclusion; `worse`, what
 * the user asked of the form and both find kept less well than in the first result. Of a result that
 * stands alone they also say what is behind the situations it does not handle (`left`), which comes
 * back as `findings`. Null while they are at it, or while the conclusion is still being settled.
 */
function object(run, c, tag, versions, left = []) {
  if (!c.standard) return null;
  const key = (c.key?.conclusions ?? [])
    .filter((k) => !k.open)
    .map(({ what, value }) => ({ what, value }));
  // With one version alone there is nothing to hold it against.
  const wishes = versions.length > 1 ? graded(wishesFor(run, c)) : [];
  const steps = seats("veto", tag, CHECKERS);
  const order = ((run.orders ??= {})[`veto-${tag}`] ??= shuffled(versions));
  const placed = (i) => (i % 2 === 0 ? order : [...order].reverse());
  const labels = order.map((_, i) => LETTERS[i]);
  const ids = left.map((m) => m.id);
  const spec = { labels, key, wishes, task_text: textOf(c), left: ids };
  steps.forEach((step, i) =>
    need(run, step, "veto", spec, (dir, check, real) => {
      labels.forEach((label, k) =>
        copyWork(frozenWork(run, placed(i)[k]), path.join(real, label), neutral(run)),
      );
      writeJson(path.join(real, "veto.json"), vetoSheet(labels, key, wishes, left));
      return vetoBrief({
        dir,
        check,
        labels,
        key: key.length > 0,
        wishes,
        left: left.length > 0,
        closed: placed(run, c),
        ...briefOf(run, c),
      });
    }),
  );
  if (!steps.every((step) => doneJob(run, step))) return null;
  const sheets = steps.map((step) => resultOf(run, step));
  const at = (version, i) => LETTERS[placed(i).indexOf(version)];
  const each = (of) => Object.fromEntries(versions.map((version) => [version, of(version)]));
  return {
    doubted: each((version) =>
      sheets.flatMap((s, i) => s.marks[at(version, i)].map((m) => ({ ...m, by: i + 1 }))),
    ),
    says: each((version) => sheets.some((s, i) => s.says[at(version, i)])),
    worse:
      wishes.length === 0
        ? {}
        : worseIn(
            run,
            c,
            sheets.map(({ wishes: { grades, whys } }, i) => (id, version) => ({
              grade: grades[id][at(version, i)],
              why: whys[id][at(version, i)],
            })),
            versions,
          ),
    findings: sheets.map((s) => s.findings),
  };
}

/** What readers of the first result went by in each open moment. */
const wentBy = (run) => {
  const said = seats("openread", 0, READERS).map((step) => resultOf(run, step).said);
  return (id) => said.map((sheet) => sheet[id]);
};

/** Puts right what is false in a first result that is good already; true once that is settled. */
function correct(run, c) {
  if (c.confirmations) return true;
  const wentWrong = c.first.behind ?? [];
  const readers = wentBy(run);
  const left = momentsOf(run, c, "open")
    .filter((m) => wentWrong.includes(m.id))
    .map((m) => ({ ...m, readers_went_by: readers(m.id) }));
  const held = object(run, c, 0, [c.base], left);
  if (!held) return false;
  const answer = { step: c.base, doubted: held.doubted };
  const found = clear(run, c, 0, answer);
  if (found === null) return false;
  c.says = held.says;
  if (found.mended) c.corrected = found.mended;
  const words = (step) => wordsIn(frozenWork(run, step));
  c.became = whatBecame({
    list: left.map((m, i) => ({ ...m, cause: c.first.causes[i] })),
    sheets: held.findings,
    wrong: wrongIn(run, answer, c.base),
    before: words(c.base),
    after: found.mended && words(found.mended),
  });
  c.confirmations = [{ ...answer, passed: false, judges: [], ...found }];
  return true;
}

// ---------------------------------------------------------------- the second piece of work

/** The most second versions of one result before the user is asked whether to go on. */
const ROUNDS = 1;

function wantRework(run, c, round) {
  const first_length = lengthOf(answerOf(run, c.base));
  const room = wishRoom(run, c);
  const spec = { first_length, task_text: textOf(c), room };
  return want(run, round.step, "optimize", spec, (dir, check, real) => {
    copyWork(frozenWork(run, c.base), path.join(real, "best"));
    copyWork(frozenWork(run, c.base), real);
    const moments = momentsOf(run, c, "open");
    const readers = wentBy(run);
    const of = (passed) =>
      moments
        .filter((m) => c.first.passed[m.id] === passed)
        .map(({ id, has, situation, right }) => ({
          came_out: passed ? "right" : "wrong",
          who: has,
          situation,
          right,
          readers_went_by: readers(id),
        }));
    writeJson(path.join(real, "moments.json"), [...of(false), ...of(true)]);
    const others = c.rounds
      .filter((r) => r !== round && r.scored && !r.lost && !r.unchanged)
      .map((r, i) => {
        copyWork(frozenWork(run, r.step), path.join(real, "others", String(i + 1)));
        return `others/${i + 1}/`;
      });
    const length = { first: first_length, most: roomFor(first_length) };
    const wishes = { asked: wishesFor(run, c), room };
    return reworkBrief({
      dir,
      check,
      length,
      others,
      wishes,
      closed: placed(run, c),
      ...briefOf(run, c),
    });
  });
}

/** Takes a round to its end: true with a gain, false without one, null while it goes on. */
function finishRound(run, c, round) {
  const over = (more) => {
    Object.assign(round, { scored: true, ...more });
    return Boolean(more.helped);
  };
  // They are written and tried on the first result while somebody works it over.
  const moments = momentsOf(run, c, "sealed");
  const before = moments?.length > 0 ? read(run, "sealed", 0, c.base, moments) : null;
  if (!wantRework(run, c, round)) return over({ lost: true });
  if (!doneJob(run, round.step)) return null;
  if (sameWork(run, c.base, round.step)) return over({ unchanged: true, same_as: c.base });
  if (moments === null) return null;
  if (moments.length === 0) {
    c.short = true;
    return over({ lost: true });
  }
  const after = read(run, "sealed", round.n, round.step, moments);
  if (!before || !after) return null;
  const said = { [c.base]: before, [round.step]: after };
  const marks = mark(run, "sealed", round.n, moments, said);
  if (!marks) return null;
  const [was, is] = [marks.right[c.base], marks.right[round.step]];
  const counted = tally(
    moments.map((m) => m.id),
    was,
    is,
  );
  // Without a gain there is nothing to refuse. The first result is still read once: the user keeps
  // it, and is told what is false in it.
  const read_before = !isGain(counted) && c.confirmations?.length > 0;
  const held = read_before
    ? { doubted: {}, says: c.says, worse: {} }
    : object(run, c, round.n, isGain(counted) ? [c.base, round.step] : [c.base]);
  if (!held) return null;
  const answer = { step: round.step, doubted: held.doubted };
  const worse = held.worse[round.step];
  let found = {};
  if (isGain(counted) && !worse) {
    // Another conclusion than the settled one is no sentence that somebody could put right.
    found = held.says[round.step]
      ? clear(run, c, round.n, answer)
      : { left: true, conclusion: true };
    if (found === null) return null;
  }
  const helped = isGain(counted) && !worse && !found.left;
  c.says = held.says;
  (c.confirmations ??= []).push({
    ...answer,
    passed: helped,
    tally: counted,
    judges: [],
    ...(worse ? { worse: held.worse } : {}),
    ...found,
  });
  const passed = { from: count(was), to: count(is) };
  if (helped) {
    const { mended } = found;
    c.gain = {
      step: round.step,
      ...(mended ? { mended } : {}),
      situations: { ...passed, of: counted.of },
    };
  }
  return over({ helped, passed, tally: counted, ...(helped ? {} : { refuted: true }) });
}

/**
 * Takes the user's own task as far as it goes: "gain" once a second version is shown to be better,
 * "kept" when the first one was good already, "rolled_back" when nothing better was found, null
 * while somebody is at it. `atLimit` says whether there is no room for one more round.
 */
export function goByMoments(run, c, atLimit) {
  if (!tryFirst(run, c)) return null;
  if (c.then === "correct") return correct(run, c) ? "kept" : null;
  c.rounds ??= [];
  while (!c.gain && !c.limit) {
    const last = c.rounds.at(-1);
    if (last && !last.scored) {
      if (finishRound(run, c, last) === null) return null;
      continue;
    }
    c.late ||= c.rounds.length > 0 && atLimit(run);
    if (c.late || c.short || c.rounds.length >= (c.most ??= ROUNDS)) c.limit = true;
    else {
      const n = c.rounds.length + 1;
      c.rounds.push({ n, step: `round-${n}`, from: c.base });
    }
  }
  return c.gain ? "gain" : "rolled_back";
}

/** Has a run that found nothing better go on with one more second version. */
export function reworkOn(c) {
  Object.assign(c, { limit: false, short: false, late: false });
  c.most += ROUNDS;
}

// ---------------------------------------------------------------- who does it

/**
 * Who it takes until a gain is confirmed, the most needed first; each entry lists the parts one
 * subagent does in turn. Whoever has written open moments, or worked out the conclusion, has seen no
 * result, so he marks sentences afterwards. Whoever takes the second look has seen single sentences
 * only, so he may read whole results after that and look for what is false, or write down what is to
 * be learned from a gain, which is tried on another task. A reader reads one
 * version and does nothing else.
 */
export function momentCrew(c, facts) {
  const alone = (steps) => steps.map((step) => [[step]]);
  const inTurn = (workers, more) => [
    ...workers.map((parts, i) => [...parts, ...(more[i] ? [[more[i]]] : [])]),
    ...alone(more.slice(workers.length)),
  ];
  const looks = (name, n, last = []) => {
    const then = [...seats("veto", n, CHECKERS), ...last];
    return inTurn(alone(seats(name, n, SECONDS)), then);
  };
  const authors = ({ authors }) => authors.map((n) => [[`moments-${n}`]]);
  if (!c.first) {
    const [one, ...rest] = authors(OPEN);
    const workers = facts
      ? [[...one, ["agree"]], ...rest, [["key-1"]], [["key-2"]]]
      : [one, ...rest];
    const marked = inTurn(workers, seats("openmark", 0, MARKERS));
    return [
      [["base"]],
      ...marked.slice(0, workers.length),
      ...alone(seats("openread", 0, READERS)),
      ...marked.slice(workers.length),
      ...looks("opensecond", 0),
    ];
  }
  const { clearing } = c;
  const settling = clearing
    ? [
        [...(clearing.look ? [[`look-${clearing.n}`]] : []), [`recheck-${clearing.n}`]],
        [[`mend-${clearing.n}`]],
      ]
    : [];
  if (c.then === "correct") return [...settling, ...alone(seats("veto", 0, CHECKERS))];
  const last = c.rounds?.at(-1);
  const n = last && !last.scored ? last.n : (last?.n ?? 0) + 1;
  // Nobody of these is kept for a later part: the main Agent has to start the readers of the second
  // version in any case, and sends home whoever waits then.
  return [
    ...settling,
    [[`round-${n}`]],
    ...authors(SEALED),
    ...alone(seats("sealedread", 0, READERS)),
    ...alone(seats("sealedread", n, READERS)),
    ...alone(seats("sealedmark", n, MARKERS)),
    ...looks("sealedsecond", n, ["lesson"]),
  ];
}

/** Whether a step of this file's making cannot come any more; undefined for any other step. */
export function momentPast(c, kind, n) {
  const over = Boolean(c.gain || c.limit);
  if (kind === "moments")
    return OPEN.authors.includes(n) ? Boolean(c.sets?.open) : over || Boolean(c.sets?.sealed);
  if (/^open(read|mark|second)$/.test(kind)) return Boolean(c.first);
  // Only a first result that gets no second version is read for what is false in it alone.
  if (kind === "veto" && n === 0)
    return Boolean(c.first) && (c.then !== "correct" || Boolean(c.confirmations));
  if (/^sealed(read|mark|second)$/.test(kind) || kind === "veto")
    return over || Boolean(n > 0 && c.rounds?.find((r) => r.n === n)?.scored);
  return undefined;
}
