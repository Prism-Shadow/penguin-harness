import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ScreenLocale, ToolTranscriptItem, TranscriptItem } from "../src/screen/types.js";

function stubTerminal(): Terminal & { send: (data: string) => void } {
  let onInput: ((data: string) => void) | undefined;
  const fns =
    "write moveBy hideCursor showCursor clearLine clearFromCursor clearScreen setTitle setProgress setProgramStatus";
  return {
    ...(Object.fromEntries(fns.split(" ").map((k) => [k, () => {}])) as unknown as Terminal),
    columns: 90,
    rows: 28,
    kittyProtocolActive: false,
    start: (cb) => void (onInput = cb),
    stop: () => void (onInput = undefined),
    drainInput: async () => {},
    send: (data) => onInput?.(data),
  };
}

const t = (id: string, name: string, summary?: string, extra: Partial<ToolTranscriptItem> = {}) =>
  ({
    id,
    kind: "tool",
    name,
    status: "done",
    ...(summary !== undefined ? { summary } : {}),
    ...extra,
  }) as TranscriptItem;
const makeView = (color = false, locale: ScreenLocale = "en") =>
  new TranscriptView(null, {
    theme: createScreenTheme(color),
    copy: getScreenCopy(locale),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 400,
    maxStoredToolLines: 2000,
  });
const plain = (v: TranscriptView, w = 80) => stripTerminalSequences(v.render(w).join("\n"));
const count = (s: string, needle: string) => s.split(needle).length - 1;
const screens: PenguinTuiScreen[] = [];
afterEach(async () => {
  while (screens.length) await screens.pop()!.dispose();
});

describe("read-only tool group summaries", () => {
  it("groups concisely, dedupes exact & long prefix/suffix paths, and toggles Ctrl+O", () => {
    const term = stubTerminal();
    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Inspect." },
      t("r1", "read_file", "src/a.ts", { output: "alpha-body" }),
      t("r2", "read_file", "src/a.ts", { output: "dup-body" }),
      t("r3", "read_file", "src/b.ts", { output: "beta-body" }),
      t("s1", "grep", '({"pattern":"render","path":"src"}', { output: "a.ts:1" }),
      t("s2", "grep", '{"pattern":"render","path":"src"}', { output: "a.ts:2" }),
      { id: "a1", kind: "assistant", text: "Done." },
    ];
    const screen = createTuiScreen({ terminal: term, color: false, initialState: { items } });
    screens.push(screen);
    screen.start();
    const body = () => {
      const p = screen.getRenderedLines(90).map(stripTerminalSequences);
      const cut = p.findIndex((l) => l.startsWith("─"));
      return (cut === -1 ? p : p.slice(0, cut)).join("\n");
    };
    const collapsed = body();
    expect(collapsed).toMatch(/^  Read src\/a\.ts, src\/b\.ts  Ctrl\+O\n  Search render \(src\)/m);
    expect(count(collapsed, "src/a.ts")).toBe(1);
    expect(count(collapsed, "Ctrl+O")).toBe(1);
    expect(collapsed).not.toContain("alpha-body");

    term.send("\x0f");
    const expanded = body();
    expect(expanded).toMatch(/alpha-body[\s\S]*dup-body/);
    expect(count(expanded, "Ctrl+O to collapse")).toBe(1);
    term.send("\x0f");
    expect(body()).toBe(collapsed);

    const pfx = "packages/cli/src/tui/screen/very-long-shared-directory-name";
    const sfx = "src/tui/screen/very-long-shared-nested-directory/index.ts";
    const v = makeView();
    const ofPaths = (paths: string[]) => (
      v.setItems(paths.map((p, i) => t(`p${i}`, "read_file", p))),
      plain(v)
    );
    expect(ofPaths([`${pfx}/alpha.ts`, `${pfx}/beta.ts`, `${pfx}/alpha.ts`])).toContain(
      "(+1 more)",
    );
    expect(ofPaths([`apps/service-alpha/${sfx}`, `apps/service-beta/${sfx}`])).toContain(
      "(+1 more)",
    );
    expect(ofPaths([`${pfx}/alpha.ts`, `${pfx}/alpha.ts`])).not.toContain("more)");
  });

  it("parses JSON previews, queries, nested/escaped strings, arrays, and targetless fallbacks", () => {
    const v = makeView();
    const nested =
      '({"note":"{\\"query\\":\\"wrong\\"}","nested":{"query":"inner"},"query":"say \\"hi\\"","x":"cut';
    v.setItems([
      t("l1", "list_dir", '({"path":"packages/cli/src"}'),
      t("l2", "glob", '({"pattern":"*.test.ts","path":"packages/cli"})'),
      t("s1", "grep", '({"pattern":"a\\\\","x":"cut'),
      t("s2", "rg", nested),
      t("r1", "read_files", '({"paths":["src/x.ts","src/y.ts"]})'),
    ]);
    const out = plain(v, 140);
    expect(out).toMatch(
      /^  List packages\/cli\/src, \*\.test\.ts  Ctrl\+O\n  Search a\\, say "hi"\n  Read src\/x\.ts, src\/y\.ts/m,
    );
    expect(out).not.toMatch(/wrong|inner/);
    v.setItems([t("e1", "list_dir", ""), t("e2", "list_dir", "({})")]);
    expect(plain(v)).toContain("2 lists");
    expect(plain(v)).not.toContain("({})");
  });

  it("preserves explicit search path/dir scope, dedupes query+scope, and keeps single fields", () => {
    const v = makeView();
    v.setItems([
      t("s1", "grep", '({"query":"needle","path":"src/cli"})'),
      t("s2", "rg", '{"pattern":"needle","dir":"src/cli"}'),
      t("s3", "grep", '({"query":"needle","path":"src/server"}'),
      t("s4", "grep", '{"query":"needle"}'),
    ]);
    const scoped = plain(v, 140);
    expect(scoped).toContain("Search needle (src/cli), needle (src/server), needle  Ctrl+O");
    expect(count(scoped, "needle (src/cli)")).toBe(1);

    v.setItems([
      t("p1", "grep", '{"path":"src/only"}'),
      t("p2", "rg", '{"dir":"src/only"}'),
      t("p3", "grep", '{"query":"solo"}'),
      t("p4", "grep", "plain-term"),
    ]);
    expect(plain(v, 140)).toContain("Search src/only, solo, plain-term  Ctrl+O");
  });

  it("respects origin, non-read, status, diff, shell/MCP, and thinking boundaries", () => {
    const v = makeView();
    v.setItems([
      t("m1", "read_file", "src/main.ts", { output: "1" }),
      t("sa1", "read_file", "src/sa.ts", { origin: "agent-1", output: "1" }),
      t("sa2", "read_file", "src/sb.ts", { origin: "agent-1", output: "2" }),
      t("sb1", "read_file", "src/sc.ts", { origin: "agent-2", output: "3" }),
      t("e1", "edit_file", "src/main.ts", { output: "-a\n+b" }),
      t("sh1", "exec_command", "$ cat src/a.ts", { output: "a" }),
      t("mcp", "mcp__fs__read_file", "src/m.ts", { output: "m" }),
      t("err", "read_file", "src/err.ts", { status: "error" }),
      t("run", "read_file", "src/live.ts", { status: "running" }),
      { id: "st", kind: "user", text: "steer", steering: true },
      t("df", "read_file", "src/p.diff", { output: "-a\n+b", isDiff: true }),
    ]);
    const out = plain(v, 100);
    for (const s of [
      "[agent-1] Read src/sa.ts, src/sb.ts",
      "Read src/main.ts (1 line)",
      "[agent-2] Read src/sc.ts (1 line)",
      "$ cat src/a.ts",
      "mcp__fs__read_file src/m.ts",
      "Read src/p.diff (2 lines)",
    ])
      expect(out).toContain(s);
    expect(out).toMatch(/Read src\/err\.ts\n\s*error/);
    expect(out).toMatch(/Read src\/live\.ts\n\s*running/);

    v.setItems([
      t("t1", "read_file", "src/1.ts", { output: "a" }),
      { id: "th", kind: "assistant", text: "", thinking: "Checking." },
      t("t2", "read_file", "src/2.ts", { output: "b" }),
    ]);
    expect(plain(v)).toContain("Read src/1.ts, src/2.ts  Ctrl+O");
    v.updateRenderOptions({ thinkingVisible: true });
    expect(plain(v)).toMatch(/Read src\/1\.ts \(1 line\)[\s\S]*Checking\./);
  });

  it("handles live upsertItem, removeItem, setItems, clearItems, and cached line identity", () => {
    const v = makeView();
    v.upsertItem(t("t1", "read_file", "src/a.ts", { output: "1" }));
    v.upsertItem(t("t2", "read_file", "src/b.ts", { status: "running" }));
    expect(plain(v)).toMatch(/Read src\/b\.ts\n\s*running/);
    v.upsertItem(t("t2", "read_file", "src/b.ts", { output: "2" }));
    v.upsertItem(t("t3", "grep", "foo"));
    expect(plain(v)).toMatch(/^  Read src\/a\.ts, src\/b\.ts  Ctrl\+O\n  Search foo/m);
    v.upsertItem({ id: "a1", kind: "assistant", text: "Part 1", streaming: true });
    const f1 = v.render(80);
    v.upsertItem({ id: "a1", kind: "assistant", text: "Part 1 and 2", streaming: false });
    expect(v.render(80)[0]).toBe(f1[0]);
    v.upsertItem(t("t2", "read_file", "src/b.ts", { status: "error" }));
    expect(plain(v)).toMatch(/Read src\/b\.ts\n\s*error/);
    v.removeItem("t2");
    expect(plain(v)).toContain("Read src/a.ts  Ctrl+O");
    v.setItems([
      t("x1", "list_dir", "src"),
      t("x1", "list_dir", "src"),
      t("x2", "list_dir", "test"),
    ]);
    expect(plain(v)).toContain("List src, test  Ctrl+O");
    v.clearItems();
    expect(plain(v)).toBe("");
  });

  it("handles CJK, ZH/EN, NO_COLOR without ANSI resets, color mode, and hostile inputs", () => {
    const v = makeView(false, "en");
    v.setItems([
      t("r1", "read_file", "packages/cli/src/很长的中文目录名/示例甲文件路径.ts"),
      t("r2", "read_file", "packages/cli/src/很长的中文目录名/示例乙文件路径.ts"),
      t("s1", "grep", '({"pattern":"配置加载逻辑","path":"packages/cli/src"})'),
    ]);
    for (const locale of ["en", "zh"] as const) {
      v.updateRenderOptions({ copy: getScreenCopy(locale) });
      for (const w of [4, 12, 16, 24, 48, 80]) {
        const lines = v.render(w);
        expect(lines.join("\n")).not.toContain("\x1b");
        for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(w);
      }
    }
    expect(v.render(80).join("\n")).toMatch(
      / 读取 [\s\S]* 搜索 配置加载逻辑 \(packages\/cli\/src\)/,
    );

    const colored = makeView(true, "en");
    colored.setItems([
      t("c1", "read_file", "a.ts"),
      t("c2", "read_file", "b.ts"),
      t("c3", "grep", '{"pattern":"render","path":"src"}'),
    ]);
    const coloredLines = colored.render(80);
    const coloredRaw = coloredLines.join("\n");
    const coloredPlain = stripTerminalSequences(coloredRaw);
    expect(coloredPlain).toContain("Read a.ts, b.ts  Ctrl+O");
    expect(coloredPlain).toContain(" Search render (src)");
    expect(coloredRaw).toMatch(
      /\x1b\[1mRead\x1b\[0m(?:\x1b\[48;[0-9;]+m)? \x1b\[[0-9;]+ma\.ts\x1b\[39m, \x1b\[[0-9;]+mb\.ts\x1b\[39m/,
    );
    for (const w of [4, 12, 24, 48, 80]) {
      for (const line of colored.render(w)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(w);
      }
    }

    // Secrets in grouped targets (including JSON-escaped tokens) are redacted before display.
    const secretView = makeView(true, "en");
    secretView.setItems([
      t("sec1", "grep", '{"pattern":"sk-proj-secret1234567890abcdef","path":"src"}'),
      t("sec2", "grep", '{"pattern":"\\u0073k-live-escaped1234567890abc","path":"test"}'),
    ]);
    const secretPlain = plain(secretView, 120);
    expect(secretPlain).not.toContain("secret1234567890abcdef");
    expect(secretPlain).not.toContain("escaped1234567890abc");
    expect(secretPlain).toContain("[REDACTED] (src)");
    expect(secretPlain).toContain("[REDACTED] (test)");

    v.updateRenderOptions({ copy: getScreenCopy("en") });
    const bad = "\x1b]0;PWN\x07agent-1\u202e";
    const h1 = '({"__proto__":{"x":"1"},"file_path":"src/\\u001b]0;PWN\\u0007\\u202esafe.ts"})';
    v.setItems([
      t("h1", "read_file", h1, { origin: bad }),
      t("h2", "grep", '({"pattern":"find\\u001b[2Jme","x":"cut', { origin: bad }),
      t("h3", "list_dir", '({"path":"src/\\u009b31mdir"})', { origin: bad }),
    ]);
    const raw = v.render(100).join("\n");
    expect(raw).not.toMatch(/[\x1b\x07\x9b\u202e]/);
    expect(raw).toMatch(/\[agent-1\] Read src\/safe\.ts[\s\S]* Search findme[\s\S]* List src\/dir/);
  });
});
