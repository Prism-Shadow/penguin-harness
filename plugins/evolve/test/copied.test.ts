/**
 * What the user reads is copied by the main Agent from the turn that asks for it. Nothing else of
 * that turn may reach him, nor a figure or a promise the run never gave.
 */
import { describe, expect, it, vi } from "vitest";
import { strayLines, toCopy } from "../hooks/copy.mjs";
import examples from "./stray-line-cases.json" with { type: "json" };
import { BETTER, SLOW, TASK, onStage, stage } from "./play";
import { RUNS, standard } from "./program";
import type { Chat, Script } from "./stage";

vi.setConfig(SLOW);
onStage();

/** Plays a run in which the main Agent writes `retell(text, turn)` in place of each text. */
function told(retell: (text: string, turn: string) => string, script: Script = BETTER) {
  const chat = stage.session();
  const words = chat.words;
  const turns: string[] = [];
  chat.words = (turn) => {
    const text = words(turn);
    if (text) turns.push(turn);
    return text && retell(text, turn);
  };
  const report = chat.evolve(TASK, script);
  return { chat, report, turns };
}
/** Spoils the first message that `is` the one meant. */
const once = (is: (text: string) => boolean, spoil: (text: string, turn: string) => string) => {
  let done = false;
  return (text: string, turn: string) => {
    if (done || !is(text)) return text;
    done = true;
    return spoil(text, turn);
  };
};
const score = (text: string) => text.startsWith("The first result scored");
const behind = (chat: Chat, is: (text: string) => boolean) =>
  chat.said[chat.said.findIndex(is) + 1]!;

describe("what stands beside the text of a message", () => {
  it.each(examples.map((e) => [e.name, e] as const))("%s", (_, e) => {
    const turn = toCopy(e.instructions && `${e.instructions}\n`, [e.text]);
    const kinds = strayLines(turn, e.message).map(({ kind }) => kind);
    const verdict =
      kinds.length === 0 ? "clean" : kinds.every((k) => k === "words") ? "listed" : "";
    expect(verdict || "refused").toBe(e.verdict);
  });
});

describe("a text for the user", () => {
  it("is the last thing in every turn that has one, and all that is to be written", () => {
    const { turns } = told((text) => text);
    expect(turns).toHaveLength(4);
    for (const turn of turns) expect(turn).toMatch(/nothing before or after it[^]*\n-{10}$/);
  });

  it("that came with a line of the instruction is followed by a word that this line was not for him", () => {
    const leak = "It is your only message in this turn: call nothing, and end your turn with it.";
    const { chat, report } = told(
      once(score, (text, turn) => {
        expect(turn).toContain(leak);
        return `${text}\n\n${leak}`;
      }),
    );
    expect(behind(chat, score)).toBe(
      `Please ignore this in the message above, it does not come from the run: “${leak}”`,
    );
    expect(chat.current().strays).toEqual([expect.objectContaining({ kind: "ours", line: leak })]);
    expect(report).toContain('phase="done"');
  });

  it("that came with a figure or a promise of the main Agent's own is followed by the same", () => {
    const own = "The new version will save you 40 minutes.";
    const { chat } = told(once(score, (text) => `${text}\n${own}`));
    expect(behind(chat, score)).toContain(own);
    const praise = "It now handles every request correctly.";
    const other = stage.session("s2");
    const words = other.words;
    other.words = (turn) => words(turn).replace(/^(The first result scored.*)$/m, `$1\n${praise}`);
    other.evolve(TASK, BETTER);
    expect(behind(other, score)).toContain(praise);
  });

  it("with a wrong figure in it is followed by the right line", () => {
    const { chat } = told(once(score, (text) => text.replace("67", "76")));
    expect(behind(chat, score)).toMatch(
      /came out wrong\. It should read: The first result scored 67/,
    );
    expect(chat.current().strays).toEqual([expect.objectContaining({ kind: "changed" })]);
  });

  it("needs no second message for a greeting or another word; the greeting is noted", () => {
    const { chat } = told((text) =>
      score(text) ? `Hello again!\n\n${text.replace("scored", "reached")}` : text,
    );
    expect(chat.said).toHaveLength(5);
    expect(chat.current().strays).toEqual([
      expect.objectContaining({ kind: "words", line: "Hello again!" }),
    ]);
  });

  it("is put right a few times and no more by a main Agent that never gets it right", () => {
    const { chat, report } = told((text) => `${text}\nThis is worth 1,234 points.`);
    expect(chat.said.filter((text) => /^Please ignore/.test(text)).length).toBeLessThan(4);
    expect(report).toContain('phase="done"');
  });
});

describe("the better result, when the server goes down in its message", () => {
  const task = (chat: Chat) => {
    chat.send(TASK);
    chat.start(standard);
  };
  const whole = /<Evolution[^]*phase="verify"/;
  it.each([
    ["the card was there and what belongs behind it was not", (t: string) => t.indexOf("/>") + 2],
    ["half of what belongs behind the card was there", (t: string) => t.indexOf("</Details>") - 40],
    ["half of the card was there", (t: string) => t.indexOf("<Evolution") + 60],
  ])("is completed where %s", (_, upTo) => {
    const chat = stage.session();
    task(chat);
    let text = "";
    chat.serverIn = ({ input = "" }) => {
      const full = /\n-{10}\n([^]*)\n-{10}$/.exec(input)?.[1] ?? "";
      if (text || !whole.test(full)) return null;
      text = full;
      return { crash: true, said: full.slice(0, upTo(full)) };
    };
    chat.play(RUNS);
    chat.pass(900);
    chat.play(RUNS);
    const at = chat.said.findIndex((said) => said !== "" && text.startsWith(said));
    const parts = chat.said.slice(at, at + 2);
    expect(text).toContain("</Details>");
    expect(parts[1]).toContain(text.slice(text.lastIndexOf("<Details")));
    // The result itself is not written a second time.
    expect(parts[1]).not.toContain(text.split("\n")[0]);
    expect(chat.current().handover).toMatchObject({ shown: true, check: "right" });
    expect(chat.said.at(-1)).toContain('phase="done"');
  });
});
