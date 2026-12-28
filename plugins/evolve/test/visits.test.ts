import { describe, expect, it } from "vitest";
import { visits } from "../hooks/visits.mjs";

const HOME = { at: "/home/u", name: "bot.py", apart: true };
const COPY = { at: "/run/copy", name: "src/bot.py" };
const KEPT = "/home/u/.penguin/data/agents/a/skills/barber/example/files/bot.py";

describe("whether a command read a file where it lies", () => {
  it.each([
    ["its path", HOME, "cat /home/u/bot.py"],
    ["its path in quotes, after another command", HOME, 'ls /tmp; sed -n 1,9p "/home/u/bot.py"'],
    ["its name in its folder", HOME, "cd /home/u && head bot.py"],
    ["a folder that is handed on whole", HOME, "grep -rn Bot /home/u"],
    ["all files of a kind", HOME, "cat /home/u/*.py"],
    ["a copy of the folder", HOME, "cp -r /home/u/ mine"],
    ["its path from where he started", COPY, "cat src/bot.py"],
    ["its name one folder further in", COPY, "cd /run/copy/src; cat bot.py"],
  ])("is so with %s", (_, place, command) => {
    expect(visits([command], place)).toBe(true);
  });

  it("is so where the folder is an argument of its own", () => {
    expect(visits(["head bot.py", "/home/u"], HOME)).toBe(true);
  });

  it.each([
    ["the same name in the Agent's folder below it", HOME, `cat ${KEPT}`],
    ["that folder handed on whole", HOME, `cp -r ${KEPT.replace("/bot.py", "")} mine`],
    ["a list of the folder before his own file", HOME, "ls /home/u; cat /job/skill/bot.py"],
    ["a list that is cut short", HOME, "ls /home/u | head -5"],
    ["a folder whose name only begins the same", HOME, "cat /home/u2/bot.py"],
    ["a longer name", HOME, "cat /home/u/bot.pyc"],
    ["a file of his own", COPY, "cd /job && cat src/bot.py"],
    ["the kept one, from where he started", COPY, "cat skill/example/files/src/bot.py"],
  ])("is not so with %s", (_, place, command) => {
    expect(visits([command], place)).toBe(false);
  });
});
