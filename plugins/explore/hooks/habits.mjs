// The user's habits and taste, in the Agent's Memory: one memory a habit, `memory/user/habit-<n>.md`.
// Its line in the index is the habit itself, since the index is all that a conversation starts with:
// a line that only pointed to a file with the habits was passed over half of the time. The line also
// says what the habit is not for: without that, models use it for requests next to it. The user
// reads, edits and deletes them there like any other memory; deleting one takes its line along.
import fs from "node:fs";
import path from "node:path";
import { readText, writeText } from "./files.mjs";
import { inTheirScript } from "./script.mjs";

const MAX_HABITS = 30;
const RULE_CHARS = 160;
const WHEN_CHARS = 60;
const NOT_CHARS = 100;

/** What a user would not want written down, whatever they said. Caught here by its words only. */
const SENSITIVE =
  /pass(word|phrase)|passwd|\bapi[ _-]?key|secret|credential|private key|\btoken\b|diagnos|disease|illness|pregnan|depress|medicat|disabilit|religio|church|politic|\bvot(e|es|ing)\b|sexual|salary|\bdebt\b|密码|口令|密钥|令牌|疾病|患病|怀孕|抑郁|用药|残疾|宗教|政治|投票|党员|性取向|工资|负债/i;
/** The words of a standing instruction, which counts from one message. */
const STANDING =
  /\b(always|never|from now on|every time|in future|as a rule|remember)\b|以后|今后|每次|总是|一律|永远|始终|记住|从现在起|不要再|别再/i;
const memoryDir = (agentState) => path.join(agentState, "memory", "user");
const fileOf = (n) => `habit-${n}.md`;

/** Whether the Agent keeps a Memory at all. */
export const memoryOff = (agentState) =>
  /^memory:[ \t]*\n(?:[ \t]+.*\n)*?[ \t]+enabled:[ \t]*false/m.test(
    readText(path.join(agentState, "system_config.yaml")) ?? "",
  );

const CHINESE = /^(?=.*\p{Script=Han})(?!.*[\p{Script=Hiragana}\p{Script=Katakana}])/u;
/** A habit in one line: for which requests, and what to do. */
const inOneLine = (where, what) => `${where}${CHINESE.test(where) ? "：" : ": "}${what}`;

/** The habits kept, `{ n, text }`, by number. */
export function habitsOf(agentState) {
  const dir = memoryDir(agentState);
  const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  return names
    .flatMap((name) => /^habit-(\d+)\.md$/.exec(name)?.[1] ?? [])
    .map((n) => {
      const text = readText(path.join(dir, fileOf(n))) ?? "";
      const field = (name) => new RegExp(`^${name}:[ \\t]*(.*)$`, "m").exec(text)?.[1].trim() ?? "";
      return { n: Number(n), text: inOneLine(field("name"), field("description")) };
    })
    .sort((a, b) => a.n - b.n);
}

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/**
 * Keeps one habit: `rule`, what the Agent is to do, `when`, for which requests, and `not`, the
 * requests near to those that it is not for. `from` are the user's messages it was seen in: two of
 * them, or one that says it as a rule. Answers its text, or null when one more sign is needed.
 */
export function keepHabit({ agentState, rule, when, not, from, session, today }) {
  const where = oneLine(when)
    .replace(/[:：,，.。]$/, "")
    .replace(/^./u, (letter) => letter.toUpperCase());
  // The word "not" is put in below: left to the agent it was missing at times, and the line then
  // asked for the opposite.
  const except = oneLine(not)
    .replace(/[.。]$/, "")
    .replace(/^(?:not )?for:? |^不用于[:：]?|时?(?:都)?不要(?:这样)?(?:做)?$/gi, "");
  const all = oneLine(rule).replace(/[.。]$/, "");
  const what = all.toLowerCase().startsWith(where.toLowerCase())
    ? all.slice(where.length).replace(/^[\s:：,，]+/, "")
    : all;
  if (!what || what.length > RULE_CHARS)
    throw new Error(`say what to do in one sentence of up to ${RULE_CHARS} characters`);
  if (!where || where.length > WHEN_CHARS)
    throw new Error(
      `say with --when for which requests it holds, in up to ${WHEN_CHARS} characters`,
    );
  if (!except || except.length > NOT_CHARS)
    throw new Error(
      `say with --not for which near requests it is not, in up to ${NOT_CHARS} characters`,
    );
  if (SENSITIVE.test(`${where} ${what} ${except}`))
    throw new Error("that is not for the Memory: it is too personal or a secret");
  if (from.length === 0)
    throw new Error("name the user's messages it was seen in, as --from m3,m9");
  if (![what, where, except].every((part) => inTheirScript(part, from)))
    throw new Error("write the habit, --when and --not in the language the user writes in");
  if (from.length < 2 && !STANDING.test(from[0].text)) return null;

  const kept = habitsOf(agentState);
  const text = inOneLine(where, what);
  const then = CHINESE.test(where) ? "；不用于：" : "; not for: ";
  if (kept.some((habit) => habit.text === text)) throw new Error("it is kept already");
  if (kept.length >= MAX_HABITS)
    throw new Error("there are enough: drop one that matters less first");

  const dir = memoryDir(agentState);
  const seen = from.map((m) => `${m.id} ${m.at.slice(0, 10)}`).join(", ");
  fs.mkdirSync(dir, { recursive: true });
  // The agent may keep two at once, so a number is taken by making its file.
  for (let n = (kept.at(-1)?.n ?? 0) + 1; ; n += 1) {
    try {
      const head = `---\nname: ${where}\ndescription: ${what}\nupdated_at: ${today}\n---\n`;
      fs.writeFileSync(
        path.join(dir, fileOf(n)),
        `${head}\n${text}${then}${except}\n\n- ${session}: ${seen}\n`,
        {
          flag: "wx",
        },
      );
      const index = path.join(dir, "MEMORY.md");
      const before = readText(index) ?? "";
      const title = where.replace(/[[\]]/g, "");
      fs.appendFileSync(
        index,
        `${before && !before.endsWith("\n") ? "\n" : ""}- [${title}](${fileOf(n)}) — ${what}${then}${except}\n`,
      );
      return text;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
}

/** Takes out habit number `n` with its line in the index, and answers it. */
export function dropHabit(agentState, n) {
  const gone = habitsOf(agentState).find((habit) => habit.n === n);
  if (!gone) throw new Error(`there is no habit ${n}`);
  const dir = memoryDir(agentState);
  fs.rmSync(path.join(dir, fileOf(n)));
  const index = path.join(dir, "MEMORY.md");
  const lines = (readText(index) ?? "").split("\n");
  writeText(index, lines.filter((line) => !line.includes(`(${fileOf(n)})`)).join("\n"));
  return gone.text;
}
