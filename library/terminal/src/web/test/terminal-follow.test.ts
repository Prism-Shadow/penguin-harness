import headless from "@xterm/headless";
import type { IBuffer } from "@xterm/xterm";
import { afterEach, describe, expect, it } from "vitest";
import {
  followScreen,
  followedGrid,
  type Screen as Followed,
  type TerminalGrid,
} from "../terminal-follow";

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

  it("gives every line back after a drag there and back", async () => {
    const term = await screen(`${history}$ git status --short`);
    const before = lines(term);
    for (let cols = 79; cols > 12; cols -= 3) follow(term, { cols, rows: 24 });
    for (let cols = 12; cols < 80; cols += 5) follow(term, { cols, rows: 24 });
    follow(term, { cols: 80, rows: 24 });
    expect(lines(term)).toEqual(before);
    expect([term.cols, term.buffer.active.cursorX]).toEqual([80, 20]);
  });

});

describe("followScreen", () => {
  /**
   * A panel dragged from 80 to `to` columns and, where `back`, to 80 again, over a program that
   * draws three bars over themselves every `every` ms at the width it was told. The last size is
   * told at the rest. Returns the text at the end.
   */
  async function drag(
    follows: boolean,
    { to, back = false, every }: { to: number; back?: boolean; every: number },
  ): Promise<string[]> {
    const term = await screen("", 80, 40);
    let now = 0;
    const followed = followScreen(term as unknown as Followed, () => now);
    let told = 80;
    for (let drawn = 0; now <= 2600; now += 10) {
      const way = Math.min(1, Math.max(0, (now - 300) / 1300));
      const wanted = Math.round(80 + (to - 80) * (back ? Math.sin(way * Math.PI) : way));
      if (follows && way > 0 && way < 1 && now % 70 === 0)
        followed.follow({ cols: wanted, rows: 40 });
      if (now === 1720) {
        term.resize(wanted, 40);
        followed.tell();
        told = wanted;
      }
      if (now % every !== 0) continue;
      followed.beforeWrite();
      const bars = ["A", "B", "C"].map((name) => {
        const head = `${name} ${String(drawn).padStart(4)} [`;
        return `\r\x1b[2K${head}${"#".repeat(told - head.length - 2)}]\r\n`;
      });
      await new Promise<void>((done) =>
        term.write(`${drawn === 0 ? "" : "\x1b[3A"}${bars.join("")}`, done),
      );
      drawn += 1;
    }
    return lines(term);
  }

  it("leaves nothing behind that a program draws while the box moves", async () => {
    for (const path of [{ to: 50 }, { to: 50, back: true }])
      expect(await drag(true, { ...path, every: 400 })).toEqual(
        await drag(false, { ...path, every: 400 }),
      );
  });
});
