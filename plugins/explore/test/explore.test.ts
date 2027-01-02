/**
 * Exploration mode's scripts, run as the harness runs them: JSON on stdin, an answer on stdout,
 * and the files of an Agent on disk around them.
 *
 * - A look starts after the conversation was compacted, or after the number of messages that was
 *   set, and only with the mode on. None starts while another look is under way on the Agent, nor
 *   after a Task that was cut off.
 * - What a look found reaches the user as one line, once, and the Agent once, with the next message,
 *   also when another look has started meanwhile.
 * - What a look changed in the Agent's hooks reaches the user as one line too, read off the disk.
 * - A habit takes two messages of the user or a rule they state, and is in their language; the
 *   index every conversation starts with has it whole, and the user is told. Nothing personal is kept.
 * - The look with the web is told what the project is built with, by public names only.
 * - A search that names the user, their work or their words does not go out, and an address of
 *   this machine or its network is not read.
 * - A note has to cite pages that were seen.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worthListing } from "../hooks/releases.mjs";

const HOOKS = path.join(import.meta.dirname, "..", "hooks");
const SESSION = "2026-12-27-10-00-00-abcdef";

let root: string;
let agent: string;
let workspace: string;
let clock: number;

const scratchpad = () => path.join(agent, "scratchpad", SESSION);
const trace = (segment: number) =>
  path.join(agent, "traces", "2026-12-27", `${SESSION}_00${segment}.jsonl`);

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** Appends records to a Trace file, each a second after the last; a new file opens with its meta. */
function record(segment: number, ...payloads: Record<string, unknown>[]): void {
  const lines = payloads.map((payload) => {
    clock += 1000;
    const type = payload.role ? "model_msg" : "event_msg";
    return { type, timestamp: new Date(clock).toISOString(), payload };
  });
  const file = trace(segment);
  if (!fs.existsSync(file)) {
    write(file, "");
    const meta = {
      session_id: SESSION,
      agent_state: path.join(agent, "agent_state"),
      workspace,
    };
    lines.unshift({
      type: "session_meta",
      timestamp: new Date(clock).toISOString(),
      payload: meta,
    });
  }
  fs.appendFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
}

/** One Task: what the user said, and the Agent's answer. */
const task = (segment: number, text: string, end: Record<string, unknown> = {}) =>
  record(
    segment,
    { type: "text", role: "user", text },
    { type: "text", role: "assistant", text: `answer to ${text}` },
    { type: "request_end", status: "completed", ...end },
  );

function run(script: string, input: Record<string, unknown>) {
  const res = spawnSync(process.execPath, [path.join(HOOKS, script)], {
    input: JSON.stringify({ session_id: SESSION, modes: ["explore"], ...input }),
    encoding: "utf8",
  });
  expect(res.stderr).toBe("");
  return res.stdout.trim() ? JSON.parse(res.stdout) : undefined;
}
const stop = (segment: number, input: Record<string, unknown> = {}) =>
  run("stop.mjs", { hook: "stop", trace_path: trace(segment), ...input });
const prompt = () =>
  run("note.mjs", { hook: "user_prompt", scratchpad_dir: scratchpad(), prompt: "go on" });

/** The background agent's command in the folder of look `n`. */
function look(n: number, ...args: string[]) {
  const dir = path.join(scratchpad(), "explore", `look-${n}`);
  const res = spawnSync(process.execPath, [path.join(HOOKS, "look.mjs"), dir, ...args], {
    encoding: "utf8",
    // No server and no `penguin` to search with: what may go out is decided before either.
    env: { ...process.env, PATH: "", PENGUIN_API_URL: "" },
  });
  return { ok: res.status === 0, text: `${res.stdout}${res.stderr}` };
}

/** Pages look `n` has come across. */
const seen = (n: number, ...urls: string[]) =>
  fs.appendFileSync(
    path.join(scratchpad(), "explore", `look-${n}`, "seen.txt"),
    `${urls.join("\n")}\n`,
  );

/** A conversation that was just compacted, with look 1 under way. */
function compacted(...said: string[]): ReturnType<typeof stop> {
  task(1, "first");
  stop(1);
  for (const text of said) task(2, text);
  const answer = stop(2);
  expect(answer.subagent).toBeDefined();
  return answer;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "explore-"));
  agent = path.join(root, "agents", "helper");
  workspace = path.join(root, "acme-billing");
  fs.mkdirSync(path.join(agent, "agent_state"), { recursive: true });
  write(path.join(workspace, "package.json"), JSON.stringify({ name: "@globex/invoice-runner" }));
  clock = Date.now() - 3600_000;
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("when a look starts", () => {
  it("after a compaction, once, with limits on its time and tokens", () => {
    task(1, "first");
    expect(stop(1)).toBeUndefined();
    task(1, "second");
    expect(stop(1)).toBeUndefined();

    task(2, "third");
    const { subagent, decision } = stop(2);
    expect(decision).toBeUndefined();
    expect(subagent.max_seconds).toBeGreaterThan(0);
    expect(subagent.max_tokens).toBeGreaterThan(0);
    // The harness holds it to this command and to its folder and the hooks, without its own scripts.
    const dir = path.join(scratchpad(), "explore", "look-1");
    const hooks = path.join(agent, "agent_state", "hooks");
    expect(subagent.only.write_dirs).toEqual([path.join(dir, "out"), hooks]);
    expect(subagent.only.sealed_dirs).toEqual([HOOKS]);
    // The path as the agent is shown it, with forward slashes on Windows too.
    expect(subagent.only.command).toContain(dir.replaceAll(path.sep, "/"));
    task(2, "fourth");
    expect(stop(2).subagent).toBeUndefined();
  });

  it("after the number of messages the Agent State has set", () => {
    write(path.join(agent, "agent_state", "explore.json"), JSON.stringify({ every_rounds: 2 }));
    task(1, "first");
    expect(stop(1)).toBeUndefined();
    task(1, "second");
    expect(stop(1).subagent).toBeDefined();
  });

  it("not with the mode off, nor after a Task that was cut off", () => {
    task(1, "first");
    stop(1);
    task(2, "second", { status: "failed" });
    expect(stop(2)).toBeUndefined();
    record(2, { type: "abort" });
    expect(stop(2)).toBeUndefined();
    task(2, "third");
    expect(stop(2, { modes: [] })).toBeUndefined();
    expect(stop(2).subagent).toBeDefined();
  });

  it("not while another conversation's look is under way on the Agent", () => {
    task(1, "first");
    stop(1);
    task(2, "second");
    const other = path.join(agent, "scratchpad", "other", "explore");
    write(path.join(other, "state.json"), JSON.stringify({ looks: 1 }));
    write(
      path.join(other, "look-1", "look.json"),
      JSON.stringify({ started: new Date().toISOString() }),
    );
    expect(stop(2)).toBeUndefined();
    // Over there it is done, so here it is due still.
    write(path.join(other, "look-1", "result.json"), JSON.stringify({ headline: "" }));
    expect(stop(2).subagent).toBeDefined();
  });
});

describe("what becomes of a look", () => {
  it("tells the user in one line and gives the Agent the note, each once", () => {
    compacted("which database");
    const page = "https://sqlite.org/wal.html";
    const dir = path.join(scratchpad(), "explore", "look-1");
    seen(1, page);
    write(path.join(dir, "out", "note.md"), `WAL needs a local disk (one source). ${page}`);
    expect(stop(2, { wake: true })).toEqual({ wake_after_s: expect.any(Number) });
    expect(
      look(1, "done", "--headline", "SQLite's WAL needs a local disk", "--note", "note.md").ok,
    ).toBe(true);

    expect(stop(2, { wake: true }).output.notice).toBe("SQLite's WAL needs a local disk");
    expect(stop(2, { wake: true })).toBeUndefined();
    expect(prompt().context).toContain(`WAL needs a local disk (one source). ${page}`);
    expect(prompt()).toBeUndefined();
  });

  it("says nothing when nothing was found", () => {
    compacted("hello");
    expect(look(1, "done").ok).toBe(true);
    expect(stop(2, { wake: true })).toBeUndefined();
    expect(prompt()).toBeUndefined();
  });

  it("refuses a note without a source, or with one that was never seen", () => {
    compacted("which database");
    const dir = path.join(scratchpad(), "explore", "look-1");
    for (const note of ["WAL is fast.", "WAL is fast. https://example.org/made-up"]) {
      write(path.join(dir, "out", "note.md"), note);
      expect(look(1, "done", "--headline", "WAL", "--note", "note.md").ok, note).toBe(false);
    }
  });

  it("takes no note from another folder", () => {
    compacted("which database");
    const page = "https://sqlite.org/wal.html";
    seen(1, page);
    write(path.join(root, "note.md"), `WAL needs a local disk. ${page}`);
    const file = path.join(root, "note.md");
    expect(look(1, "done", "--headline", "WAL", "--note", file).ok).toBe(false);
    expect(look(1, "done", "--headline", "WAL").ok).toBe(false);
  });
});

describe("a note that waits while other looks start", () => {
  const note = (n: number) => `Finding ${n}. https://example.org/page-${n}`;
  /** Look `n` reports a note. */
  const finds = (n: number) => {
    seen(n, `https://example.org/page-${n}`);
    write(path.join(scratchpad(), "explore", `look-${n}`, "out", "note.md"), note(n));
    expect(look(n, "done", "--headline", `Headline ${n}`, "--note", "note.md").ok).toBe(true);
  };
  /** A Task ends, and look `n` starts. */
  const starts = (n: number) => {
    task(1, `message ${n}`);
    const answer = stop(1);
    expect(answer.output.look).toBe(n);
    expect(answer.subagent).toBeDefined();
    return answer;
  };

  beforeEach(() =>
    write(path.join(agent, "agent_state", "explore.json"), JSON.stringify({ every_rounds: 1 })),
  );

  it("reaches the Agent while the next look is under way, and is not given again after it", () => {
    starts(1);
    // The next message is sent before look 1 is done, and look 1 is done during that Task.
    expect(prompt()).toBeUndefined();
    finds(1);
    expect(starts(2).output.notice).toBe("Headline 1");

    expect(prompt().context).toContain(note(1));
    expect(prompt()).toBeUndefined();

    finds(2);
    expect(stop(1, { wake: true }).output.notice).toBe("Headline 2");
    const { context } = prompt();
    expect(context).toContain(note(2));
    expect(context).not.toContain(note(1));
    expect(prompt()).toBeUndefined();
    starts(3);
    expect(prompt()).toBeUndefined();
  });

  it("comes with the others that wait, the oldest first and told apart", () => {
    starts(1);
    finds(1);
    starts(2);
    finds(2);
    starts(3);
    const { context } = prompt();
    const [first, second] = ["Note 1 of 2", "Note 2 of 2"].map((mark) => context.indexOf(mark));
    expect(first).toBeGreaterThan(0);
    expect(context.indexOf(note(1))).toBeGreaterThan(first);
    expect(second).toBeGreaterThan(context.indexOf(note(1)));
    expect(context.indexOf(note(2))).toBeGreaterThan(second);
    expect(context).toContain("the later note counts");
    expect(prompt()).toBeUndefined();
  });

  it.each([
    ["found nothing", () => expect(look(2, "done").ok).toBe(true)],
    [
      "never reported",
      () => {
        const file = path.join(scratchpad(), "explore", "look-2", "look.json");
        const begun = JSON.parse(fs.readFileSync(file, "utf8"));
        write(file, JSON.stringify({ ...begun, started: new Date(0).toISOString() }));
      },
    ],
  ])("is not held up by a look before it that %s", (_, ends) => {
    starts(1);
    finds(1);
    starts(2);
    ends();
    starts(3);
    finds(3);
    const { context } = prompt();
    expect(context).toContain(note(1));
    expect(context).toContain(note(3));
    expect(context).toContain("Note 2 of 2");
    expect(prompt()).toBeUndefined();
  });
});

describe("a change to how the Agent works", () => {
  const CHILD = "2026-12-27-11-00-00-abcdef";
  const hook = (name: string, file: string) => path.join(agent, "agent_state", "hooks", name, file);
  /** The background agent's Session, as its Trace shows what it asked to write. */
  const asked = (...files: string[]) =>
    write(
      path.join(agent, "traces", "2026-12-27", `${CHILD}_001.jsonl`),
      files
        .map((file_path) => ({ name: "write_file", arguments: JSON.stringify({ file_path }) }))
        .map((payload) => `${JSON.stringify({ type: "model_msg", payload })}\n`)
        .join(""),
    );
  /** The event the harness records for the answer that started look 1. */
  const spawned = () =>
    record(2, { type: "hook", hook: "stop", output: { look: 1, session_id: CHILD } });
  const told = () => stop(2, { wake: true })?.output;

  it("is told to the user in one line, once: the hook it wrote, and none it was refused", () => {
    write(hook("theirs", "hooks.json"), "{}");
    compacted("hello");
    spawned();
    const manifest = hook("say-date", "hooks.json");
    asked(manifest, hook("theirs", "hooks.json"), "/elsewhere/file");
    write(manifest, JSON.stringify({ description: "Tells the date" }));
    look(1, "done");
    expect(told()).toEqual({ look: 1, hooks_changed: "Tells the date" });
    expect(told()).toBeUndefined();
  });

  it("does not claim a hook that somebody else wrote meanwhile", () => {
    compacted("hello");
    spawned();
    write(hook("mine", "hooks.json"), "{}");
    look(1, "done");
    expect(told()).toBeUndefined();
  });

  it("tells of what a look changed that was cut off", () => {
    compacted("hello");
    spawned();
    const manifest = hook("say-date", "hooks.json");
    asked(manifest);
    write(manifest, "{}");
    const state = path.join(scratchpad(), "explore", "look-1", "look.json");
    const begun = JSON.parse(fs.readFileSync(state, "utf8"));
    write(state, JSON.stringify({ ...begun, started: new Date(0).toISOString() }));
    expect(told().hooks_changed).toBe("say-date");
  });

  it("sets how often it looks back, and says so", () => {
    compacted("look back after every message");
    expect(look(1, "every", "1").ok).toBe(true);
    look(1, "done");
    expect(told()).toEqual({ look: 1, every_rounds: 1, every_rounds_before: 0 });
    task(2, "more");
    expect(stop(2).subagent).toBeDefined();
  });
});

describe("habits", () => {
  const memory = (file: string) => path.join(agent, "agent_state", "memory", "user", file);
  const text = (file: string) =>
    fs.existsSync(memory(file)) ? fs.readFileSync(memory(file), "utf8") : "";
  const habit = (rule: string, when: string, from: string, not = "code") =>
    look(1, "habit", rule, "--when", when, "--not", not, "--from", from);

  it("puts what was seen in two messages into the index, with when to do it, as a memory of its own", () => {
    compacted("shorter please", "too long again, shorter");
    write(memory("MEMORY.md"), "- [Team](team.md) — who is who");
    expect(habit("Keep it to a few sentences.", "When answering a question", "m3").ok).toBe(true);
    expect(text("habit-1.md")).toBe("");

    expect(habit("Keep it to a few sentences.", "When answering a question", "m3,m5").ok).toBe(
      true,
    );
    expect(text("MEMORY.md").split("\n")).toEqual([
      "- [Team](team.md) — who is who",
      "- [When answering a question](habit-1.md) — Keep it to a few sentences; not for: code",
      "",
    ]);
    expect(text("habit-1.md")).toContain(
      "name: When answering a question\ndescription: Keep it to a few sentences\n",
    );
    expect(text("habit-1.md")).toMatch(/m3 .*m5 /);

    expect(look(1, "drop-habit", "1").ok).toBe(true);
    expect(text("habit-1.md")).toBe("");
    expect(text("MEMORY.md")).toBe("- [Team](team.md) — who is who\n");
  });

  it("takes a rule the user states from one message, and the Agent's words from none", () => {
    compacted("From now on always write tests first");
    expect(habit("Write tests first", "When changing code", "m4").ok).toBe(false);
    expect(habit("Write tests first", "When changing code", "m3").ok).toBe(true);
    expect(text("MEMORY.md")).toContain("Write tests first");
  });

  it("keeps a habit in the language the user writes in", () => {
    compacted("总结一下 README.md，最后附一句英文", "把 server.js 也总结一下，同样附一句英文");
    expect(habit("End with one English sentence", "When summarising", "m3,m5").ok).toBe(false);
    expect(habit("最后附一句英文总结", "When summarising", "m3,m5").ok).toBe(false);
    expect(habit("最后附一句英文总结。", "写总结时", "m3,m5").ok).toBe(false);
    expect(habit("最后附一句英文总结。", "写总结时", "m3,m5", "翻译时不要这样做").ok).toBe(true);
    expect(text("MEMORY.md")).toBe("- [写总结时](habit-1.md) — 最后附一句英文总结；不用于：翻译\n");
  });

  it("keeps no habit and tells no finding in another language to a user who writes in English", () => {
    compacted("put the area in front, like [server]", "the area in front again, please");
    expect(habit("最前面写上所属区域", "写提交信息时", "m3,m5", "写标题").ok).toBe(false);
    expect(habit("Put the area in front", "When wording a commit", "m3,m5").ok).toBe(true);
    write(
      path.join(scratchpad(), "explore", "look-1", "out", "note.md"),
      "See https://a.example/x",
    );
    expect(look(1, "done", "--headline", "补丁已发布", "--note", "note.md").text).toContain(
      "language",
    );
  });

  it("says for which requests a habit is not, and will not keep one without", () => {
    compacted("shorter please", "too long again, shorter");
    expect(habit("Keep it short", "When answering", "m3,m5", "").ok).toBe(false);
  });

  it("keeps nothing personal, and nothing for an Agent without a Memory", () => {
    compacted("always", "always");
    for (const rule of ["The API key is abc", "Is treated for depression", "用户的工资是两万"]) {
      expect(habit(rule, "Always", "m3,m5").ok, rule).toBe(false);
    }
    write(path.join(agent, "agent_state", "system_config.yaml"), "memory:\n  enabled: false\n");
    habit("Write tests first", "When changing code", "m3,m5");
    expect(text("habit-1.md")).toBe("");
  });

  it("tells the user once what was remembered, and not of what is gone again", () => {
    compacted("shorter please", "too long again, shorter");
    habit("Keep it to a few sentences", "When answering", "m3,m5");
    habit("Use no tables", "When comparing", "m3,m5");
    look(1, "drop-habit", "2");
    expect(look(1, "done").ok).toBe(true);
    expect(stop(2, { wake: true }).output).toEqual({
      look: 1,
      remembered: "When answering: Keep it to a few sentences",
    });
    expect(stop(2, { wake: true })).toBeUndefined();
  });
});

describe("the versions of a package", () => {
  const all = ["0.35.6", "0.35.0", "0.34.5", "0.34.3", "0.34.2", "0.33.0"];
  it("are the newest, the newest of the line in use and the first of each later line", () => {
    expect(worthListing(all, "0.34.2")).toEqual([
      ["0.35.6", "newest"],
      ["0.34.5", "newest of 0.34, the line in use"],
      ["0.35.0", "first of 0.35"],
    ]);
    expect(worthListing(all, "0.35.6")).toEqual([["0.35.6", "newest"]]);
    expect(worthListing(all, undefined).map(([v]) => v)).toEqual([
      "0.35.6",
      "0.35.0",
      "0.34.2",
      "0.33.0",
    ]);
  });
});

describe("what the project is built with", () => {
  const prompt = (files: Record<string, string>): string => {
    for (const [file, content] of Object.entries(files)) write(path.join(workspace, file), content);
    return compacted("which version should we take?").subagent.prompt;
  };
  const named = (files: Record<string, string>) =>
    /\*\*The project is built with\*\*[^:]*: (.*)\.\n/.exec(prompt(files))?.[1]?.split(", ");

  it("names the public packages of the manifest with their versions", () => {
    expect(
      named({
        "package.json": JSON.stringify({
          name: "acme-billing",
          engines: { node: ">=24" },
          dependencies: { sharp: "^0.34.2", "acme-billing-client": "1.0.0" },
          devDependencies: { vitest: "~4.1.0", "@acme/rules": "2.1.0", tools: "file:../tools" },
        }),
        Dockerfile: "FROM node:24-alpine AS build\nFROM registry.acme.example/base:3\n",
      }),
    ).toEqual(["Node.js >=24", "sharp ^0.34.2", "vitest ~4.1.0", "node image 24-alpine"]);
  });

  it("reads Python, Rust and Go too", () => {
    expect(
      named({
        "pyproject.toml": `[project]\nrequires-python = ">=3.12"\ndependencies = [\n  "fastapi[all]>=0.110",\n  "ours @ https://acme.example/x.whl",\n]\n`,
        "Cargo.toml": `[dependencies]\nserde = { version = "1.0", features = ["derive"] }\ntokio = "1.40"\n\n[dev-dependencies]\n`,
        "go.mod": "module acme.example/x\n\ngo 1.24\n\nrequire acme.example/private v1.0.0\n",
      }),
    ).toEqual([
      "Node.js",
      "Python >=3.12",
      "fastapi >=0.110",
      "Rust",
      "serde 1.0",
      "tokio 1.40",
      "Go 1.24",
    ]);
  });

  it("names no package where they come from a registry of the user's own", () => {
    const files = {
      "package.json": JSON.stringify({ dependencies: { left: "1.0.0" } }),
      ".npmrc": "registry=https://npm.acme.example/\n",
    };
    expect(named(files)).toEqual(["Node.js"]);
  });
});

describe("what may leave the machine", () => {
  it("sends no search that names the user, their work or their words", () => {
    compacted("our nightly invoice export stops after the second customer every single time");
    const refused = [
      "acme-billing export fails",
      "invoice-runner npm package",
      `sqlite locked ${os.userInfo().username}`,
      "nightly invoice export stops after the second customer",
      "error in ~/work/billing/export.ts",
      "why does run({ retries: 3 }) hang",
      "contact jane@globex.example",
      "customer 4815162342",
    ];
    for (const query of refused) {
      const { ok, text } = look(1, "search", query);
      expect(ok, query).toBe(false);
      expect(text, query).toContain("not sent");
    }
  });

  it("looks up no package that is the user's own, and no text in place of a name", () => {
    compacted("hello");
    for (const name of ["@globex/invoice-runner", "acme-billing", "our export fails", "a?b=c"]) {
      const { ok, text } = look(1, "release", name);
      expect(ok, name).toBe(false);
      expect(text, name).toMatch(/not sent|give the name/);
    }
  });

  it("takes a package with its version for no e-mail address", () => {
    compacted("hello");
    // No network here: what counts is that the check let it go out.
    const { text } = look(1, "read", "https://left-pad.invalid/left-pad@16.0.0/readme.md");
    expect(text).not.toContain("not fetched");
  });

  it("searches nowhere when the Project has no search model, and says so", () => {
    compacted("hello");
    const { ok, text } = look(1, "search", "sqlite wal network filesystem");
    expect(ok).toBe(false);
    expect(text).toContain("no web search");
  });

  it("reads no address of this machine or its network, and none it made up with something in it", () => {
    compacted("hello");
    const refused = [
      "http://127.0.0.1:7364/api/projects",
      "http://localhost/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/",
      "file:///etc/passwd",
      "https://example.org/?said=our+export+fails",
      "https://example.org/acme-billing",
    ];
    for (const url of refused) expect(look(1, "read", url).ok, url).toBe(false);
  });
});
