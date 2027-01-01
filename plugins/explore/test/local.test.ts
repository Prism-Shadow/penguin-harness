/**
 * Exploration mode on this machine: the hook that starts the look, the command its agent works
 * with, and the way its note takes, all run as the harness runs them, on a home folder made up
 * for the test.
 *
 * - The command it hands over runs as it is typed in the shell named, on Windows too.
 * - It looks only when the harness says that this machine's files are the user's, and hands its
 *   note to nobody else. The first look comes after the first Task, and it runs beside the one on
 *   the web, each with its own command, folders and count.
 * - It finds what the user settled in another project, in Claude Code and in Codex, packed
 *   conversations included, and says where and when.
 * - Nothing that looks like a secret is shown, found or put into a note, whether the name of the
 *   file says so or only its text. Hidden files, files outside the home, links that lead there,
 *   this harness's own data and the Workspace are not read.
 * - The agent with the web never reads what the Agent said, which may repeat what lies here.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOKS = path.join(import.meta.dirname, "..", "hooks");
const SESSION = "2027-01-01-10-00-00-abcdef";

let root: string;
let home: string;
let agent: string;
let workspace: string;
let clock: number;

function write(file: string, text: string | Buffer): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}
const jsonl = (...lines: unknown[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join("");
const scratchpad = () => path.join(agent, "scratchpad", SESSION);
const trace = (segment: number) =>
  path.join(agent, "traces", "2027-01-01", `${SESSION}_00${segment}.jsonl`);
const dug = (n: number) => path.join(scratchpad(), "explore", "local", `look-${n}`);
const looked = (n: number) => path.join(scratchpad(), "explore", `look-${n}`);

/** Appends messages to a Trace file; a new file opens with its meta. */
function say(segment: number, ...said: Array<[role: string, text: string, sender?: string]>): void {
  const at = () => new Date((clock += 1000)).toISOString();
  const file = trace(segment);
  const meta = { session_id: SESSION, agent_state: path.join(agent, "agent_state"), workspace };
  if (!fs.existsSync(file))
    write(file, jsonl({ type: "session_meta", timestamp: at(), payload: meta }));
  fs.appendFileSync(
    file,
    jsonl(
      ...said.map(([role, text, sender]) => ({
        type: "model_msg",
        timestamp: at(),
        payload: { type: "text", role, text, ...(sender ? { sender } : {}) },
      })),
    ),
  );
}

const env = () => ({
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  CODEX_HOME: "",
  CLAUDE_CONFIG_DIR: "",
});
function hook(script: string, input: Record<string, unknown>) {
  const res = spawnSync(process.execPath, [path.join(HOOKS, script)], {
    input: JSON.stringify({ session_id: SESSION, modes: ["explore"], ...input }),
    encoding: "utf8",
    env: env(),
  });
  expect(res.stderr).toBe("");
  return res.stdout.trim() ? JSON.parse(res.stdout) : undefined;
}
const OWN = { own_machine: true };
const stopLocal = (segment: number, input: Record<string, unknown> = OWN) =>
  hook("stop-local.mjs", { hook: "stop", trace_path: trace(segment), ...input });
const stopWeb = (segment: number, input: Record<string, unknown> = OWN) =>
  hook("stop.mjs", { hook: "stop", trace_path: trace(segment), ...input });
const prompt = (input: Record<string, unknown> = OWN): string =>
  hook("note.mjs", { hook: "user_prompt", scratchpad_dir: scratchpad(), prompt: "go", ...input })
    ?.context ?? "";

/** A path as the agent is shown it. */
const shown = (p: string) => (process.platform === "win32" ? p.replaceAll("\\", "/") : p);

/** The background agent's command in the folder of its look `n`. */
function dig(n: number, ...args: string[]) {
  const res = spawnSync(process.execPath, [path.join(HOOKS, "dig.mjs"), dug(n), ...args], {
    encoding: "utf8",
    env: env(),
  });
  return { ok: res.status === 0, text: `${res.stdout}${res.stderr}` };
}
/** Ends look `n` with a note on the file it was shown. */
function report(n: number, note: string, headline = "found") {
  write(path.join(dug(n), "out", "note.md"), note);
  return dig(n, "done", "--headline", headline, "--note", "note.md");
}

const CHAT = () => path.join(home, ".claude", "projects", "-home-someone-shop", "c1.jsonl");
const claude = (...messages: Array<[role: string, text: string]>) =>
  jsonl(
    { type: "summary", summary: "x" },
    ...messages.map(([role, text]) => ({
      type: role,
      cwd: path.join(home, "shop"),
      timestamp: "2026-11-20T09:00:00.000Z",
      message: { role, content: role === "user" ? text : [{ type: "text", text }] },
    })),
  );
const codex = (...messages: Array<[role: string, text: string]>) =>
  jsonl(
    {
      timestamp: "2026-10-02T09:00:00.000Z",
      type: "session_meta",
      payload: { id: "r1", cwd: path.join(home, "shop") },
    },
    ...messages.map(([role, text]) => ({
      timestamp: "2026-10-02T09:01:00.000Z",
      type: "response_item",
      payload: {
        type: "message",
        role,
        content: [{ type: role === "user" ? "input_text" : "output_text", text }],
      },
    })),
  );

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "explore local 张-")));
  home = path.join(root, "home", "someone");
  agent = path.join(home, "harness", "projects", "p1", "agents", "helper");
  workspace = path.join(home, "newsletter");
  fs.mkdirSync(path.join(agent, "agent_state"), { recursive: true });
  write(path.join(workspace, "package.json"), "{}");
  write(path.join(home, "shop", "README.md"), "# Shop\n\nMoney is kept in whole cents.\n");
  clock = Date.now() - 3600_000;
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("the command it hands over", () => {
  const WINDOWS = process.platform === "win32";
  const typed = (shell: string, args: string[], rest: string) => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    const { command } = stopLocal(1, { ...OWN, shell }).subagent.only;
    const res = spawnSync(shell, [...args, `${command} ${rest}`], { encoding: "utf8", env: env() });
    return `${res.stdout}${res.stderr}`;
  };
  const SEARCH = 'find "whole cents,nothing of the kind"';
  const PS = ["-NoLogo", "-NoProfile", "-Command"];

  it("runs as typed in Bash, from a folder with a space and a Chinese name", () => {
    expect(typed("bash", ["-c"], SEARCH)).toContain("~/shop/README.md");
  });
  it.runIf(WINDOWS)("does not let Bash on Windows read its arguments as paths or operators", () => {
    write(path.join(home, "shop", "routes.md"), "/api/refunds a|b\n");
    expect(typed("bash", ["-c"], "find '/api/refunds,a|b'")).toContain("~/shop/routes.md");
  });
  it.runIf(WINDOWS)("runs as typed in PowerShell, and says what an argument may not hold", () => {
    expect(typed("powershell", PS, SEARCH)).toContain("~/shop/README.md");
    say(2, ["user", "next"], ["assistant", "ok"]);
    dig(1, "done");
    expect(stopLocal(2, { ...OWN, shell: "pwsh" }).subagent.prompt).toContain("& | < > ^ % !");
  });
});

describe("when it looks on this machine", () => {
  it("after the first Task of the person whose machine it is, and of nobody else", () => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    expect(stopLocal(1, {})).toBeUndefined();
    expect(stopLocal(1, { own_machine: false })).toBeUndefined();
    expect(stopLocal(1, { ...OWN, modes: [] })).toBeUndefined();

    const { subagent } = stopLocal(1);
    expect(subagent.only.command).toContain(shown(dug(1)));
    expect(subagent.only.read_dirs).toEqual([dug(1)]);
    expect(subagent.only.write_dirs).toEqual([path.join(dug(1), "out")]);

    say(1, ["user", "more"], ["assistant", "ok"]);
    expect(stopLocal(1).subagent).toBeUndefined();
  });

  it("again after a compaction, beside the one with the web, and neither waits for the other", () => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    stopLocal(1);
    expect(stopWeb(1)).toBeUndefined();
    dig(1, "done");
    say(2, ["user", "next"], ["assistant", "ok"]);
    expect(stopWeb(2).subagent.only.command).toContain(shown(looked(1)));
    expect(stopLocal(2).subagent.only.command).toContain(shown(dug(2)));
  });

  it("tells the next one what the ones before it reported, so that it is not said twice", () => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    expect(stopLocal(1).subagent.prompt).not.toContain("Already told");
    dig(1, "read", "~/shop/README.md");
    report(1, "Whole cents, ~/shop/README.md, 2026-11-20");
    say(2, ["user", "next"], ["assistant", "ok"]);
    expect(stopLocal(2).subagent.prompt).toMatch(/Already told[^]*Whole cents/);
  });

  it("tells the user the headline once", () => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    stopLocal(1);
    dig(1, "read", "~/shop/README.md");
    expect(report(1, "Whole cents, ~/shop/README.md, 2026-11-20").ok).toBe(true);
    expect(stopLocal(1, { wake: true }).output).toEqual({ dig: 1, notice: "found" });
    expect(stopLocal(1, { wake: true })).toBeUndefined();
  });
});

describe("what it finds", () => {
  beforeEach(() => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    stopLocal(1);
  });

  it("a decision in Claude Code, in Codex, in a packed conversation and in another project, each with its day", () => {
    write(CHAT(), claude(["user", "Amounts are integers in cents, never floats."]));
    const sessions = path.join(home, ".codex", "sessions", "2026", "10", "02");
    write(path.join(sessions, "rollout-1.jsonl"), codex(["assistant", "Rounded cents half up."]));
    write(
      path.join(sessions, "rollout-2.jsonl.zst"),
      zstdCompressSync(Buffer.from(codex(["user", "Show cents with two digits."]))),
    );
    const { text } = dig(1, "find", "cents");
    expect(text).toMatch(/c1\.jsonl#2 \(2026-11-20, in ~\/shop\), the user: Amounts are integers/);
    expect(text).toMatch(/rollout-1\.jsonl#2 \(2026-10-02.*Codex: Rounded cents half up/);
    expect(text).toMatch(/rollout-2\.jsonl\.zst#2 .*the user: Show cents with two digits/);
    expect(text).toContain("~/shop/README.md#3");

    expect(dig(1, "find", "cents", "--in", "codex").text).not.toContain("c1.jsonl");
    expect(dig(1, "find", "cents", "--in", "~/shop").text).toContain("c1.jsonl");
    expect(dig(1, "find", "cents", "--since", "2026-11-01").text).not.toContain("rollout-1");
    const chat = "~/.claude/projects/-home-someone-shop/c1.jsonl";
    expect(dig(1, "read", `${chat}#2`).text).toContain("never floats");
    expect(dig(1, "read", chat).ok).toBe(false);
  });

  it("lists the projects, where they were worked on with what, and the instructions kept", () => {
    write(CHAT(), claude(["user", "hello"]));
    write(path.join(home, ".claude", "CLAUDE.md"), "Answer in short.");
    write(path.join(home, ".codex", "AGENTS.md"), "Use pnpm.");
    const { text } = dig(1, "places");
    expect(text).toMatch(/~\/shop, .*1 Claude Code conversation, the last /);
    expect(text).toContain("~/.claude/CLAUDE.md");
    expect(text).toContain("~/.codex/AGENTS.md");
    expect(text).not.toContain("~/newsletter,");
    expect(text).not.toContain("~/harness");
  });

  it("only what the two said, not what a tool printed or put in", () => {
    write(
      CHAT(),
      `${claude(["user", "kept words"])}${jsonl(
        {
          type: "user",
          message: { role: "user", content: [{ type: "tool_result", content: "printed words" }] },
        },
        { type: "user", isSidechain: true, message: { role: "user", content: "subagent words" } },
        { type: "user", isMeta: true, message: { role: "user", content: "meta words" } },
        { type: "user", message: { role: "user", content: "<command-name>injected words" } },
      )}not json`,
    );
    const { text } = dig(1, "find", "words");
    expect(text).toContain("kept words");
    expect(text).not.toMatch(/(printed|subagent|meta|injected) words/);
  });
});

describe("what it does not read", () => {
  // Put together here, so that no scanner takes this file for a leak.
  const KEY = ["sk", "proj", "Zq7Lr2Vn8Xw4Tb9Ks3Md"].join("-");
  const PASSWORD = "tulip-Harbour-42";
  const WORD = "sonnenblume";
  beforeEach(() => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    stopLocal(1);
  });

  it("a secret in a conversation, a note or a source file: no search finds it and no reading shows it", () => {
    const lines = [
      `The deploy key is ${KEY}`,
      `DB_PASSWORD=${PASSWORD}`,
      `the password for staging is ${PASSWORD}`,
      `密码：${PASSWORD}`,
      `Password:\n${PASSWORD}`,
      `| password | ${PASSWORD} |`,
      `the admin login is admin / ${PASSWORD}`,
      `mysql -u root -p${PASSWORD} shop`,
      `curl -u deploy:${PASSWORD} shop.internal`,
      `the backup one is the password ${WORD}`,
      `postgres://shop:${PASSWORD}@db.internal/shop`,
      `-----BEGIN OPENSSH PRIVATE KEY-----\n${PASSWORD}\n-----END OPENSSH PRIVATE KEY-----`,
      `"api_key": "${KEY}"`,
      KEY.slice(3),
    ];
    write(
      CHAT(),
      claude(...lines.map((l): [string, string] => ["user", `staging notes\n${l}\nafter`])),
    );
    write(path.join(home, "shop", "notes.md"), `staging notes\n${lines.join("\n")}\nafter\n`);
    write(
      path.join(home, "shop", "src", "client.ts"),
      `// staging\nconst c = connect("${KEY}");\n`,
    );
    const shown = [
      dig(1, "find", "staging"),
      dig(1, "find", PASSWORD),
      dig(1, "find", KEY),
      dig(1, "find", "deploy,password,密码,postgres"),
      dig(1, "read", "~/.claude/projects/-home-someone-shop/c1.jsonl", "--find", "staging"),
      dig(1, "read", "~/shop/notes.md"),
      dig(1, "read", "~/shop/src/client.ts"),
    ].map(({ text }) => text);
    // A search repeats its own words in the frame around the answer; what it found must not.
    shown[1] = shown[1]!.replaceAll(`“${PASSWORD}”`, "");
    shown[2] = shown[2]!.replaceAll(`“${KEY}”`, "");
    for (const text of shown) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(WORD);
      expect(text).not.toContain(KEY.slice(8));
    }
    expect(shown[5]).toContain("after");
  });

  it("files whose place or name says what they hold, and anything outside the home", () => {
    const at = (...parts: string[]) => path.join(home, ...parts);
    const closed = [
      write(at("shop", ".env"), "marker"),
      write(at("shop", "credentials.json"), "marker"),
      write(at("shop", "deploy-token.txt"), "marker"),
      write(at("shop", "secrets", "list.md"), "marker"),
      write(at("shop", "server.pem"), "marker"),
      write(at("shop", "app.sqlite"), "marker"),
      write(at(".ssh", "config.md"), "marker"),
      write(at(".codex", "auth.json"), "marker"),
      write(at(".codex", "history.jsonl"), "marker"),
      write(at(".claude", ".credentials.json"), "marker"),
      write(at(".claude", "settings.json"), "marker"),
      write(at(".config", "google-chrome", "notes.md"), "marker"),
      write(at("diary.md"), "marker"),
      write(path.join(agent, "traces", "README.md"), "marker"),
      write(path.join(workspace, "README.md"), "marker"),
      write(path.join(root, "home", "other", "shop", "README.md"), "marker"),
    ];
    for (const file of closed) {
      const res = dig(1, "read", file);
      expect([file, res.ok]).toEqual([file, false]);
      expect(res.text).not.toContain("marker");
    }
    expect(dig(1, "read", "~/../other/shop/README.md").ok).toBe(false);
    expect(dig(1, "find", "marker").text).toContain("Nothing found");
  });

  it("what a link leads to, when it leads out of what may be read", () => {
    const other = write(path.join(root, "home", "other", "notes.md"), "marker");
    const key = write(path.join(home, ".ssh", "id_ed25519"), "marker");
    fs.symlinkSync(other, path.join(home, "shop", "theirs.md"));
    fs.symlinkSync(key, path.join(home, "shop", "mine.md"));
    fs.symlinkSync(path.dirname(other), path.join(home, "shop", "folder"));
    for (const name of ["theirs.md", "mine.md", "folder/notes.md"])
      expect(dig(1, "read", `~/shop/${name}`).ok).toBe(false);
    expect(dig(1, "find", "marker").text).toContain("Nothing found");
  });

  it("or write down: a note with a secret, without a file it was shown, or without a day is refused", () => {
    dig(1, "read", "~/shop/README.md");
    const from = "~/shop/README.md, 2026-11-20";
    expect(report(1, `Use ${KEY}, ${from}`).text).toContain("secret");
    expect(report(1, `Whole cents, ${from}`, `password: ${PASSWORD}`).text).toContain("secret");
    expect(report(1, "Whole cents, ~/shop/other.md, 2026-11-20").text).toContain("names no file");
    expect(report(1, "Whole cents, ~/shop/README.md").text).toContain("names no day");
    expect(report(1, `Whole cents, ${from}`).ok).toBe(true);
  });
});

describe("where its note goes", () => {
  const NOTE = "Whole cents, ~/shop/README.md, 2026-11-20";
  beforeEach(() => {
    say(1, ["user", "start"], ["assistant", "ok"]);
    stopLocal(1);
    dig(1, "read", "~/shop/README.md");
    report(1, NOTE);
  });

  it("to the person whose machine it is, once; with a message of anybody else it waits", () => {
    expect(prompt({})).toBe("");
    expect(prompt()).toContain(NOTE);
    expect(prompt()).toBe("");
  });

  it("and never to the agent with the web, which reads all the user wrote and nothing the Agent said", () => {
    stopWeb(1);
    say(1, ["assistant", "private, from a folder it looked into"], ["user", prompt(), "harness"]);
    say(2, ["user", "next"], ["assistant", "private, from the note"]);
    expect(stopWeb(2).subagent).toBeDefined();
    write(path.join(looked(1), "result.json"), "{}");
    say(3, ["user", "last"], ["assistant", "private as well"]);
    expect(stopWeb(3).subagent).toBeDefined();
    for (const name of ["conversation.md", "messages.json"]) {
      const given = fs.readFileSync(path.join(looked(2), name), "utf8");
      for (const text of ["start", "next", "last"]) expect(given).toContain(text);
      expect(given).not.toMatch(/private|cents/);
    }
  });
});
