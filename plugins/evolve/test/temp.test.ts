import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { borrowed } from "../hooks/temp.mjs";
import { BETTER, SLOW, TASK, onStage, prop, stage } from "./play";

vi.setConfig(SLOW);

interface Call {
  name?: string;
  args: object;
}
const sh = (cmd: string, workdir?: string): Call => ({
  args: { cmd, ...(workdir ? { workdir } : {}) },
});
const readFile = (file_path: string): Call => ({ name: "read_file", args: { file_path } });

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
/** Two subagents of a run and what they did, in this order; whether the work of `him` is his own. */
function hisOwn(...calls: ["him" | "other" | "stranger", Call][]) {
  const agent_dir = fs.mkdtempSync(path.join(os.tmpdir(), "evolve-temp-"));
  made.push(agent_dir);
  fs.mkdirSync(path.join(agent_dir, "traces/2026-12-28"), { recursive: true });
  calls.forEach(([who, { name = "exec_command", args }], i) => {
    const payload = {
      type: "tool_call",
      tool_call_id: `c${i}`,
      name,
      arguments: JSON.stringify(args),
    };
    const timestamp = new Date(Date.UTC(2026, 11, 28, 10, 0, i)).toISOString();
    fs.appendFileSync(
      path.join(agent_dir, "traces/2026-12-28", `${who}_001.jsonl`),
      `${JSON.stringify({ timestamp, type: "model_msg", payload })}\n`,
    );
  });
  const run = {
    agent_dir,
    workspace: "/home/u/work",
    jobs: [{ session: "him" }, { session: "other" }],
  };
  return !borrowed(run, run.jobs[0]);
}
const LEFT: ["other", Call] = ["other", sh("cat > /tmp/check.py <<'EOF'\nprint(1)\nEOF")];

describe("a file another subagent of the run left in the temporary folder", () => {
  it.each([
    ["reads it", readFile("/tmp/check.py")],
    ["shows it with a command", sh("sed -n 1,20p /tmp/check.py")],
    ["runs it on his own program", sh("python3 bot.py && python3 /tmp/check.py")],
    ["goes there and runs it", sh("cd /tmp && python3 check.py")],
    ["runs it with that folder to work in", sh("python3 check.py", "/tmp")],
    ["reads all there is of its kind", sh("cat /tmp/*.py")],
    ["runs it by a name for its path", sh("for f in /tmp/a.py /tmp/check.py; do python3 $f; done")],
    ["changes it", { name: "edit_file", args: { file_path: "/tmp/check.py", old_string: "1" } }],
    ["feeds it to his own program", sh("python3 bot.py < /tmp/check.py")],
    ["opens it in a script", sh(`python3 - <<'EOF'\nprint(open("/tmp/check.py").read())\nEOF`)],
    ["makes it his own first", sh("cp /tmp/check.py mine.py && python3 mine.py")],
  ])("costs the work of one who %s", (_, call) => {
    expect(hisOwn(LEFT, ["him", call])).toBe(false);
  });

  it.each([
    ["copied it there", [sh("cp files/check.py /tmp/")]],
    [
      "let a script of his write it",
      [
        {
          name: "write_file",
          args: { file_path: "gen.py", content: `open("/tmp/check.py", "w")` },
        },
        sh("python3 gen.py"),
      ],
    ],
  ])("costs the work of one who runs it when the other %s", (_, left) => {
    const theirs = left.map((c): ["other", Call] => ["other", c]);
    expect(hisOwn(...theirs, ["him", sh("python3 /tmp/check.py")])).toBe(false);
  });

  it("costs it also when he writes a file of that name afterwards", () => {
    const write = sh("cat > /tmp/check.py <<'EOF'\nprint(2)\nEOF");
    expect(hisOwn(LEFT, ["him", readFile("/tmp/check.py")], ["him", write])).toBe(false);
  });

  it.each([
    ["a list of the folder", [sh("ls -la /tmp /tmp/*.py")]],
    ["a look whether it is there", [sh("[ -f /tmp/check.py ] && echo there; ls /tmp | head -5")]],
    ["a search for the folder's name in his own files", [sh("grep -rnE '(/tmp/|/home/)' .")]],
    ["a file of another kind", [sh("cat /tmp/*.txt")]],
    ["a longer name", [sh("cat /tmp/check.pyc")]],
    [
      "one of the same name he wrote himself",
      [
        sh("cat > /tmp/check.py <<'EOF'\nprint(2)\nEOF\npython3 /tmp/check.py"),
        readFile("/tmp/check.py"),
      ],
    ],
    ["one he copied there", [sh("cp bot.py /tmp/check.py"), sh("python3 /tmp/check.py")]],
    [
      "one a program of his wrote",
      [
        sh(`python3 - <<'EOF'\np = "/tmp/check.py"\nopen(p, "w").write("1")\nEOF`),
        readFile("/tmp/check.py"),
      ],
    ],
    ["one he put there by a name", [sh("T=/tmp/check.py; echo 1 > $T; python3 $T")]],
    [
      "one he wrote with the tool",
      [{ name: "write_file", args: { file_path: "/tmp/check.py" } }, sh("python3 /tmp/check.py")],
    ],
    [
      "one he copied into the folder",
      [sh("cp files/check.py /tmp/ && cd /tmp && python3 check.py")],
    ],
    [
      "one he named in a loop",
      [sh("for v in check a; do echo 1 > /tmp/$v.py; done; cat /tmp/check.py")],
    ],
    [
      "one a script he wrote with the tool made",
      [
        {
          name: "write_file",
          args: { file_path: "gen.py", content: `open("/tmp/check.py", "w")` },
        },
        sh("python3 gen.py; cat /tmp/check.py"),
      ],
    ],
    [
      "one his program was given to write",
      [sh("python3 gen.py /tmp/check.py"), sh("cat /tmp/check.py")],
    ],
    ["what he unpacked there", [sh("tar xf mine.tar -C /tmp && python3 /tmp/check.py")]],
    [
      "words about it",
      [
        sh("echo 'not opening /tmp/check.py'"),
        sh("cat > notes.md <<'EOF'\nI left /tmp/check.py alone\nEOF"),
        { name: "write_file", args: { file_path: "notes.md", content: "not /tmp/check.py" } },
      ],
    ],
    ["one he wrote from within it", [sh("cd /tmp && echo 1 > check.py && python3 check.py")]],
  ])("costs nothing for %s", (_, calls) => {
    expect(hisOwn(LEFT, ...calls.map((c): ["him", Call] => ["him", c]))).toBe(true);
  });

  it("costs nothing in a folder both have put something into, or for going to the folder for all", () => {
    const folder: ["other", Call] = [
      "other",
      sh("mkdir -p /tmp/t && cp bot.py /tmp/t && cp bot.py /tmp/"),
    ];
    const his = [
      sh("cp mine.py /tmp/ && cd /tmp && python3 mine.py"),
      sh("cp -r files /tmp/t && python3 /tmp/t/bot.py"),
      sh("cd /tmp && echo 1 > a.py && python3 a.py"),
      sh("TMPDIR=/tmp python3 files/bot.py"),
    ];
    expect(hisOwn(folder, ...his.map((c): ["him", Call] => ["him", c]))).toBe(true);
  });

  it("costs nothing when nobody of the run wrote it, or only later", () => {
    const read: ["him", Call] = ["him", readFile("/tmp/check.py")];
    expect(hisOwn(["stranger", LEFT[1]], read)).toBe(true);
    expect(hisOwn(read, LEFT)).toBe(true);
  });
});

describe("a run in which that happens", () => {
  onStage();

  it("has the work done over by somebody else, and goes on to its end", () => {
    const chat = stage.session();
    const by: string[] = [];
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir, task }) => {
        if (kind !== "work" || task === 0 || by.length > 1) return;
        const { session } = [...chat.working.values()].find((w) => w.dir === dir)!;
        const call =
          by.length === 0
            ? sh("cp notes.md /tmp/evolve-notes.md")
            : readFile("/tmp/evolve-notes.md");
        chat.childCalls(session, { name: "exec_command", ...call });
        by.push(session);
      },
    });
    const thrown = chat.current().jobs.filter((j: { state: string }) => j.state === "void");
    expect(thrown).toMatchObject([
      { session: by[1], why: "used what another one had left in /tmp" },
    ]);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("takes the work of the second one, with a note, so that a mistaken finding ends no run", () => {
    const chat = stage.session();
    const done = new Set<string>();
    let left = false;
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        const { session } = [...chat.working.values()].find((w) => w.dir === dir)!;
        if (kind !== "work" || done.has(session)) return;
        done.add(session);
        const call = left
          ? readFile("/tmp/evolve-notes.md")
          : sh("cp notes.md /tmp/evolve-notes.md");
        left = true;
        chat.childCalls(session, { name: "exec_command", ...call });
      },
    });
    const jobs = chat.current().jobs.filter((j: { borrowed?: string }) => j.borrowed);
    expect(jobs.some((j: { state: string }) => j.state === "void")).toBe(true);
    expect(jobs.some((j: { state: string }) => j.state === "done")).toBe(true);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("does not start with an invitation: every message to a subagent keeps him out of it", () => {
    const told = new Map<string, boolean>();
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, brief }) => void told.set(kind, /in `\/tmp`|to `\/tmp`/.test(brief)),
    });
    expect(told.size).toBeGreaterThan(5);
    expect([...told].filter(([, said]) => !said)).toEqual([]);
  });
});
