/**
 * CLI entry points for the native terminal UI (`penguin tui`, `penguin cli` alias, and
 * `penguin chat --tui`), driven through `cli()` in-process against the fake server.
 *
 * - Given `penguin --help` in English or Chinese (even without a TTY), when invoked, then `tui`
 *   is listed with its `cli` alias, descriptions are localized, exit is 0, and no server request
 *   is made.
 * - Given `--help` on `penguin tui`, `penguin cli`, `penguin chat`, and `penguin chat --tui` in
 *   English or Chinese without a TTY, when invoked, then `tui` and `cli` print identical help
 *   carrying all shared interactive flags without `--tui`, `chat` and `chat --tui` print identical
 *   help carrying those same flags plus `--tui`, exit is 0, and no server request is made.
 * - Given any non-TTY stream combination (both piped, stdout piped, or stdin piped) in English or
 *   Chinese, when running `penguin tui`, `penguin cli`, or `penguin chat --tui`, then all three
 *   exit nonzero with identical localized stderr errors naming the TTY requirement and send zero
 *   server requests (including no plugin-command lookup for the `cli` alias).
 * - Given a TTY with `TERM=dumb` in English or Chinese, when running any TUI entry, then all three
 *   exit nonzero with one localized stderr message naming `penguin chat`, write nothing to stdout,
 *   and send zero server requests, while plain `penguin chat` still reaches the server.
 * - Given non-TTY streams and full valid interactive flags, valid `--resume` flags, `--resume`
 *   before `--tui`, an invalid `--server` URL, or an unset `PENGUIN_API_URL`, when running any of
 *   the three TUI entries, then every invocation parses cleanly and fails at the non-TTY guard
 *   before connection resolution or any server request.
 * - Given non-TTY streams and plain `penguin chat --resume` (without `--tui`), when invoked, then
 *   it bypasses the TUI non-TTY guard and reaches the server as the line-oriented REPL.
 * - Given a half-specified model pair (`--model-id` without `--provider`, or `--provider` without
 *   `--model-id`) in English or Chinese under either non-TTY or TTY streams, when running any TUI
 *   entry, then all three exit 1 with identical stderr errors before the TTY check or any server
 *   request.
 * - Given `--resume` combined with `--workspace`, `--model-id`, `--provider`, or both model flags
 *   in English or Chinese under either non-TTY or TTY streams, when running any TUI entry, then
 *   all three exit 1 with identical stdout resume-override errors before the TTY check or any
 *   server request.
 * - Given an invalid `--approve` or `--thinking` value in English or Chinese under either non-TTY
 *   or TTY streams, when running any TUI entry, then all three exit 1 with identical localized
 *   stderr errors before the TTY check or any server request.
 * - Given an unknown option or a flag missing its required argument in English or Chinese, when
 *   running any TUI entry, then all three exit 1 with localized usage errors naming the command
 *   and send zero server requests, with `tui` and `cli` producing identical stderr.
 * - Given both stdin and stdout are TTYs, when running `penguin tui`, `penguin cli`, or
 *   `penguin chat --tui` with `--resume`, `--resume <fragment>`, or an invalid `--server` URL,
 *   then all three pass the TTY gate and forward `--project-id`, `--agent-id`, `--resume`, and
 *   `--server` identically to TUI bootstrap and connection resolution.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import { getMessages, type Language } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";

const TUI_ENTRIES = [
  ["penguin tui", ["tui"]],
  ["penguin cli", ["cli"]],
  ["penguin chat --tui", ["chat", "--tui"]],
] as const;

const SHARED_INTERACTIVE_FLAGS = [
  "--project-id",
  "--agent-id",
  "--workspace",
  "--model-id",
  "--provider",
  "--approve",
  "--thinking",
  "--resume",
  "--verbose",
  "--server",
] as const;

const NON_TTY_CASES = [
  ["both stdin and stdout are non-TTY", { stdinTty: false, stdoutTty: false }],
  ["stdout is non-TTY", { stdinTty: true, stdoutTty: false }],
  ["stdin is non-TTY", { stdinTty: false, stdoutTty: true }],
] as const;

const CJK_RE = /[\u4e00-\u9fff]/;

interface RunOptions {
  lang?: Language;
  stdinTty?: boolean;
  stdoutTty?: boolean;
  /** `TERM` for the run; a capable terminal unless the test says otherwise. */
  term?: string;
}

interface RunResult {
  code: number;
  out: string;
  err: string;
  requests: Array<{ method: string; path: string; search: string }>;
}

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };
let priorLang: string | undefined;

beforeEach(() => {
  priorLang = process.env.PENGUIN_LANG;
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
  if (priorLang === undefined) delete process.env.PENGUIN_LANG;
  else process.env.PENGUIN_LANG = priorLang;
});

/** Temporarily overrides `isTTY` on `process.stdin` and `process.stdout` and restores descriptors. */
function setTty(stdinIsTTY: boolean, stdoutIsTTY: boolean): () => void {
  const stdinDesc = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const stdoutDesc = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", {
    value: stdinIsTTY,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(process.stdout, "isTTY", {
    value: stdoutIsTTY,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  return () => {
    if (stdinDesc) Object.defineProperty(process.stdin, "isTTY", stdinDesc);
    else delete (process.stdin as { isTTY?: boolean }).isTTY;
    if (stdoutDesc) Object.defineProperty(process.stdout, "isTTY", stdoutDesc);
    else delete (process.stdout as { isTTY?: boolean }).isTTY;
  };
}

/** Runs `cli(argv)` with isolated language, TTY state, captured streams, and request recording. */
async function runCli(argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> {
  process.env.PENGUIN_LANG = opts.lang ?? "en";
  stdout.length = 0;
  stderr.length = 0;
  server.requests.length = 0;
  vi.stubEnv("TERM", opts.term ?? "xterm-256color");
  const restoreTty = setTty(opts.stdinTty ?? false, opts.stdoutTty ?? false);
  try {
    const code = await cli([...argv]);
    return {
      code,
      out: stdout.join(""),
      err: stderr.join(""),
      requests: server.requests.map(({ method, path, search }) => ({ method, path, search })),
    };
  } finally {
    restoreTty();
    vi.unstubAllEnvs();
  }
}

/**
 * Runs `cli(argv)` while intercepting direct `process.exit()` calls used by shared flag
 * validators (`resolveApprovalMode`, `resolveThinkingLevel`) so the test worker stays alive.
 */
async function runCliGuardingExit(
  argv: readonly string[],
  opts: RunOptions = {},
): Promise<RunResult> {
  const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`process.exit(${code ?? 0})`);
  }) as never);
  try {
    return await runCli(argv, opts);
  } finally {
    exitSpy.mockRestore();
  }
}

/** Extracts the declared long option flags (`--name`) in order from Commander `--help` output. */
function listedOptionFlags(help: string): string[] {
  const section = help.split(/\nOptions:\n/)[1]?.split(/\nCommands:\n/)[0] ?? "";
  return section
    .split("\n")
    .map((line) => /^ {2}(?:-\w,\s*)?(--[a-z0-9-]+)/.exec(line)?.[1])
    .filter((flag): flag is string => flag !== undefined);
}

/** Extracts one option's opening line from Commander `--help` output. */
function optionLine(help: string, flag: string): string | undefined {
  const escaped = flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^ {2}${escaped}\\b.*$`, "m").exec(help)?.[0];
}

describe("TUI entry help surfaces", () => {
  it("penguin --help advertises tui with its cli alias in English and Chinese without contacting the server", async () => {
    const en = await runCli(["--help"], { lang: "en" });
    const zh = await runCli(["--help"], { lang: "zh" });

    for (const res of [en, zh]) {
      expect(res.code).toBe(0);
      expect(res.err).toBe("");
      expect(res.requests).toEqual([]);
    }

    const enCommands = en.out.split(/\nCommands:\n/)[1] ?? "";
    const zhCommands = zh.out.split(/\nCommands:\n/)[1] ?? "";
    const enLine = /^ {2}tui\|cli\b.*$/m.exec(enCommands)?.[0];
    const zhLine = /^ {2}tui\|cli\b.*$/m.exec(zhCommands)?.[0];

    expect(enLine).toBeDefined();
    expect(zhLine).toBeDefined();
    expect(zhLine).toMatch(CJK_RE);
    expect(zhLine).not.toBe(enLine);
  });

  it("tui, cli, chat, and chat --tui --help expose identical shared interactive options in English and Chinese", async () => {
    const helpsByLang: Record<Language, { tui: string; chat: string }> = {
      en: { tui: "", chat: "" },
      zh: { tui: "", chat: "" },
    };

    for (const lang of ["en", "zh"] as const) {
      const tuiHelp = await runCli(["tui", "--help"], { lang });
      const cliHelp = await runCli(["cli", "--help"], { lang });
      const chatHelp = await runCli(["chat", "--help"], { lang });
      const chatTuiHelp = await runCli(["chat", "--tui", "--help"], { lang });

      for (const res of [tuiHelp, cliHelp, chatHelp, chatTuiHelp]) {
        expect(res.code).toBe(0);
        expect(res.err).toBe("");
        expect(res.requests).toEqual([]);
      }

      expect(cliHelp.out).toBe(tuiHelp.out);
      expect(tuiHelp.out).toContain("Usage: penguin tui|cli");

      expect(chatTuiHelp.out).toBe(chatHelp.out);
      expect(chatHelp.out).toContain("Usage: penguin chat");

      const tuiFlags = listedOptionFlags(tuiHelp.out);
      const chatFlags = listedOptionFlags(chatHelp.out);

      for (const flag of SHARED_INTERACTIVE_FLAGS) {
        expect(tuiFlags).toContain(flag);
        expect(chatFlags).toContain(flag);
      }
      expect(tuiFlags).not.toContain("--tui");
      expect(chatFlags).toContain("--tui");
      expect(chatFlags.filter((flag) => flag !== "--tui")).toEqual(tuiFlags);

      helpsByLang[lang] = { tui: tuiHelp.out, chat: chatHelp.out };
    }

    expect(helpsByLang.zh.tui).not.toBe(helpsByLang.en.tui);
    expect(helpsByLang.zh.tui).toMatch(CJK_RE);

    const enTuiOption = optionLine(helpsByLang.en.chat, "--tui");
    const zhTuiOption = optionLine(helpsByLang.zh.chat, "--tui");
    expect(enTuiOption).toBeDefined();
    expect(zhTuiOption).toBeDefined();
    expect(zhTuiOption).toMatch(CJK_RE);
    expect(zhTuiOption).not.toBe(enTuiOption);
  });
});

describe("TUI entry non-TTY rejection", () => {
  it.each(NON_TTY_CASES)(
    "rejects all three TUI entries with identical English errors before server access when %s",
    async (_label, tty) => {
      const tEn = getMessages("en");
      const results = [];
      for (const [_name, entry] of TUI_ENTRIES) {
        results.push(await runCli(entry, { lang: "en", ...tty }));
      }

      for (const res of results) {
        expect(res.code).toBe(1);
        expect(res.out).toBe("");
        expect(res.err).toContain(tEn.error("").trim());
        expect(res.err).toMatch(/tty|terminal/i);
        expect(res.err).not.toMatch(CJK_RE);
        expect(res.requests).toEqual([]);
      }
      expect(results[1]!.err).toBe(results[0]!.err);
      expect(results[2]!.err).toBe(results[0]!.err);
    },
  );

  it.each(NON_TTY_CASES)(
    "rejects all three TUI entries with identical Chinese errors before server access when %s",
    async (_label, tty) => {
      const tZh = getMessages("zh");
      const enBaseline = await runCli(["tui"], { lang: "en", ...tty });
      const results = [];
      for (const [_name, entry] of TUI_ENTRIES) {
        results.push(await runCli(entry, { lang: "zh", ...tty }));
      }

      for (const res of results) {
        expect(res.code).toBe(1);
        expect(res.out).toBe("");
        expect(res.err).toContain(tZh.error("").trim());
        expect(res.err).toMatch(/终端|TTY/i);
        expect(res.err).toMatch(CJK_RE);
        expect(res.err).not.toBe(enBaseline.err);
        expect(res.requests).toEqual([]);
      }
      expect(results[1]!.err).toBe(results[0]!.err);
      expect(results[2]!.err).toBe(results[0]!.err);
    },
  );

  it.each([
    [
      "full fresh-session interactive flags",
      [
        "--project-id",
        "proj-1",
        "--agent-id",
        "agent-1",
        "--workspace",
        "/tmp",
        "--model-id",
        "deepseek-v4",
        "--provider",
        "deepseek",
        "--approve",
        "read-only",
        "--thinking",
        "high",
        "--verbose",
        "--server",
        "http://127.0.0.1:7399",
      ],
    ],
    [
      "bare --resume with compatible flags",
      [
        "--resume",
        "--project-id",
        "proj-1",
        "--agent-id",
        "agent-1",
        "--approve",
        "always-ask",
        "--thinking",
        "xhigh",
        "--verbose",
        "--server",
        "http://127.0.0.1:7399",
      ],
    ],
    ["--resume <sessionId> with --thinking", ["--resume", "feed0001", "--thinking", "low"]],
    ["--thinking none", ["--thinking", "none"]],
    ["an invalid --server URL", ["--server", "not-a-url"]],
  ] as const)(
    "accepts %s identically across all three entries and stops at the non-TTY guard before server resolution",
    async (_label, extraArgs) => {
      const baseline = await runCli(["tui"], { lang: "en" });
      expect(baseline.code).toBe(1);

      for (const [_name, entry] of TUI_ENTRIES) {
        const res = await runCli([...entry, ...extraArgs], { lang: "en" });
        expect(res.code).toBe(1);
        expect(res.out).toBe("");
        expect(res.err).toBe(baseline.err);
        expect(res.requests).toEqual([]);
      }
    },
  );

  it("rejects non-TTY even when PENGUIN_API_URL is unset and when --tui follows --resume on chat", async () => {
    const baseline = await runCli(["tui"], { lang: "en" });
    delete process.env.PENGUIN_API_URL;

    for (const argv of [
      ["tui"],
      ["cli"],
      ["chat", "--tui"],
      ["chat", "--resume", "--tui"],
      ["chat", "--resume", "feed0001", "--tui"],
    ]) {
      const res = await runCli(argv, { lang: "en" });
      expect(res.code).toBe(1);
      expect(res.out).toBe("");
      expect(res.err).toBe(baseline.err);
      expect(res.requests).toEqual([]);
    }
  });

  it("plain penguin chat without --tui is not blocked by the TUI non-TTY guard", async () => {
    const tEn = getMessages("en");
    const res = await runCli(
      ["chat", "--resume", "--project-id", "proj-repl", "--agent-id", "helper"],
      { lang: "en", stdinTty: false, stdoutTty: false },
    );

    expect(res.code).toBe(1);
    expect(res.err).toBe("");
    expect(res.out).toContain(tEn.error(tEn.resumeNoSession()));
    expect(res.requests).toEqual([
      {
        method: "GET",
        path: "/api/projects/proj-repl/agents/helper/sessions",
        search: "?order=activity",
      },
    ]);
  });
});

describe("TUI entry on a dumb terminal", () => {
  it("is refused by all three entries before server access and names penguin chat", async () => {
    for (const lang of ["en", "zh"] as const) {
      const results = [];
      for (const [_name, entry] of TUI_ENTRIES) {
        results.push(await runCli(entry, { lang, stdinTty: true, stdoutTty: true, term: "dumb" }));
      }
      for (const res of results) {
        expect(res.code).toBe(1);
        expect(res.out).toBe("");
        expect(res.err).toContain("`penguin chat`");
        expect(res.err).not.toContain("\x1b[?");
        expect(CJK_RE.test(res.err)).toBe(lang === "zh");
        expect(res.requests).toEqual([]);
      }
      expect(new Set(results.map((res) => res.err)).size).toBe(1);
    }
  });

  it("leaves plain penguin chat alone", async () => {
    const res = await runCli(["chat", "--resume"], {
      stdinTty: true,
      stdoutTty: true,
      term: "dumb",
    });
    expect(res.err).toBe("");
    expect(res.requests).toHaveLength(1);
  });
});

describe("TUI entry option conflicts and usage errors", () => {
  it.each([
    ["--model-id without --provider", ["--model-id", "deepseek-v4"]],
    ["--provider without --model-id", ["--provider", "deepseek"]],
  ] as const)(
    "rejects %s identically on stderr before TTY check or server access in English and Chinese",
    async (_label, conflictArgs) => {
      for (const lang of ["en", "zh"] as const) {
        const t = getMessages(lang);
        for (const tty of [
          { stdinTty: false, stdoutTty: false },
          { stdinTty: true, stdoutTty: true },
        ]) {
          const results = [];
          for (const [_name, entry] of TUI_ENTRIES) {
            results.push(await runCli([...entry, ...conflictArgs], { lang, ...tty }));
          }
          for (const res of results) {
            expect(res.code).toBe(1);
            expect(res.out).toBe("");
            expect(res.err).toContain(t.error(t.modelRefIncomplete()));
            expect(res.requests).toEqual([]);
          }
          expect(results[1]!.err).toBe(results[0]!.err);
          expect(results[2]!.err).toBe(results[0]!.err);
        }
      }
    },
  );

  it.each([
    ["--resume with --workspace", ["--resume", "--workspace", "/tmp"]],
    ["--resume with lone --model-id", ["--resume", "feed0001", "--model-id", "deepseek-v4"]],
    ["--resume with lone --provider", ["--resume", "feed0001", "--provider", "deepseek"]],
    [
      "--resume with full model pair",
      ["--resume", "feed0001", "--model-id", "deepseek-v4", "--provider", "deepseek"],
    ],
  ] as const)(
    "rejects %s identically on stdout before TTY check or server access",
    async (_label, conflictArgs) => {
      const tEn = getMessages("en");
      for (const tty of [
        { stdinTty: false, stdoutTty: false },
        { stdinTty: true, stdoutTty: true },
      ]) {
        const results = [];
        for (const [_name, entry] of TUI_ENTRIES) {
          results.push(await runCli([...entry, ...conflictArgs], { lang: "en", ...tty }));
        }
        for (const res of results) {
          expect(res.code).toBe(1);
          expect(res.out).toContain(tEn.error(tEn.resumeNoOverride()));
          expect(res.err).toBe("");
          expect(res.requests).toEqual([]);
        }
        expect(results[1]!.out).toBe(results[0]!.out);
        expect(results[2]!.out).toBe(results[0]!.out);
      }
    },
  );

  it("localizes --resume override conflicts in Chinese identically across all three entries", async () => {
    const tZh = getMessages("zh");
    const results = [];
    for (const [_name, entry] of TUI_ENTRIES) {
      results.push(
        await runCli([...entry, "--resume", "feed0001", "--model-id", "deepseek-v4"], {
          lang: "zh",
        }),
      );
    }
    for (const res of results) {
      expect(res.code).toBe(1);
      expect(res.out).toContain(tZh.error(tZh.resumeNoOverride()));
      expect(res.err).toBe("");
      expect(res.requests).toEqual([]);
    }
    expect(results[1]!.out).toBe(results[0]!.out);
    expect(results[2]!.out).toBe(results[0]!.out);
  });

  it.each([
    [
      "invalid --approve",
      ["--approve", "ask"],
      (t: ReturnType<typeof getMessages>) => t.approveModeInvalid("ask"),
    ],
    [
      "invalid --thinking",
      ["--thinking", "bogus"],
      (t: ReturnType<typeof getMessages>) => t.thinkingInvalid("bogus"),
    ],
  ] as const)(
    "rejects %s identically on stderr before TTY check or server access in English and Chinese",
    async (_label, badArgs, expectedMessage) => {
      for (const lang of ["en", "zh"] as const) {
        const t = getMessages(lang);
        for (const tty of [
          { stdinTty: false, stdoutTty: false },
          { stdinTty: true, stdoutTty: true },
        ]) {
          const results = [];
          for (const [_name, entry] of TUI_ENTRIES) {
            results.push(await runCliGuardingExit([...entry, ...badArgs], { lang, ...tty }));
          }
          for (const res of results) {
            expect(res.code).toBe(1);
            expect(res.out).toBe("");
            expect(res.err).toContain(expectedMessage(t));
            expect(res.requests).toEqual([]);
          }
          expect(results[1]!.err).toBe(results[0]!.err);
          expect(results[2]!.err).toBe(results[0]!.err);
        }
      }
    },
  );

  it.each([
    [
      "unknown option",
      ["--nope"],
      (t: ReturnType<typeof getMessages>) => t.usage.unknownOption("--nope"),
    ],
    [
      "missing option argument",
      ["--server"],
      (t: ReturnType<typeof getMessages>) => t.usage.optionMissingArgument("--server <url>"),
    ],
  ] as const)(
    "reports localized usage error for %s across all three entries before server access",
    async (_label, badArgs, expectedMessage) => {
      for (const lang of ["en", "zh"] as const) {
        const t = getMessages(lang);
        const tuiRes = await runCli(["tui", ...badArgs], { lang });
        const cliRes = await runCli(["cli", ...badArgs], { lang });
        const chatRes = await runCli(["chat", "--tui", ...badArgs], { lang });

        for (const res of [tuiRes, cliRes, chatRes]) {
          expect(res.code).toBe(1);
          expect(res.out).toBe("");
          expect(res.err).toContain(expectedMessage(t));
          expect(res.requests).toEqual([]);
        }
        expect(tuiRes.err).toContain("penguin tui");
        expect(cliRes.err).toBe(tuiRes.err);
        expect(chatRes.err).toContain("penguin chat");
      }
    },
  );
});

describe("TUI entry TTY handoff and option forwarding", () => {
  it("passes the TTY gate and forwards --project-id, --agent-id, and bare --resume identically across all three entries", async () => {
    for (const lang of ["en", "zh"] as const) {
      const t = getMessages(lang);
      const results = [];
      for (const [_name, entry] of TUI_ENTRIES) {
        results.push(
          await runCli([...entry, "--resume", "--project-id", "proj-tui", "--agent-id", "helper"], {
            lang,
            stdinTty: true,
            stdoutTty: true,
          }),
        );
      }

      for (const res of results) {
        expect(res.code).toBe(1);
        expect(res.err).toBe("");
        expect(res.out).toContain(t.error(t.resumeNoSession()));
        expect(res.requests).toEqual([
          {
            method: "GET",
            path: "/api/projects/proj-tui/agents/helper/sessions",
            search: "?order=activity",
          },
        ]);
      }
      expect(results[1]!.out).toBe(results[0]!.out);
      expect(results[2]!.out).toBe(results[0]!.out);
    }
  });

  it("forwards --resume <fragment> and --project-id identically across all three entries on a TTY", async () => {
    const tEn = getMessages("en");
    const results = [];
    for (const [_name, entry] of TUI_ENTRIES) {
      results.push(
        await runCli([...entry, "--resume", "deadbeef", "--project-id", "proj-tui"], {
          lang: "en",
          stdinTty: true,
          stdoutTty: true,
        }),
      );
    }

    for (const res of results) {
      expect(res.code).toBe(1);
      expect(res.out).toBe("");
      expect(res.err).toContain(tEn.client.sessionNotFound("deadbeef", "proj-tui"));
      expect(res.requests).toEqual([
        { method: "GET", path: "/api/projects/proj-tui/agents", search: "" },
        { method: "GET", path: "/api/projects/proj-tui/agents/default_agent/sessions", search: "" },
      ]);
    }
    expect(results[1]!.err).toBe(results[0]!.err);
    expect(results[2]!.err).toBe(results[0]!.err);
  });

  it("forwards --server into connection resolution identically across all three entries on a TTY", async () => {
    for (const lang of ["en", "zh"] as const) {
      const t = getMessages(lang);
      const results = [];
      for (const [_name, entry] of TUI_ENTRIES) {
        results.push(
          await runCli([...entry, "--server", "not-a-url"], {
            lang,
            stdinTty: true,
            stdoutTty: true,
          }),
        );
      }

      for (const res of results) {
        expect(res.code).toBe(1);
        expect(res.out).toBe("");
        expect(res.err).toContain(t.client.invalidServerUrl("not-a-url"));
        expect(res.requests).toEqual([]);
      }
      expect(results[1]!.err).toBe(results[0]!.err);
      expect(results[2]!.err).toBe(results[0]!.err);
    }
  });
});
