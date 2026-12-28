// What the Agent keeps from a program whose gain was confirmed: the program itself, as a Skill with
// a worked example. A page of advice was no help to whoever wrote the next one, and some of it did
// harm; starting from the proven program did help. The script lays the example down and says what
// the program still gets wrong, because whoever starts from it takes over its faults, too. A
// subagent writes the page beside it, and nothing private to the user may stay in either.
import fs from "node:fs";
import path from "node:path";
import { numbersIn, says } from "./answers.mjs";
import { listFiles, readJson, readText, sha256, writeJson, writeText } from "./files.mjs";
import { hasProgram, isProgram } from "./lines.mjs";
import { privateIn, replaced } from "./private.mjs";
import { asRuled, runTrials, trialsFile, valued } from "./trials.mjs";
import { NO_SQUEEZING } from "./wishes.mjs";

/** What fits into a Skill: more than that nobody reads before he starts. */
const MOST = { files: 40, bytes: 200_000 };
/** So many tests of every kind go with the example, those the first result got wrong before the others. */
const OF_A_KIND = 5;
const KINDS = ["several", "later", "limit", "plain"];
/** So many inputs the program still gets wrong are written out. */
const MOST_FAULTS = 10;
const LONGEST = 300;

/** Whether the files of a result can be kept as an example: a program, all of it text, and not too much. */
export function canBeKept(files) {
  const all = listFiles(files).map((rel) => path.join(files, rel));
  if (!hasProgram(files) || all.length > MOST.files) return false;
  if (all.some((file) => !fs.lstatSync(file).isFile())) return false;
  const bytes = all.map((file) => fs.readFileSync(file));
  return (
    bytes.reduce((n, b) => n + b.length, 0) <= MOST.bytes &&
    bytes.every((b) => Buffer.from(b.toString("utf8")).equals(b))
  );
}

/** The tests that go with the example: `lost` are those the first result is known to have failed. */
function testsOf(trials, lost) {
  const wrong = (t) => lost.includes(t.id);
  return KINDS.flatMap((kind) =>
    valued(trials)
      .filter((t) => (t.hard ?? "plain") === kind)
      .sort((a, b) => wrong(b) - wrong(a))
      .slice(0, OF_A_KIND)
      .map((t) => ({
        kind,
        command: t.command,
        ...(t.stdin.length > 0 ? { stdin: t.stdin } : {}),
        must_print: t.expect.map(({ what, value }) => ({ [what]: value })),
        ...(wrong(t) ? { the_first_attempt_got_it_wrong: true } : {}),
      })),
  );
}

/** The example as files `[{ path, text }]`: the request, the confirmed result, some of its tests. */
export function exampleOf({ task, work, trials, lost }) {
  const files = path.join(work, "files");
  return [
    {
      path: "example/request.md",
      text: `${[task.request, task.context].filter(Boolean).join("\n\n").trim()}\n`,
    },
    { path: "example/answer.md", text: readText(path.join(work, "answer.md")) ?? "" },
    ...listFiles(files).map((rel) => ({
      path: `example/files/${rel}`,
      text: readText(path.join(files, rel)),
    })),
    {
      path: "example/tests.json",
      text: `${JSON.stringify(testsOf(trials, lost), null, 1)}\n`,
    },
  ];
}
/** The same without what is private, the names of the files included. */
export const cleaned = (files, list) =>
  files.map(({ path: at, text }) => ({ path: replaced(at, list), text: replaced(text, list) }));
/** What a script still finds private in files, by its form. */
export const privateLeft = (files) => [
  ...new Set(files.flatMap(({ path: at, text }) => privateIn(text, isProgram(at)))),
];

// ---------------------------------------------------------------- run by a subagent's check command

const listHash = (list) => sha256(JSON.stringify(list));
/**
 * Runs the tests of the task on the program, as it is and with `list` replaced in both, and writes
 * down what came out. `runDir` is the run's own folder, `example` the job's word on what to run.
 */
export async function tryExample(runDir, dir, out, { step, sets, ruled }, list) {
  const trials = valued(
    sets.flatMap((set) =>
      asRuled(readJson(trialsFile(runDir, set))?.trials ?? [], ruled).map((t) => ({ ...t, set })),
    ),
  );
  const files = path.join(runDir, "frozen", step, "files");
  const before = await runTrials(files, trials, path.join(dir, ".trials-kept"));
  let now = before;
  if (list.length > 0) {
    const at = path.join(dir, ".cleaned");
    fs.rmSync(at, { recursive: true, force: true, maxRetries: 3 });
    const texts = listFiles(files).map((rel) => ({
      path: rel,
      text: readText(path.join(files, rel)),
    }));
    for (const f of cleaned(texts, list)) writeText(path.join(at, f.path), f.text);
    const other = JSON.parse(JSON.stringify(trials), (_, v) =>
      typeof v === "string" ? replaced(v, list) : v,
    );
    now = await runTrials(at, other, path.join(dir, ".trials-kept"));
    fs.rmSync(at, { recursive: true, force: true, maxRetries: 3 });
  }
  const failed = trials.filter((t) => !now[t.id].pass && !inOtherWords(t, now[t.id].said));
  writeJson(out, {
    for: listHash(list),
    of: trials.length,
    lost: failed.filter((t) => before[t.id].pass).map((t) => t.stdin.join(" / ") || t.command),
    faults: byTurns(failed).map(({ id, set, command, stdin, expect }) => ({
      id,
      set,
      command,
      stdin,
      expect,
      gives: now[id].output,
    })),
    failed: failed.length,
  });
}
/** Whether only the words differ: every figure that must come out stands there. That is no fault to name. */
const inOtherWords = ({ expect }, said) => {
  const there = new Set(numbersIn(said));
  return expect.every(
    ({ what, value }) =>
      says(said, value, what) ||
      (numbersIn(value).length > 1 && numbersIn(value).every((n) => there.has(n))),
  );
};
/** Some of the failed tests, of every kind in turn. */
function byTurns(failed) {
  const kinds = KINDS.map((kind) => failed.filter((t) => (t.hard ?? "plain") === kind));
  const longest = Math.max(...kinds.map((k) => k.length));
  return Array.from({ length: longest }, (_, i) => kinds.flatMap((k) => k[i] ?? []))
    .flat()
    .slice(0, MOST_FAULTS);
}
/** What the check command found out for exactly this list; null when it has not run on it. */
export function tried(out, list) {
  const found = readJson(out);
  return found?.for === listHash(list) ? found : null;
}

// ---------------------------------------------------------------- the page

const line = (text) => {
  const one = text.replace(/\s*\n\s*/g, " / ").trim();
  return one.length > LONGEST ? `${one.slice(0, LONGEST)}…` : one;
};
const SQUEEZED = {
  en: NO_SQUEEZING,
  zh: "删空行、把几条语句挤到一行都不会变短，只会更难读。",
};
const TEXT = {
  en: {
    from: (own) =>
      `This Skill comes from ${own ? "a task of the user's" : "a practice task like one of the user's"}. \`example/\` holds the request, the confirmed result and some of its tests, with the rules and figures of that task. Look it through before this Agent is given to anybody else. It can be deleted at any time.`,
    use: "Take over only what is in `example/files/`. `request.md`, `answer.md` and `tests.json` are there to be read; they belong in no delivery. Keep only what the new task needs and delete the rest: where the user wants it short, the result is no longer than his task needs, however long the example is.",
    room: ({ words, characters: n, lines }) =>
      words
        ? `The user set a limit: ${words.map((w) => `“${w}”`).join(", ")}. It holds for the new program as well, unless its task sets another.${n ? ` It means ordinary lines, so about ${n} characters in all, white space not counted. ${SQUEEZED.en}` : ""}`
        : `The user wants his programs short: for a task of this size, ${n} characters are the most, white space not counted; that is roughly ${lines} ordinary lines. ${SQUEEZED.en} Make it short by leaving out what the new task does not need. But leaving out something it does need is worse than being a little longer.`,
    faults: "What the example still gets wrong",
    some: ({ failed, of, shown }) =>
      `Of ${of} test inputs of the old task ${failed} still come out wrong${shown < failed ? `; ${shown} of them stand here` : ""}. Mend these first and do not copy them. The right answers follow the old rules.`,
    none: ({ of }) =>
      `All ${of} test inputs of the old task come out right. Other wordings can still fail.`,
    fault: ({ input, right, gives }) =>
      `- Input: “${input}”. Right: ${right}. The example gives: “${gives}”`,
  },
  zh: {
    from: (own) =>
      `这个 Skill 来自${own ? "用户的一个任务" : "一道与用户任务同类的练习题"}。\`example/\` 里有当时的要求、确认过的结果和一部分试题，带着那个任务的规则和数字。把这个 Agent 交给别人之前，请先看一遍。随时可以删除。`,
    use: "只把 `example/files/` 里的文件拿来用。`request.md`、`answer.md` 和 `tests.json` 只供阅读，不要放进交付物。只留下新任务用得到的部分，其余删掉：用户要求简短时，不管示例有多长，结果都不超过他的任务所需。",
    room: ({ words, characters: n, lines }) =>
      words
        ? `用户定过上限：${words.map((w) => `「${w}」`).join("、")}。除非新任务另有规定，新程序也要遵守。${n ? `这里说的是平常写法的行，总共约 ${n} 个字符，不计空白。${SQUEEZED.zh}` : ""}`
        : `用户要求程序简短：同样大小的任务，最多 ${n} 个字符，不计空白，大约相当于平常写法的 ${lines} 行。${SQUEEZED.zh}要短，就去掉新任务用不到的部分；但宁可稍长一点，也不要漏掉它需要的功能。`,
    faults: "示例仍然做错的地方",
    some: ({ failed, of, shown }) =>
      `原任务的 ${of} 道试题里，还有 ${failed} 道做错${shown < failed ? `，这里列出 ${shown} 道` : ""}。先改好这些，不要照抄。正确答案按原任务的规则算。`,
    none: ({ of }) => `原任务的 ${of} 道试题全部做对。换一种说法仍可能出错。`,
    fault: ({ input, right, gives }) =>
      `- 输入：「${input}」。正确：${right}。示例给出：「${gives}」`,
  },
};

/** The page of the Skill: where it comes from, what its author wrote, what is still wrong. */
export function pageOf(lang, { text, own, tests, room }) {
  const t = TEXT[lang];
  const { faults, failed, of } = tests;
  const rows = faults.map(({ command, stdin, expect, gives }) =>
    t.fault({
      input: line(stdin.join("\n") || command),
      right: expect.map(({ what, value }) => `${what} ${value}`).join(", "),
      gives: line(gives),
    }),
  );
  return [
    t.from(own),
    t.use,
    ...(room ? [t.room(room)] : []),
    text,
    `## ${t.faults}`,
    failed > 0 ? t.some({ failed, of, shown: rows.length }) : t.none({ of }),
    ...(rows.length > 0 ? [rows.join("\n")] : []),
  ].join("\n\n");
}
