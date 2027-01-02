// What a look changed in the way the Agent works: hook packages the background agent wrote, how
// often it looks, and the habits it kept. Read off the disk and the look's own Trace, so that the
// line the user gets says what happened and not what the agent says of it.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readTrace, traceFiles } from "./conversation.mjs";
import { readJson, readText, writeJson } from "./files.mjs";
import { habitsOf } from "./habits.mjs";
import { KEPT } from "./looks.mjs";

export const hooksDir = (agentState) => path.join(agentState, "hooks");
const settingsFile = (agentState) => path.join(agentState, "explore.json");

/** After how many messages of the user to look back, besides after a compaction; 0 = not at all. */
export function everyRounds(agentState) {
  const n = readJson(settingsFile(agentState))?.every_rounds;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function setEveryRounds(agentState, n) {
  const settings = readJson(settingsFile(agentState)) ?? {};
  writeJson(settingsFile(agentState), { ...settings, every_rounds: n });
}

/** Each hook package with a hash of its files. */
export function hooksNow(agentState) {
  const root = hooksDir(agentState);
  if (!fs.existsSync(root)) return {};
  const files = fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));
  const packages = {};
  for (const file of files.sort()) {
    const name = file.split(path.sep)[0];
    packages[name] ??= createHash("sha256");
    packages[name].update(`${file}\0${readText(path.join(root, file)) ?? ""}\0`);
  }
  return Object.fromEntries(
    Object.entries(packages).map(([name, hash]) => [name, hash.digest("hex")]),
  );
}

/** The hook packages the look's own Session wrote to. */
function writtenBy(agentDir, sessionId) {
  const root = hooksDir(path.join(agentDir, "agent_state"));
  const names = traceFiles(agentDir, sessionId)
    .flatMap(readTrace)
    .filter((r) => ["write_file", "edit_file"].includes(r.payload?.name))
    .map((r) => {
      try {
        return path.relative(root, JSON.parse(r.payload.arguments).file_path);
      } catch {
        return "..";
      }
    })
    .filter((file) => !file.startsWith("..") && !path.isAbsolute(file));
  return new Set(names.map((file) => file.split(path.sep)[0]));
}

/**
 * What changed since `look` (look.json) began, as the harness hands it to the page, which words it
 * in the user's language: `hooks_changed`, what each changed hook does, one a line,
 * `every_rounds` with the number it was before, and `remembered`, the habits it kept that are still
 * there, one a line. Empty when nothing changed. `dir` is the folder of the look.
 */
export function changesOf(look, dir, agentDir, sessionId) {
  const now = hooksNow(look.agentState);
  const hooks = [...writtenBy(agentDir, sessionId)]
    .filter((name) => now[name] !== look.hooks[name])
    .map((name) => {
      const says = readJson(path.join(hooksDir(look.agentState), name, "hooks.json"))?.description;
      return typeof says === "string" && says.trim() ? says.replace(/\s+/g, " ").trim() : name;
    });
  const every = everyRounds(look.agentState);
  const there = new Set(habitsOf(look.agentState).map((habit) => habit.text));
  const remembered = [...new Set((readText(path.join(dir, KEPT)) ?? "").split("\n"))].filter(
    (text) => text && there.has(text),
  );
  return {
    ...(remembered.length > 0 ? { remembered: remembered.join("\n") } : {}),
    ...(hooks.length > 0 ? { hooks_changed: hooks.join("\n") } : {}),
    ...(every !== look.every ? { every_rounds: every, every_rounds_before: look.every } : {}),
  };
}
