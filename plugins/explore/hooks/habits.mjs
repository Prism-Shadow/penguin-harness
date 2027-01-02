// The user's habits and taste, in the Agent's Memory: one memory a habit, `memory/user/habit-<n>.md`.
// Its line in the index is the habit itself, since the index is all that a conversation starts with:
// a line that only pointed to a file with the habits was passed over half of the time. The user
// reads, edits and deletes them there like any other memory; deleting one takes its line along.
import fs from "node:fs";
import path from "node:path";
import { readText, writeText } from "./files.mjs";

const MAX_HABITS = 30;
const RULE_CHARS = 160;
const WHEN_CHARS = 60;

/** What a user would not want written down, whatever they said. Caught here by its words only. */
const SENSITIVE =
  /pass(word|phrase)|passwd|\bapi[ _-]?key|secret|credential|private key|\btoken\b|diagnos|disease|illness|pregnan|depress|medicat|disabilit|religio|church|politic|\bvot(e|es|ing)\b|sexual|salary|\bdebt\b|密码|口令|密钥|令牌|疾病|患病|怀孕|抑郁|用药|残疾|宗教|政治|投票|党员|性取向|工资|负债/i;
/** The words of a standing instruction, which counts from one message. */
const STANDING =
  /\b(always|never|from now on|every time|in future|as a rule|remember)\b|以后|今后|每次|总是|一律|永远|始终|记住|从现在起|不要再|别再/i;
/** Scripts other than Latin, in which a habit has to be written when its messages are. */
const SCRIPTS = [
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu,
  /\p{Script=Hangul}/gu,
  /\p{Script=Cyrillic}/gu,
  /\p{Script=Arabic}/gu,
  /\p{Script=Devanagari}/gu,
  /\p{Script=Thai}/gu,
];

const memoryDir = (agentState) => path.join(agentState, "memory", "user");
const fileOf = (n) => `habit-${n}.md`;

/** Whether the Agent keeps a Memory at all. */
export const memoryOff = (agentState) =>
  /^memory:[ \t]*\n(?:[ \t]+.*\n)*?[ \t]+enabled:[ \t]*false/m.test(
    readText(path.join(agentState, "system_config.yaml")) ?? "",
  );

/** The habits kept, `{ n, text }`, by number. */
export function habitsOf(agentState) {
  const dir = memoryDir(agentState);
  const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  return names
    .flatMap((name) => /^habit-(\d+)\.md$/.exec(name)?.[1] ?? [])
    .map((n) => {
      const text = readText(path.join(dir, fileOf(n))) ?? "";
      return { n: Number(n), text: /^description:[ \t]*(.*)$/m.exec(text)?.[1].trim() ?? "" };
    })
    .sort((a, b) => a.n - b.n);
}

/** Whether `text` is in the script most of the user's own words are in. */
function inTheirScript(text, messages) {
  const said = messages.map((m) => m.text).join("\n");
  const count = (re, s) => s.match(re)?.length ?? 0;
  // A word of Latin script is as long as about four characters of the others.
  const latin = count(/\p{Script=Latin}/gu, said) / 4;
  const theirs = SCRIPTS.find((re) => count(re, said) > latin);
  return !theirs || count(theirs, text) > 0;
}

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/**
 * Keeps one habit: `rule`, what the Agent is to do, and `when`, for which requests. `from` are the
 * user's messages it was seen in: two of them, or one that says it as a rule. Answers its text, or
 * null when one more sign is needed.
 */
export function keepHabit({ agentState, rule, when, from, session, today }) {
  const what = oneLine(rule).replace(/[.。]$/, "");
  const where = oneLine(when).replace(/[:：,，.。]$/, "");
  if (!what || what.length > RULE_CHARS)
    throw new Error(`say what to do in one sentence of up to ${RULE_CHARS} characters`);
  if (!where || where.length > WHEN_CHARS)
    throw new Error(
      `say with --when for which requests it holds, in up to ${WHEN_CHARS} characters`,
    );
  if (SENSITIVE.test(`${where} ${what}`))
    throw new Error("that is not for the Memory: it is too personal or a secret");
  if (from.length === 0)
    throw new Error("name the user's messages it was seen in, as --from m3,m9");
  if (!inTheirScript(what, from) || !inTheirScript(where, from))
    throw new Error("write the habit and --when in the language the user writes in");
  if (from.length < 2 && !STANDING.test(from[0].text)) return null;

  const kept = habitsOf(agentState);
  const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(where + what);
  const text = `${where}${wide ? "：" : ": "}${what}`;
  if (kept.some((habit) => habit.text === text)) throw new Error("it is kept already");
  if (kept.length >= MAX_HABITS)
    throw new Error("there are enough: drop one that matters less first");

  const dir = memoryDir(agentState);
  const seen = from.map((m) => `${m.id} ${m.at.slice(0, 10)}`).join(", ");
  fs.mkdirSync(dir, { recursive: true });
  // The agent may keep two at once, so a number is taken by making its file.
  for (let n = (kept.at(-1)?.n ?? 0) + 1; ; n += 1) {
    try {
      const head = `---\nname: habit-${n}\ndescription: ${text}\nupdated_at: ${today}\n---\n`;
      fs.writeFileSync(path.join(dir, fileOf(n)), `${head}\n${text}\n\n- ${session}: ${seen}\n`, {
        flag: "wx",
      });
      const index = path.join(dir, "MEMORY.md");
      const before = readText(index) ?? "";
      const title = where.replace(/[[\]]/g, "");
      fs.appendFileSync(
        index,
        `${before && !before.endsWith("\n") ? "\n" : ""}- [${title}](${fileOf(n)}) — ${what}\n`,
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
