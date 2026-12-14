/**
 * Sensitive `/login` argument exclusion from TUI prompt recall and pi-tui editor history.
 *
 * Scenarios:
 * - Given a safe prompt in history, submitting `/login` with args (space, provider+key, `:`, `=`,
 *   newline, or bracketed paste) via Enter or Alt+Enter never surfaces on Up Arrow or Alt+Up.
 * - Given host `screen.addHistory` with `/login` args (provider, secret, `:`, `=`, tab, newline,
 *   uppercase, or pasted escapes) or blank text, neither Up Arrow nor Alt+Up recalls them.
 * - Given bare `/login` and other commands (`/logout`, `/login-help`), Up Arrow, Alt+Up, and
 *   `PenguinEditor.recallPreviousPrompt` recall them intact.
 */
import { TuiMainScreen, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { PenguinEditor } from "../src/tui/screen/composer.js";
import { createScreenTheme, createTuiScreen } from "../src/tui/screen/index.js";

const active: ReturnType<typeof createTuiScreen>[] = [];

function startHarness() {
  let onInput: ((data: string) => void) | undefined;
  const terminal = new Proxy(
    {
      columns: 100,
      rows: 30,
      kittyProtocolActive: false,
      start: (cb: (d: string) => void) => (onInput = cb),
      stop: () => (onInput = undefined),
      drainInput: async () => {},
    },
    { get: (t, k) => (k in t ? Reflect.get(t, k) : () => {}) },
  ) as unknown as Terminal;
  const submitted: string[] = [];
  const screen = createTuiScreen({
    terminal,
    color: false,
    onIntent: (i) => {
      if (i.type === "submit" || i.type === "followup") submitted.push(i.text);
    },
  });
  active.push(screen);
  screen.start();
  const recall = (key: string) => {
    onInput?.(key);
    return screen.getDraft();
  };
  const submit = (text: string, key = "\r") => {
    if (text.startsWith("\x1b[200~")) onInput?.(text);
    else for (const ch of text) onInput?.(ch);
    onInput?.(key);
  };
  return { terminal, screen, recall, submit, submitted };
}

afterEach(() => Promise.all(active.splice(0).map((s) => s.dispose())));

describe("/login history exclusion", () => {
  it("excludes submitted, multiline, and pasted /login arguments from Up Arrow and Alt+Up", () => {
    const { screen, recall, submit, submitted } = startHarness();
    for (const s of [
      ...["hello", "/login sk-live-1", "/login:sk-col", "/login=sk-eq", "/login\nsk-nl"],
      "\x1b[200~/login\nsk-pasted\x1b[201~",
    ])
      submit(s);
    submit("/login openai sk-provider", "\x1b\r");
    expect(submitted).toHaveLength(7);
    for (const key of ["\x1b[A", "\x1b[1;3A"]) {
      screen.setDraft("");
      expect([recall(key), recall(key)]).toEqual(["hello", "hello"]);
    }
  });

  it("excludes /login arguments passed via host addHistory and keeps empty history empty", () => {
    const { screen, recall } = startHarness();
    for (const entry of [
      ...["   ", "/login openai", "/login sk-1", "/login openai sk-2", "/login:sk-c"],
      ...["/login=sk-e", "/login\nsk-n", "/login\tsk-t", "/LOGIN sk-u"],
      "\x1b[200~/login sk-p\x1b[201~",
    ])
      screen.addHistory(entry);
    expect([recall("\x1b[A"), recall("\x1b[1;3A")]).toEqual(["", ""]);
  });

  it("keeps bare /login and other commands recallable via Up Arrow, Alt+Up, and recallPreviousPrompt", () => {
    const { terminal, screen, recall } = startHarness();
    const expected = ["/login", "/login-help", "/logout openai"];
    for (const e of ["/logout openai", "/login-help", "  /login  ", "/login sk-skip"])
      screen.addHistory(e);
    for (const key of ["\x1b[A", "\x1b[1;3A"]) {
      screen.setDraft("");
      expect([recall(key), recall(key), recall(key)]).toEqual(expected);
    }
    const editor = new PenguinEditor(new TuiMainScreen(terminal), createScreenTheme(false), {});
    editor.addToHistory("/login");
    editor.addToHistory("/login sk-direct");
    expect(editor.recallPreviousPrompt()).toBe(true);
    expect(editor.getText()).toBe("/login");
  });
});
