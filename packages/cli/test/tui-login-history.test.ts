/**
 * Sensitive `/login` argument exclusion from TUI prompt recall and pi-tui editor history.
 *
 * Scenarios:
 * - Given a safe prompt in history, submitting `/login` with trailing args (space, provider+key,
 *   colon, `=`, newline, or bracketed paste) via Enter or Alt+Enter never surfaces on Up or Alt+Up.
 * - Given host `screen.addHistory` with `/login` args (provider, secret, `:`, `=`, tab, newline,
 *   uppercase, or pasted escapes) or blank text, neither Up Arrow nor Alt+Up recalls them.
 * - Given bare `/login` (with or without outer whitespace) and other commands (`/logout`,
 *   `/login-help`), Up Arrow, Alt+Up, and `PenguinEditor.recallPreviousPrompt` recall them intact.
 */
import { TuiMainScreen, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { PenguinEditor } from "../src/tui/screen/composer.js";
import { createScreenTheme, createTuiScreen } from "../src/tui/screen/index.js";

const active: ReturnType<typeof createTuiScreen>[] = [];
const noop = () => {};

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
    { get: (t, k) => (k in t ? Reflect.get(t, k) : noop) },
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
  const submit = (text: string, key = "\r", raw = false) => {
    if (raw) send(text);
    else for (const ch of text) send(ch);
    send(key);
  };
  return { terminal, screen, send, submit, submitted };
}

afterEach(async () => {
  while (active.length > 0) await active.pop()!.dispose();
});

describe("/login history exclusion", () => {
  it("excludes submitted, multiline, and pasted /login arguments from Up Arrow and Alt+Up", () => {
    const { screen, send, submit, submitted } = startHarness();
    submit("hello");
    submit("/login sk-live-secret");
    submit("/login openai sk-provider", "\x1b\r");
    submit("/login:sk-colon");
    submit("/login=sk-equals");
    submit("/login\nsk-newline");
    submit("\x1b[200~/login\nsk-pasted-secret\x1b[201~", "\r", true);
    expect(submitted).toHaveLength(7);

    for (const key of ["\x1b[A", "\x1b[1;3A"]) {
      screen.setDraft("");
      send(key);
      expect(screen.getDraft()).toBe("hello");
      send(key);
      expect(screen.getDraft()).toBe("hello");
    }
  });

  it("excludes /login arguments passed via host addHistory and keeps empty history empty", () => {
    const { screen, send } = startHarness();
    const blocked = [
      ...["   ", "/login openai", "/login sk-host", "/login openai sk-two", "/login:sk-colon"],
      ...["/login=sk-eq", "/login\nsk-nl", "/login\tsk-tab", "/LOGIN sk-upper"],
      "\x1b[200~/login sk-paste\x1b[201~",
    ];
    for (const entry of blocked) screen.addHistory(entry);
    for (const key of ["\x1b[A", "\x1b[1;3A"]) {
      send(key);
      expect(screen.getDraft()).toBe("");
    }
  });

  it("keeps bare /login and other commands recallable via Up Arrow, Alt+Up, and recallPreviousPrompt", () => {
    const { terminal, screen, send } = startHarness();
    for (const entry of ["/logout openai", "/login-help", "  /login  ", "/login sk-skip"])
      screen.addHistory(entry);
    for (const key of ["\x1b[A", "\x1b[1;3A"]) {
      screen.setDraft("");
      for (const want of ["/login", "/login-help", "/logout openai"]) {
        send(key);
        expect(screen.getDraft()).toBe(want);
      }
    }
    const editor = new PenguinEditor(new TuiMainScreen(terminal), createScreenTheme(false), {});
    editor.addToHistory("/login");
    editor.addToHistory("/login sk-direct");
    expect(editor.recallPreviousPrompt()).toBe(true);
    expect(editor.getText()).toBe("/login");
  });
});
