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
  const send = (d: string) => onInput?.(d);
  const recall = (key: string) => {
    send(key);
    return screen.getDraft();
  };
  const submit = (text: string, key = "\r") => {
    if (text.startsWith("\x1b[200~")) send(text);
    else for (const ch of text) send(ch);
    send(key);
  };
  return { terminal, screen, recall, submit, submitted };
}

afterEach(async () => {
  while (active.length > 0) await active.pop()!.dispose();
});

describe("/login history exclusion", () => {
  it("excludes submitted, multiline, and pasted /login arguments from Up Arrow and Alt+Up", () => {
    const { screen, recall, submit, submitted } = startHarness();
    for (const s of [
      ...["hello", "/login sk-live-secret", "/login:sk-colon", "/login=sk-equals"],
      ...["/login\nsk-newline", "\x1b[200~/login\nsk-pasted-secret\x1b[201~"],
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
      ...["   ", "/login openai", "/login sk-host", "/login openai sk-two", "/login:sk-colon"],
      ...["/login=sk-eq", "/login\nsk-nl", "/login\tsk-tab", "/LOGIN sk-upper"],
      "\x1b[200~/login sk-paste\x1b[201~",
    ])
      screen.addHistory(entry);
    expect([recall("\x1b[A"), recall("\x1b[1;3A")]).toEqual(["", ""]);
  });

  it("keeps bare /login and other commands recallable via Up Arrow, Alt+Up, and recallPreviousPrompt", () => {
    const { terminal, screen, recall } = startHarness();
    for (const e of ["/logout openai", "/login-help", "  /login  ", "/login sk-skip"])
      screen.addHistory(e);
    for (const key of ["\x1b[A", "\x1b[1;3A"]) {
      screen.setDraft("");
      expect([recall(key), recall(key), recall(key)]).toEqual([
        "/login",
        "/login-help",
        "/logout openai",
      ]);
    }
    const editor = new PenguinEditor(new TuiMainScreen(terminal), createScreenTheme(false), {});
    editor.addToHistory("/login");
    editor.addToHistory("/login sk-direct");
    expect(editor.recallPreviousPrompt()).toBe(true);
    expect(editor.getText()).toBe("/login");
  });
});
