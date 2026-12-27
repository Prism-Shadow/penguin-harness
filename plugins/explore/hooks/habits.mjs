// The user's habits and taste, in the Agent's Memory: `memory/user/habits.md`, one line each with
// the messages it comes from. The user reads, edits and deletes them there like any other memory.
import path from "node:path";
import { readText, writeText } from "./files.mjs";

const MAX_HABITS = 30;
// The Agent is shown only the index. It names no habit, so what the user takes out of the file is
// gone, and asks for the file to be read, since a mere mention of it was passed over.
const INDEX_LINE =
  "- [Working habits](habits.md) — read this before your first answer: how this user wants answers and work done";
const HEAD = (today) => `---
name: habits
description: How the user likes things done: habits and taste seen more than once, each with where it was seen.
updated_at: ${today}
---

Kept by exploration mode; the user may change or delete any line. What the user says now counts more than a line here.
`;

/** What a user would not want written down, whatever they said. Caught here by its words only. */
const SENSITIVE =
  /pass(word|phrase)|passwd|\bapi[ _-]?key|secret|credential|private key|\btoken\b|diagnos|disease|illness|pregnan|depress|medicat|disabilit|religio|church|politic|\bvot(e|es|ing)\b|sexual|salary|\bdebt\b|密码|口令|密钥|令牌|疾病|患病|怀孕|抑郁|用药|残疾|宗教|政治|投票|党员|性取向|工资|负债/i;
/** The words of a standing instruction, which counts from one message. */
const STANDING =
  /\b(always|never|from now on|every time|in future|as a rule|remember)\b|以后|今后|每次|总是|一律|永远|始终|记住|从现在起|不要再|别再/i;

const files = (agentState) => {
  const dir = path.join(agentState, "memory", "user");
  return { habits: path.join(dir, "habits.md"), index: path.join(dir, "MEMORY.md") };
};

/** Whether the Agent keeps a Memory at all. */
export const memoryOff = (agentState) =>
  /^memory:[ \t]*\n(?:[ \t]+.*\n)*?[ \t]+enabled:[ \t]*false/m.test(
    readText(path.join(agentState, "system_config.yaml")) ?? "",
  );

export const habitsOf = (agentState) =>
  (readText(files(agentState).habits) ?? "").split("\n").filter((line) => line.startsWith("- "));

function save(agentState, lines, today) {
  const { habits, index } = files(agentState);
  writeText(habits, `${HEAD(today)}\n${lines.join("\n")}${lines.length > 0 ? "\n" : ""}`);
  const listed = readText(index) ?? "";
  if (!listed.includes("(habits.md)")) {
    writeText(index, `${listed.trimEnd()}${listed.trim() ? "\n" : ""}${INDEX_LINE}\n`);
  }
}

/**
 * Keeps one habit. `from` are the user's messages it was seen in: two of them, or one that says
 * it as a rule. Answers what became of it: "kept", or "once" when one more sign is needed.
 */
export function keepHabit({ agentState, text, from, session, today }) {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line || line.length > 200)
    throw new Error("say the habit in one sentence of up to 200 characters");
  if (SENSITIVE.test(line))
    throw new Error("that is not for the Memory: it is too personal or a secret");
  if (from.length === 0)
    throw new Error("name the user's messages it was seen in, as --from m3,m9");
  if (from.length < 2 && !STANDING.test(from[0].text)) return "once";
  const lines = habitsOf(agentState);
  if (lines.length >= MAX_HABITS)
    throw new Error("there are enough: drop one that matters less first");
  const seen = from.map((m) => `${m.id} ${m.at.slice(0, 10)}`).join(", ");
  save(agentState, [...lines, `- ${line} (seen in ${session}: ${seen})`], today);
  return "kept";
}

/** Takes out the `n`-th habit (1-based) and answers its line. */
export function dropHabit(agentState, n, today) {
  const lines = habitsOf(agentState);
  const [gone] = lines.splice(n - 1, 1);
  if (n < 1 || gone === undefined) throw new Error(`there is no habit ${n}`);
  save(agentState, lines, today);
  return gone;
}
