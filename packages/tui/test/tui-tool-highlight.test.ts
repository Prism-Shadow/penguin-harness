/**
 * Accessible Bash and tool execution syntax/output highlighting, secret redaction,
 * input bounding, incremental visible-window caching, and 2ms budget fallback.
 *
 * Scenarios:
 * - Given Bash commands with wrappers, env assignments, keywords, flags (`--flag=val`), strings
 *   with `$VAR` interpolation, file paths with `:line:col`, redirects/operators, numbers, and
 *   comments, when highlighted via `markdown/highlight.ts` and `tool-highlight.ts`, each token
 *   category gets distinct contrast-safe styling without misclassifying argument words as shell
 *   keywords, while preserving exact plain-text geometry and zero SGR bleed at EOL.
 * - Given JSON/JSONC/JSONL, unified diffs, and bracketed execution markers (`[WARN]`,
 *   `[exit code: 2]`, `[REDACTED]`), when highlighted in Markdown code blocks or tool output,
 *   JSON keys differ from string values, diffs color headers/hunks/add/remove/context cleanly,
 *   and bracketed status markers are never misclassified as JSON.
 * - Given expanded and collapsed tool outputs (Vitest/Cargo/Pytest PASS/FAIL/WARN/ERROR, exit
 *   markers, grep `path:line:col:`, compiler `path(line,col): error TS...`, `read_file` source
 *   with extension inference and line-number gutters, apostrophes, and rate/acronym pairs like
 *   `PASS/FAIL` or `18.4 KiB/s`), when highlighted, every semantic cue is highlighted cleanly
 *   while preserving explicit text/symbol indicators (WCAG 2.2) and exact plain-text geometry.
 * - Given truecolor dark/light, 256-color dark/light, basic 16-color, and `NO_COLOR` themes,
 *   when highlighting headers, collapsed rows, and expanded output, truecolor dark stays bright
 *   (luma > 135), truecolor light stays deep (luma < 125), 256 emits `38;5;` only, basic emits
 *   standard SGR only, `NO_COLOR` emits zero escapes, and no line leaves open SGR at EOL.
 * - Given untrusted inputs carrying CSI/OSC/DCS/C1 escapes, bidi overrides, multi-line and
 *   streaming PEM private keys, API keys/JWTs/auth headers/URL credentials/CLI secret flags,
 *   safe placeholders (`${VAR}`, `<token>`, `DEEPSEEK_API_KEY`), and 100 KiB single-line blobs,
 *   when passed through `boundToolLines`, `formatToolHeader`, and highlighters (including under
 *   an already-exhausted 2ms budget), controls are stripped, secrets are redacted, placeholders
 *   survive, and huge lines are strictly bounded.
 * - Given incremental streaming updates, sliding ring-buffer shifts, stateful multi-line comments,
 *   deterministic 2ms budget exhaustion (between lines and mid-line), and a 10k-tool history pool
 *   with 4 concurrent streams, when rendering visible windows, unchanged lines reuse cached strings
 *   in O(1), budget exhaustion falls back to sanitized plain text without poisoning the cache,
 *   and pool memory stays strictly bounded.
 */
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import {
  createHighlightBudget,
  highlightCodeBlock,
  highlightCodeLine,
  isLikelyPathToken,
  resolveHighlightLanguage,
} from "../src/screen/markdown/highlight.js";
import { createScreenTheme } from "../src/screen/theme.js";
import {
  ToolHighlightCachePool,
  ToolOutputHighlightCache,
} from "../src/screen/tool-highlight-cache.js";
import {
  createToolHighlightPalette,
  highlightBashCommand,
  highlightCollapsedToolRow,
  highlightPathText,
  highlightToolHeaderParts,
  highlightToolOutputLine,
  highlightToolTarget,
  inferLanguageFromPath,
  isLikelyJsonLine,
} from "../src/screen/tool-highlight.js";
import {
  MAX_STORED_TOOL_LINE_CHARS,
  REDACTED_PEM_BLOCK,
  REDACTED_TOKEN,
  sanitizeAndRedactLine,
  sanitizeAndRedactLines,
  sanitizeAndRedactSingleLine,
} from "../src/screen/tool-redact.js";
import {
  boundToolLines,
  formatToolHeader,
  summarizeToolOutput,
} from "../src/screen/tool-summary.js";

interface StyleState {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  fg: string | null;
}

const SGR_RE = /\x1b\[([0-9;]*)m/g;

function applySgr(state: StyleState, params: string): void {
  if (params === "") {
    state.bold = state.dim = state.italic = state.underline = false;
    state.fg = null;
    return;
  }
  const parts = params.split(";");
  for (let i = 0; i < parts.length; i += 1) {
    const code = parts[i] === "" ? 0 : Number.parseInt(parts[i]!, 10);
    if (code === 0) {
      state.bold = state.dim = state.italic = state.underline = false;
      state.fg = null;
    } else if (code === 1) {
      state.bold = true;
    } else if (code === 2) {
      state.dim = true;
    } else if (code === 3) {
      state.italic = true;
    } else if (code === 4) {
      state.underline = true;
    } else if (code === 21) {
      state.bold = false;
    } else if (code === 22) {
      state.bold = false;
      state.dim = false;
    } else if (code === 23) {
      state.italic = false;
    } else if (code === 24) {
      state.underline = false;
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
      state.fg = String(code);
    } else if (code === 38 && parts[i + 1] === "5" && parts[i + 2] !== undefined) {
      state.fg = `38;5;${parts[i + 2]}`;
      i += 2;
    } else if (code === 38 && parts[i + 1] === "2" && parts[i + 4] !== undefined) {
      state.fg = `38;2;${parts[i + 2]};${parts[i + 3]};${parts[i + 4]}`;
      i += 4;
    } else if (code === 39) {
      state.fg = null;
    }
  }
}

function styleAt(line: string, needle: string): StyleState {
  const plain = stripTerminalSequences(line);
  const targetIdx = plain.indexOf(needle);
  if (targetIdx < 0) throw new Error(`Needle "${needle}" not found in "${plain}"`);
  const state: StyleState = { bold: false, dim: false, italic: false, underline: false, fg: null };
  let vis = 0;
  for (let i = 0; i < line.length;) {
    if (line[i] === "\x1b" && line[i + 1] === "[") {
      SGR_RE.lastIndex = i;
      const m = SGR_RE.exec(line);
      if (m && m.index === i) {
        applySgr(state, m[1]!);
        i += m[0].length;
        continue;
      }
    }
    if (vis === targetIdx) return { ...state };
    vis += 1;
    i += 1;
  }
  throw new Error(`Unreachable index for "${needle}"`);
}

function assertCleanEol(line: string): void {
  const state: StyleState = { bold: false, dim: false, italic: false, underline: false, fg: null };
  for (const m of line.matchAll(SGR_RE)) applySgr(state, m[1]!);
  expect(state).toEqual({ bold: false, dim: false, italic: false, underline: false, fg: null });
}

function rgbLuma(fg: string | null): number {
  const m = /^38;2;(\d+);(\d+);(\d+)$/.exec(fg ?? "");
  if (!m) throw new Error(`Expected truecolor fg, got: ${String(fg)}`);
  return 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
}

describe("Bash and tool execution syntax/output highlighting", () => {
  it("highlights Bash commands, wrappers, env vars, flags, strings, paths, redirects, and keywords without false keyword matches", () => {
    const dark = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const palette = createToolHighlightPalette(dark);

    const cmd =
      "NODE_ENV=test PORT=3000 sudo -E pnpm --filter=@prismshadow/penguin-tui exec vitest run \"hello $USER\" ./src/app.ts:18:5 2>&1 | rg -n 'PASS' packages/tui/src/ # check";
    const res = highlightBashCommand(cmd, palette);
    expect(res.budgetDegraded).toBe(false);
    expect(res.lengthBounded).toBe(false);
    expect(stripTerminalSequences(res.line)).toBe(cmd);
    assertCleanEol(res.line);

    const envStyle = styleAt(res.line, "NODE_ENV");
    const numStyle = styleAt(res.line, "3000");
    const sudoStyle = styleAt(res.line, "sudo");
    const pnpmStyle = styleAt(res.line, "pnpm");
    const rgStyle = styleAt(res.line, "rg");
    const flagStyle = styleAt(res.line, "--filter");
    const execArgStyle = styleAt(res.line, "exec");
    const strStyle = styleAt(res.line, '"hello ');
    const interpStyle = styleAt(res.line, "$USER");
    const pathStyle = styleAt(res.line, "./src/app.ts");
    const lineNumStyle = styleAt(res.line, "18");
    const redirStyle = styleAt(res.line, "2>&1");
    const commentStyle = styleAt(res.line, "# check");

    // Distinct semantic categories across commands, strings, paths, flags, numbers, operators, comments.
    expect(sudoStyle.fg).toBe(pnpmStyle.fg);
    expect(rgStyle.fg).toBe(pnpmStyle.fg);
    expect(
      new Set([pnpmStyle.fg, flagStyle.fg, strStyle.fg, pathStyle.fg, numStyle.fg, commentStyle.fg])
        .size,
    ).toBe(6);
    expect(envStyle.fg).toBe(flagStyle.fg);
    expect(interpStyle.fg).toBe(flagStyle.fg);
    expect(lineNumStyle.fg).toBe(numStyle.fg);
    expect(redirStyle.fg).toBeTruthy();
    // `exec` after `pnpm` is an argument, NOT a shell keyword.
    expect(execArgStyle.fg).toBeNull();

    // Control-flow keywords at command position ARE highlighted, including `for ... in ...; do ...; done`.
    const loop = "for f in src/*.ts; do export COUNT=2; echo $f 2>/dev/null; done";
    const loopStyled = highlightBashCommand(loop, palette).line;
    expect(stripTerminalSequences(loopStyled)).toBe(loop);
    assertCleanEol(loopStyled);
    const forStyle = styleAt(loopStyled, "for");
    expect(styleAt(loopStyled, "in").fg).toBe(forStyle.fg);
    expect(styleAt(loopStyled, "do").fg).toBe(forStyle.fg);
    expect(styleAt(loopStyled, "export").fg).toBe(forStyle.fg);
    expect(styleAt(loopStyled, "done").fg).toBe(forStyle.fg);
    expect(styleAt(loopStyled, "echo").fg).toBe(pnpmStyle.fg);
    expect(styleAt(loopStyled, "src/*.ts").fg).toBe(pathStyle.fg);
    expect(styleAt(loopStyled, "/dev/null").fg).toBe(pathStyle.fg);
    expect(forStyle.fg).not.toBe(pnpmStyle.fg);

    // Command substitution `$(...)` resets command position inside subshell.
    const sub = "echo $(git status --short)";
    const subStyled = highlightBashCommand(sub, palette).line;
    expect(styleAt(subStyled, "echo").fg).toBe(pnpmStyle.fg);
    expect(styleAt(subStyled, "git").fg).toBe(pnpmStyle.fg);
    expect(styleAt(subStyled, "--short").fg).toBe(flagStyle.fg);

    // Fenced Markdown `bash` and `json` code blocks reuse `markdown/highlight.ts` cleanly.
    expect(resolveHighlightLanguage("bash")).toBe("shell");
    expect(resolveHighlightLanguage("jsonl")).toBe("json");
    expect(resolveHighlightLanguage("patch")).toBe("diff");
    const mdBash = highlightCodeBlock("git status --short\n# done", "bash", palette);
    expect(mdBash.map(stripTerminalSequences)).toEqual(["git status --short", "# done"]);
    expect(styleAt(mdBash[0]!, "git").fg).toBe(pnpmStyle.fg);
    expect(styleAt(mdBash[1]!, "# done").fg).toBe(commentStyle.fg);
  });

  it("highlights JSON/JSONC/JSONL and unified diffs cleanly without misclassifying bracketed status markers as JSON", () => {
    const dark = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const palette = createToolHighlightPalette(dark);

    const jsonBlock = [
      "{",
      '  "status": "ok",',
      '  "count": 42,',
      '  "ratio": -0.5,',
      '  "active": true,',
      '  "error": null /* block',
      "     comment */",
      "}",
    ].join("\n");
    const highlighted = highlightCodeBlock(jsonBlock, "jsonc", palette);
    expect(highlighted.map(stripTerminalSequences)).toEqual(jsonBlock.split("\n"));
    for (const line of highlighted) assertCleanEol(line);

    const keyStyle = styleAt(highlighted[1]!, '"status"');
    const valStyle = styleAt(highlighted[1]!, '"ok"');
    const numStyle = styleAt(highlighted[2]!, "42");
    const boolStyle = styleAt(highlighted[4]!, "true");
    const commentStart = styleAt(highlighted[5]!, "/* block");
    const commentCont = styleAt(highlighted[6]!, "comment */");
    expect(keyStyle.fg).not.toBe(valStyle.fg);
    expect(
      new Set([keyStyle.fg, valStyle.fg, numStyle.fg, boolStyle.fg, commentStart.fg]).size,
    ).toBe(5);
    expect(commentCont.fg).toBe(commentStart.fg);

    // Truncated streaming JSON line highlights safely without throwing.
    const partial = highlightCodeLine('{"path":"packages/tui/src/a', "json", palette);
    expect(stripTerminalSequences(partial.line)).toBe('{"path":"packages/tui/src/a');
    assertCleanEol(partial.line);

    // Bracketed status markers are NOT JSON; real JSON/JSONL lines ARE JSON.
    expect(isLikelyJsonLine("[exit code: 2]")).toBe(false);
    expect(isLikelyJsonLine("[WARN] config missing")).toBe(false);
    expect(isLikelyJsonLine("[REDACTED]")).toBe(false);
    expect(isLikelyJsonLine('{"level":"info","ok":true}')).toBe(true);
    expect(isLikelyJsonLine('["a", 1, true]')).toBe(true);

    // Unified diffs highlight headers, hunks, additions, removals, and non-dim context.
    const diffSrc = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,3 +1,3 @@",
      " const a = 1;",
      "-const b = 2;",
      "+const b = 3;",
    ].join("\n");
    const diffOut = highlightCodeBlock(diffSrc, "diff", palette);
    expect(diffOut.map(stripTerminalSequences)).toEqual(diffSrc.split("\n"));
    for (const line of diffOut) assertCleanEol(line);
    expect(styleAt(diffOut[0]!, "diff --git").bold).toBe(true);
    expect(styleAt(diffOut[3]!, "@@").fg).toBeTruthy();
    expect(styleAt(diffOut[4]!, "const a").dim).toBe(false);
    expect(styleAt(diffOut[5]!, "-const b").fg).not.toBe(styleAt(diffOut[6]!, "+const b").fg);
  });

  it("highlights expanded and collapsed tool outputs (PASS/FAIL, diagnostics, grep, read_file, headers) while keeping WCAG text intact", () => {
    const dark = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const palette = createToolHighlightPalette(dark);

    const sampleLines = [
      "PASS packages/tui/test/tui-tool-group.test.ts (6 tests) 45ms",
      "FAIL packages/tui/test/tui-app.test.ts (1 failed | 13 passed)",
      "src/app.ts(18,5): error TS2322: Type 'string' is not assignable to 'number'.",
      "packages/tui/src/screen/tool-group.ts:42:10:const x = 1;",
      "[WARN] Can't find module 'missing-mod' (18.4 KiB/s, PASS/FAIL, HTTP/1.1)",
      "test result: ok. 14 passed; 0 failed; 1 skipped; finished in 0.12s",
      "[exit code: 2]",
      "[exit code: 0]",
      '{"event":"done","ms":12,"ok":true}',
      "$ git diff --stat src/app.ts",
    ];
    for (const raw of sampleLines) {
      const res = highlightToolOutputLine(raw, { toolName: "exec_command" }, palette);
      expect(stripTerminalSequences(res.line)).toBe(raw);
      assertCleanEol(res.line);
    }

    // PASS vs FAIL vs WARN vs path vs number styling.
    const passLine = highlightToolOutputLine(sampleLines[0]!, {}, palette).line;
    const failLine = highlightToolOutputLine(sampleLines[1]!, {}, palette).line;
    const diagLine = highlightToolOutputLine(sampleLines[2]!, {}, palette).line;
    const warnLine = highlightToolOutputLine(sampleLines[4]!, {}, palette).line;
    const cargoLine = highlightToolOutputLine(sampleLines[5]!, {}, palette).line;

    expect(styleAt(passLine, "PASS")).toMatchObject({ bold: true });
    expect(styleAt(passLine, "packages/tui/test/tui-tool-group.test.ts").fg).toBeTruthy();
    expect(styleAt(passLine, "45ms").fg).toBeTruthy();
    expect(styleAt(failLine, "FAIL")).toMatchObject({ bold: true });
    expect(styleAt(failLine, "FAIL").fg).not.toBe(styleAt(passLine, "PASS").fg);
    expect(styleAt(failLine, "passed").fg).toBe(styleAt(passLine, "PASS").fg);
    expect(styleAt(diagLine, "error TS2322")).toMatchObject({ bold: true });
    expect(styleAt(diagLine, "src/app.ts").fg).toBe(
      styleAt(passLine, "packages/tui/test/tui-tool-group.test.ts").fg,
    );
    expect(styleAt(diagLine, "'string'").fg).toBeTruthy();

    // Apostrophe in `Can't` does NOT swallow the rest of the line; `PASS/FAIL` & `KiB/s` & `HTTP/1.1` are not paths.
    expect(isLikelyPathToken("PASS/FAIL")).toBe(false);
    expect(isLikelyPathToken("KiB/s")).toBe(false);
    expect(isLikelyPathToken("HTTP/1.1")).toBe(false);
    expect(isLikelyPathToken("src/app.ts")).toBe(true);
    expect(styleAt(warnLine, "[WARN]")).toMatchObject({ bold: true });
    expect(styleAt(warnLine, "'missing-mod'").fg).toBe(styleAt(diagLine, "'string'").fg);
    expect(styleAt(warnLine, "PASS").fg).toBe(styleAt(passLine, "PASS").fg);
    expect(styleAt(warnLine, "FAIL").fg).toBe(styleAt(failLine, "FAIL").fg);
    expect(styleAt(cargoLine, "ok").fg).toBe(styleAt(passLine, "PASS").fg);
    expect(styleAt(cargoLine, "skipped").fg).toBe(styleAt(warnLine, "[WARN]").fg);

    // `read_file` infers code language from path and handles line-number gutters.
    expect(inferLanguageFromPath("packages/tui/src/screen/tool-group.ts:12")).toBe("ts");
    expect(inferLanguageFromPath("scripts/check.py")).toBe("python");
    const tsGutter = "  12 | export const retries = 3;";
    const tsOut = highlightToolOutputLine(
      tsGutter,
      { toolName: "read_file", summary: "packages/tui/src/app.ts" },
      palette,
    ).line;
    expect(stripTerminalSequences(tsOut)).toBe(tsGutter);
    assertCleanEol(tsOut);
    expect(styleAt(tsOut, "export").fg).toBeTruthy();
    expect(styleAt(tsOut, "3").fg).toBeTruthy();

    // Collapsed summary rows cover diff, danger, plain, and dim (contiguous command preview) tones.
    const testBounded = boundToolLines(["Tests  2 failed | 26 passed (28)"], 20, 4);
    const testSummary = summarizeToolOutput(
      { name: "exec_command", summary: "$ pnpm test", status: "done" },
      testBounded,
      "en",
    );
    expect(testSummary.rows[0]?.tone).toBe("dim");
    const collapsedPreview = highlightCollapsedToolRow(testSummary.rows[0]!, palette);
    expect(stripTerminalSequences(collapsedPreview.line)).toBe("Tests  2 failed | 26 passed (28)");
    expect(styleAt(collapsedPreview.line, "failed").fg).toBe(styleAt(failLine, "FAIL").fg);
    expect(styleAt(collapsedPreview.line, "passed").fg).toBe(styleAt(passLine, "PASS").fg);

    const collapsedPlain = highlightCollapsedToolRow(
      { text: "Tests 2 failed | 26 passed (28)", tone: "plain" },
      palette,
    );
    expect(stripTerminalSequences(collapsedPlain.line)).toBe("Tests 2 failed | 26 passed (28)");
    expect(styleAt(collapsedPlain.line, "failed").fg).toBe(styleAt(failLine, "FAIL").fg);
    expect(styleAt(collapsedPlain.line, "passed").fg).toBe(styleAt(passLine, "PASS").fg);

    const collapsedDanger = highlightCollapsedToolRow(
      { text: "permission denied while opening /etc/shadow", tone: "danger" },
      palette,
    );
    expect(styleAt(collapsedDanger.line, "permission").fg).toBe(styleAt(failLine, "FAIL").fg);
    expect(styleAt(collapsedDanger.line, "/etc/shadow").fg).toBe(
      styleAt(diagLine, "src/app.ts").fg,
    );

    const collapsedDiff = highlightCollapsedToolRow(
      { text: "+export const ok = true;", tone: "diff" },
      palette,
    );
    expect(styleAt(collapsedDiff.line, "+export").fg).toBe(styleAt(passLine, "PASS").fg);

    const collapsedDim = highlightCollapsedToolRow(
      { text: "plain secondary line", tone: "dim" },
      palette,
    );
    expect(styleAt(collapsedDim.line, "plain").fg).toBeTruthy();
    expect(styleAt(collapsedDim.line, "plain").dim).toBe(false);

    // Header highlighting covers exec_command (desc + command), read_file, and MCP JSON calls.
    const execHeader = formatToolHeader(
      { name: "exec_command", summary: "Run tests ($ pnpm test --run)" },
      "en",
    );
    const styledExec = highlightToolHeaderParts(execHeader, { name: "exec_command" }, palette);
    expect(stripTerminalSequences(styledExec.primary)).toBe("Run tests");
    expect(stripTerminalSequences(styledExec.secondary!)).toBe("pnpm test --run");
    expect(styleAt(styledExec.secondary!, "pnpm").fg).toBeTruthy();
    expect(styleAt(styledExec.secondary!, "--run").fg).toBeTruthy();

    const readHeader = formatToolHeader({ name: "read_file", summary: "src/config.ts" }, "en");
    const styledRead = highlightToolHeaderParts(readHeader, { name: "read_file" }, palette);
    expect(stripTerminalSequences(styledRead.primary)).toBe("Read src/config.ts");
    expect(styleAt(styledRead.primary, "src/config.ts").fg).toBeTruthy();

    const mcpHeader = formatToolHeader(
      { name: "mcp__db__query", summary: '({"sql":"SELECT 1","limit":10})' },
      "en",
    );
    const styledMcp = highlightToolHeaderParts(mcpHeader, { name: "mcp__db__query" }, palette);
    expect(stripTerminalSequences(styledMcp.primary)).toBe(
      'mcp__db__query({"sql":"SELECT 1","limit":10})',
    );
    expect(styleAt(styledMcp.primary, '"sql"').fg).not.toBe(
      styleAt(styledMcp.primary, '"SELECT 1"').fg,
    );

    // Target helper highlights read/list paths and scoped search queries cleanly.
    const scopedTarget = highlightToolTarget("search", "needle (src/cli)", palette);
    expect(stripTerminalSequences(scopedTarget)).toBe("needle (src/cli)");
    expect(styleAt(scopedTarget, "needle").fg).not.toBe(styleAt(scopedTarget, "src/cli").fg);
    const pathTarget = highlightPathText("src/app.ts:10:2", palette);
    expect(stripTerminalSequences(pathTarget)).toBe("src/app.ts:10:2");
    assertCleanEol(pathTarget);
  });

  it("adapts cleanly across truecolor dark/light, 256-color dark/light, basic 16-color, and NO_COLOR with calibrated contrast", () => {
    const sample = 'git status --short "ok" src/app.ts 42 # note';
    const outSample = "PASS FAIL [WARN] src/app.ts:12 45ms";

    const darkTc = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const lightTc = createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" });
    const dark256 = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
    const light256 = createScreenTheme(true, { colorDepth: "256", appearance: "light" });
    const basic = createScreenTheme(true, { colorDepth: "basic", appearance: "dark" });
    const noColor = createScreenTheme(false);

    const dCmd = highlightBashCommand(sample, darkTc).line;
    const lCmd = highlightBashCommand(sample, lightTc).line;
    const dOut = highlightToolOutputLine(outSample, {}, darkTc).line;
    const lOut = highlightToolOutputLine(outSample, {}, lightTc).line;

    // Geometry is identical across dark, light, and NO_COLOR.
    expect(stripTerminalSequences(dCmd)).toBe(sample);
    expect(stripTerminalSequences(lCmd)).toBe(sample);
    expect(highlightBashCommand(sample, noColor).line).toBe(sample);
    expect(highlightToolOutputLine(outSample, {}, noColor).line).toBe(outSample);
    expect(highlightBashCommand(sample, noColor).line).not.toContain("\x1b");
    expect(highlightToolOutputLine(outSample, {}, noColor).line).not.toContain("\x1b");

    // Contrast calibration: dark foregrounds bright (luma > 135), light foregrounds deep (luma < 125).
    for (const token of ["git", "--short", '"ok"', "src/app.ts", "42", "# note"]) {
      expect(rgbLuma(styleAt(dCmd, token).fg)).toBeGreaterThan(135);
      expect(rgbLuma(styleAt(lCmd, token).fg)).toBeLessThan(125);
    }
    for (const token of ["PASS", "FAIL", "[WARN]", "src/app.ts", "45ms"]) {
      expect(rgbLuma(styleAt(dOut, token).fg)).toBeGreaterThan(135);
      expect(rgbLuma(styleAt(lOut, token).fg)).toBeLessThan(125);
    }

    // 256-color emits 38;5; only (no 38;2;) and separates dark vs light.
    const cmd256Dark = highlightBashCommand(sample, dark256).line;
    const cmd256Light = highlightBashCommand(sample, light256).line;
    expect(cmd256Dark).toContain("38;5;");
    expect(cmd256Dark).not.toContain("38;2;");
    expect(styleAt(cmd256Dark, "git").fg).not.toBe(styleAt(cmd256Light, "git").fg);
    assertCleanEol(cmd256Dark);
    assertCleanEol(cmd256Light);

    // Basic 16-color emits neither 38;2; nor 38;5; and never bleeds.
    const cmdBasic = highlightBashCommand(sample, basic).line;
    expect(cmdBasic).toContain("\x1b[");
    expect(cmdBasic).not.toMatch(/38;[25];/);
    assertCleanEol(cmdBasic);
  });

  it("sanitizes terminal escapes, redacts all secret formats including streaming PEM keys, preserves placeholders, and bounds huge lines", () => {
    const dark = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });

    // Hostile escapes + bidi + secrets in headers and commands.
    const hostileCmd =
      'curl -H "\x1b]0;PWN\x07Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk12345" --token=supersecretvalue99 https://alice:s3cr3tp4ss@api.example.com/v1?api_key=my_query_secret_123 \u202e';
    const header = formatToolHeader({ name: "exec_command", summary: `$ ${hostileCmd}` }, "en");
    expect(header.primary).not.toMatch(/[\x1b\x07\u202e]/);
    expect(header.primary).not.toMatch(
      /eyJhbGci|supersecretvalue99|s3cr3tp4ss|my_query_secret_123/,
    );
    expect(header.primary).toContain(REDACTED_TOKEN);

    // Multi-line AND streaming/unterminated PEM private keys + known tokens + JSON/env secrets.
    const secretOutput = [
      "OPENAI_API_KEY=sk-proj-1234567890abcdef1234567890",
      '{"authorization": "Basic dXNlcjpwYXNzMTIzNDU2", "client_secret": "live_secret_value_99"}',
      "GH=ghp_1234567890abcdefghij1234567890",
      "AWS=AKIAIOSFODNN7EXAMPLE",
      "Cookie: session=abcdef1234567890",
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIEowIBAAKCAQEAtotallysecretbodyline1",
      "MIIEowIBAAKCAQEAtotallysecretbodyline2",
      "-----END RSA PRIVATE KEY-----",
      "after-complete-pem",
      "-----BEGIN EC PRIVATE KEY-----",
      "streaming-unterminated-key-body-must-not-leak",
    ];
    const bounded = boundToolLines(secretOutput, 100, 4);
    const joined = bounded.lines.join("\n");
    expect(joined).not.toMatch(
      /1234567890abcdef|dXNlcjpwYXNz|live_secret_value|ghp_|AKIAIOSFODNN7EXAMPLE|abcdef1234567890|totallysecretbodyline|streaming-unterminated-key-body/,
    );
    expect(joined).toContain(REDACTED_PEM_BLOCK);
    expect(joined).toContain("after-complete-pem");

    // Redaction is strictly idempotent across repeated passes.
    expect(sanitizeAndRedactLines(bounded.lines)).toEqual(bounded.lines);

    // Safe placeholders and bare env variable names are preserved intact.
    const safeLines = sanitizeAndRedactLines([
      "export OPENAI_API_KEY=${OPENAI_API_KEY}",
      "PASSWORD=**** TOKEN=<your-token> SECRET=[REDACTED]",
      "Set DEEPSEEK_API_KEY in server config; FINAL_TAIL_SECRET; curl --token -v http://localhost:8080/a@b",
    ]);
    expect(safeLines[0]).toBe("export OPENAI_API_KEY=${OPENAI_API_KEY}");
    expect(safeLines[1]).toBe("PASSWORD=**** TOKEN=<your-token> SECRET=[REDACTED]");
    expect(safeLines[2]).toBe(
      "Set DEEPSEEK_API_KEY in server config; FINAL_TAIL_SECRET; curl --token -v http://localhost:8080/a@b",
    );

    // Huge single-line blobs are bounded in `boundToolLines` and skipped cleanly by highlighters.
    const huge = `echo ${"a".repeat(100_000)}`;
    const boundedHuge = boundToolLines([huge], 10, 2);
    expect(boundedHuge.lines[0]!.length).toBeLessThanOrEqual(MAX_STORED_TOOL_LINE_CHARS);
    expect(boundedHuge.lines[0]!.endsWith("…")).toBe(true);
    const overHighlight = highlightToolOutputLine(
      `echo ${"x".repeat(20_000)}`,
      { preSanitized: true },
      dark,
    );
    expect(overHighlight.lengthBounded).toBe(true);
    expect(overHighlight.line).not.toContain("\x1b");

    // Even under an already-exhausted 0ms budget, output is ALWAYS sanitized and secret-redacted.
    const exhaustedBudget = createHighlightBudget(0);
    const rawHostile = "\x1b[31mOPENAI_API_KEY=sk-live-secret1234567890abcdef\x1b[0m";
    const degraded = highlightToolOutputLine(rawHostile, {}, dark, "", { budget: exhaustedBudget });
    expect(degraded.budgetDegraded).toBe(true);
    expect(degraded.line).not.toContain("\x1b");
    expect(degraded.line).not.toContain("secret1234567890abcdef");
    expect(degraded.line).toBe(`OPENAI_API_KEY=${REDACTED_TOKEN}`);
    expect(sanitizeAndRedactLine(rawHostile)).toBe(`OPENAI_API_KEY=${REDACTED_TOKEN}`);
    expect(sanitizeAndRedactSingleLine(rawHostile)).toBe(`OPENAI_API_KEY=${REDACTED_TOKEN}`);
  });

  it("caches visible window changes incrementally across appends and sliding shifts, degrades cleanly at 2ms without cache poisoning, and bounds 10k-tool pools", () => {
    const dark = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const cache = new ToolOutputHighlightCache({ maxLruEntries: 256 });
    const ctx = { toolName: "exec_command", preSanitized: true } as const;

    // 1. Initial visible window [80, 100) only highlights those 20 lines (ignoring 0..79).
    const lines = Array.from({ length: 100 }, (_, i) => `PASS test/spec-${i}.test.ts (${i}ms)`);
    const first = cache.highlightVisibleWindow(lines, { start: 80, end: 100 }, ctx, dark);
    expect(first.lines).toHaveLength(20);
    expect(first.stats).toEqual({
      visibleCount: 20,
      cacheHits: 0,
      highlightedCount: 20,
      budgetDegradedCount: 0,
      lengthBoundedCount: 0,
    });

    // 2. Appending 1 line and shifting the last line only highlights the 1 new visible line.
    const nextLines = [...lines, "PASS test/spec-100.test.ts (100ms)"];
    const second = cache.highlightVisibleWindow(nextLines, { start: 80, end: 101 }, ctx, dark);
    expect(second.stats.cacheHits).toBe(20);
    expect(second.stats.highlightedCount).toBe(1);
    for (let i = 0; i < 20; i += 1) {
      expect(second.lines[i]).toBe(first.lines[i]);
    }

    // 3. Sliding ring-buffer shift (every line moves left by 1) still hits bounded LRU in O(1).
    const shifted = [...nextLines.slice(1), "PASS test/spec-101.test.ts (101ms)"];
    const third = cache.highlightVisibleWindow(shifted, { start: 81, end: 101 }, ctx, dark);
    expect(third.stats.cacheHits).toBe(19);
    expect(third.stats.highlightedCount).toBe(1);

    // 4. Multi-line stateful TS block comment propagates state changes cleanly.
    const tsCache = new ToolOutputHighlightCache();
    const tsCtx = { toolName: "read_file", summary: "src/a.ts", preSanitized: true } as const;
    const tsOpen = tsCache.highlightVisibleWindow(
      ["/* comment start", "const inside = 1;", "const still = 2;"],
      { start: 0, end: 3 },
      tsCtx,
      dark,
    );
    const commentFg = styleAt(tsOpen.lines[0]!, "/* comment start").fg;
    expect(styleAt(tsOpen.lines[1]!, "const inside").fg).toBe(commentFg);
    const tsClosed = tsCache.highlightVisibleWindow(
      ["/* comment */", "const inside = 1;", "const still = 2;"],
      { start: 0, end: 3 },
      tsCtx,
      dark,
    );
    expect(styleAt(tsClosed.lines[1]!, "const").fg).not.toBe(commentFg);

    // 5. Deterministic 2ms budget exhaustion degrades remaining lines to plain text WITHOUT poisoning cache.
    const budgetCache = new ToolOutputHighlightCache();
    let tick = 0;
    const fakeNow = (): number => {
      const current = tick;
      tick += 0.5;
      return current;
    };
    const budget = createHighlightBudget(2, fakeNow); // start=0, deadline=2 -> expires after ~4 checks.
    const batch = Array.from({ length: 10 }, (_, i) => `PASS test/item-${i}.test.ts`);
    const partialFrame = budgetCache.highlightVisibleWindow(
      batch,
      { start: 0, end: 10 },
      ctx,
      dark,
      budget,
    );
    expect(partialFrame.stats.highlightedCount).toBeGreaterThan(0);
    expect(partialFrame.stats.budgetDegradedCount).toBeGreaterThan(0);
    expect(partialFrame.stats.highlightedCount + partialFrame.stats.budgetDegradedCount).toBe(10);
    // Degraded lines are clean plain text with zero ANSI.
    const lastIdx = batch.length - 1;
    expect(partialFrame.lines[lastIdx]).toBe(batch[lastIdx]);

    // Next frame with fresh budget hits cache for already-highlighted lines and upgrades degraded lines!
    const recoveredFrame = budgetCache.highlightVisibleWindow(
      batch,
      { start: 0, end: 10 },
      ctx,
      dark,
    );
    expect(recoveredFrame.stats.cacheHits).toBe(partialFrame.stats.highlightedCount);
    expect(recoveredFrame.stats.highlightedCount).toBe(partialFrame.stats.budgetDegradedCount);
    expect(recoveredFrame.stats.budgetDegradedCount).toBe(0);
    expect(recoveredFrame.lines[lastIdx]).toContain("\x1b[");
    expect(stripTerminalSequences(recoveredFrame.lines[lastIdx]!)).toBe(batch[lastIdx]);

    // Mid-line budget exhaustion on a long line (> 1024 chars) degrades gracefully without losing text.
    let midTick = 0;
    const midBudget = createHighlightBudget(1, () => {
      const v = midTick;
      midTick += 0.6;
      return v;
    });
    const longShell = `echo ${"packages/tui/src/a.ts ".repeat(140)}`;
    const midRes = highlightBashCommand(longShell, dark, { budget: midBudget, preSanitized: true });
    expect(midRes.budgetDegraded).toBe(true);
    expect(stripTerminalSequences(midRes.line)).toBe(longShell);

    // 6. Pool bounds memory across 10k historical tool items while sharing one 2ms budget across 4 active streams.
    const pool = new ToolHighlightCachePool({ maxTools: 32 });
    for (let id = 0; id < 10_000; id += 1) {
      pool.get(`hist-${id}`);
    }
    expect(pool.size).toBe(32);

    const sharedBudget = pool.createFrameBudget(2);
    for (let stream = 0; stream < 4; stream += 1) {
      const res = pool
        .get(`active-${stream}`)
        .highlightVisibleWindow(
          [`PASS stream-${stream}/test.ts (12ms)`],
          { start: 0, end: 1 },
          ctx,
          dark,
          sharedBudget,
        );
      expect(res.lines).toHaveLength(1);
    }
    expect(pool.size).toBe(32);
  });
});
