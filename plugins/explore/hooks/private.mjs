// What must not leave this machine in a search. A search goes to a third party, so its words are
// checked against what names the user and their work, and against what they wrote. The check knows
// names it can read off this machine; one that only the conversation mentions it cannot tell from
// a public one, and leaves that to the background agent's instructions.
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { readJson } from "./files.mjs";

/** Words of paths and addresses that say nothing about anybody. */
const COMMON = new Set(
  "agent agents app apps bin build code com data default default_agent default_project demo dev develop doc docs documents desktop downloads example git github gitlab gmail home hotmail http https lib local main master mnt net opt org origin outlook packages private project projects public repo repos root scratchpad server src ssh temp test tests tmp user users usr var web work workspace workspaces www".split(
    " ",
  ),
);

const git = (cwd, ...args) => {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 5000 });
  return run.status === 0 ? run.stdout.trim() : "";
};

/** The names of the user, the machine, the Workspace and its repository. */
export function privateWords(workspace) {
  const account = [os.userInfo().username, os.hostname(), path.basename(os.homedir())];
  const here = workspace ? workspace.split(/[\\/]+/) : [];
  const project = workspace ? (readJson(path.join(workspace, "package.json"))?.name ?? "") : "";
  const mine = workspace
    ? [
        git(workspace, "config", "user.name"),
        ...git(workspace, "config", "user.email").split("@"),
        ...git(workspace, "remote", "get-url", "origin").split(/[/:@]+/),
      ]
    : [];
  const ids = [process.env.PENGUIN_PROJECT_ID, process.env.PENGUIN_AGENT_ID];
  const whole = [...account, ...here, ...String(project).split("/"), ...mine, ...ids];
  // A person's name is private in its parts too.
  const parts = git(workspace || os.homedir(), "config", "user.name").split(/\s+/);
  return [
    ...new Set(
      [...whole, ...parts]
        .map((w) => (w ?? "").toLowerCase().replace(/\.(git|com|org|net|local)$/, ""))
        .filter((w) => w.length >= 3 && !COMMON.has(w) && !/^\d+$/.test(w)),
    ),
  ];
}

const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Runs of words taken over from the user's own sentences, or null. */
function copied(query, texts) {
  const asked = words(query);
  const said = texts.map((text) => ` ${words(text).join(" ")} `);
  for (let i = 0; i + 6 <= asked.length; i += 1) {
    const run = asked.slice(i, i + 6).join(" ");
    if (said.some((text) => text.includes(` ${run} `))) return run;
  }
  // Chinese and Japanese have no spaces: a run of characters stands for a run of words.
  const squeezed = texts.map((text) => text.replace(/\s+/g, ""));
  for (const run of query.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{12,}/gu) ??
    []) {
    for (let i = 0; i + 12 <= run.length; i += 1) {
      if (squeezed.some((text) => text.includes(run.slice(i, i + 12)))) return run.slice(i, i + 12);
    }
  }
  return null;
}

/** Why `query` may not go out, or null. `names` are the private words, `texts` the user's messages. */
export function refusal(query, names, texts) {
  if (query.length > 160 || words(query).length > 16) return "it is too long: use a few words";
  // The end of a mail domain has letters: `name@1.2.3` is a version.
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(query)) return "it has an e-mail address";
  if (/(^|[\s"'(])[~.]{0,2}[\\/][\w.-]+[\\/]|\b[a-z]:\\/i.test(query)) return "it has a path";
  if (/[{};=<>$`|]|\w\(|=>|::/.test(query)) return "it has code: describe it in words";
  if (/\d{6,}|\b[\da-f]{12,}\b/i.test(query)) return "it has a long number or an id";
  const named = names.find((name) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "iu").test(query),
  );
  if (named) return `it names the user or their work (${named})`;
  const run = copied(query, texts);
  return run ? `it repeats what the user wrote (“${run}”)` : null;
}
