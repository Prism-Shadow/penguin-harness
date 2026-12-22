import headless from "@xterm/headless";
import type { IBuffer } from "@xterm/xterm";
import { afterEach, describe, expect, it } from "vitest";
import { followedGrid, type TerminalGrid } from "../terminal-follow";

const { Terminal } = headless;
type Screen = InstanceType<typeof Terminal>;
const open: Screen[] = [];

async function screen(text: string, cols = 80, rows = 24): Promise<Screen> {
  const term = new Terminal({ allowProposedApi: true, cols, rows, scrollback: 5000 });
  open.push(term);
  await new Promise<void>((done) => term.write(text, done));
  return term;
}

const active = (term: Screen): IBuffer => term.buffer.active as unknown as IBuffer;
const follow = (term: Screen, wanted: TerminalGrid): TerminalGrid => {
  const next = followedGrid(active(term), term, wanted);
  if (next.cols !== term.cols || next.rows !== term.rows) term.resize(next.cols, next.rows);
  return next;
};
/** Every line of the buffer, wrapped rows joined, without the blanks at the ends. */
const lines = (term: Screen): string[] => {
  const all: string[] = [];
  for (let y = 0; y < term.buffer.active.length; y++) {
    const line = term.buffer.active.getLine(y)!;
    const next = term.buffer.active.getLine(y + 1);
    const text = line.translateToString(!next?.isWrapped);
    if (line.isWrapped && all.length > 0) all[all.length - 1] += text;
    else all.push(text);
  }
  const text = all.map((line) => line.trimEnd());
  while (text.at(-1) === "") text.pop();
  return text;
};

afterEach(() => {
  for (const term of open.splice(0)) term.dispose();
});

describe("followedGrid", () => {
  const history = Array.from(
    { length: 120 },
    (_, i) => `line ${i} ${"the quick brown fox 中文字符 ".repeat(i % 7)}`.trimEnd() + "\r\n",
  ).join("");

  it("takes the wanted grid when nothing is in the way", async () => {
    const term = await screen(`${history}$ `);
    expect(followedGrid(active(term), term, { cols: 41, rows: 12 })).toEqual({
      cols: 41,
      rows: 12,
    });
    expect(followedGrid(active(term), term, { cols: 130, rows: 50 })).toEqual({
      cols: 130,
      rows: 50,
    });
  });

  it("gives every line back after a drag there and back", async () => {
    const term = await screen(`${history}$ git status --short`);
    const before = lines(term);
    for (let cols = 79; cols > 12; cols -= 3) follow(term, { cols, rows: 24 });
    for (let cols = 12; cols < 80; cols += 5) follow(term, { cols, rows: 24 });
    follow(term, { cols: 80, rows: 24 });
    expect(lines(term)).toEqual(before);
    expect([term.cols, term.buffer.active.cursorX]).toEqual([80, 20]);
  });

  it("stops at the width of the line being typed, with a cell for the cursor", async () => {
    const term = await screen(`${history}$ git log --oneline`);
    expect(follow(term, { cols: 10, rows: 24 }).cols).toBe(20);
    // Its last character is a wide one and the cursor is back at the start: both cells are kept.
    const wide = await screen("$ 中文\r");
    expect(follow(wide, { cols: 3, rows: 24 }).cols).toBe(6);
  });

  it("keeps the width while the line being typed is itself wrapped", async () => {
    const term = await screen(`$ ${"x".repeat(100)}`);
    expect(follow(term, { cols: 60, rows: 24 }).cols).toBe(80);
    expect(follow(term, { cols: 90, rows: 24 }).cols).toBe(90);
  });

  it("keeps the height while there is text under the cursor", async () => {
    const menu = await screen("$ git ch\r\ncheckout\r\ncherry-pick\x1b[2A\x1b[9G", 80, 24);
    expect(follow(menu, { cols: 80, rows: 2 }).rows).toBe(24);
    const bare = await screen("$ git ch", 80, 24);
    expect(follow(bare, { cols: 80, rows: 2 }).rows).toBe(2);
  });

  it("stays put for a full-screen program and for a reader up in the scrollback", async () => {
    const vim = await screen("\x1b[?1049hinside vim");
    expect(followedGrid(active(vim), vim, { cols: 40, rows: 10 })).toEqual({ cols: 80, rows: 24 });
    const reader = await screen(`${history}$ `);
    reader.scrollLines(-10);
    expect(followedGrid(active(reader), reader, { cols: 40, rows: 10 })).toEqual({
      cols: 80,
      rows: 24,
    });
  });
});
