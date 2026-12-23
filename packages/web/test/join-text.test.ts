/**
 * Joining what was typed in two boxes that show the same draft (lib/account-sync/join-text.ts).
 *
 * - Words written on either side stay; at the same place theirs come first, mine on a line of its
 *   own, and a word in the middle of being typed isn't torn.
 * - What one side sent or deleted is gone; a word of it that the other changed stays, whole.
 * - No word comes out that nobody wrote, whatever two people do in one text, English or Chinese.
 * - The caret stays behind the words it stood behind.
 * - A long text both wrote in at several places stands once.
 * - A save counts as arrived when its words stand whole at their place, and not for their letters.
 * - Two devices that type at once, with a slow line between, end with the same text: every word of
 *   each once, and no save after the last one.
 */
import { describe, expect, it } from "vitest";
import { hasArrived, joinText, withShared } from "../src/lib/account-sync/join-text";

const join = (was: string, theirs: string, mine: string) => joinText(was, theirs, mine).text;

describe("joining two texts", () => {
  it.each([
    ["one letter in an empty box", "", "words from A", "x", "words from A\nx"],
    ["only the other side wrote", "x", "words\nx", "x", "words\nx"],
    ["only this side wrote", "x", "x", "xy", "xy"],
    ["at two places", "one two", "zero one two", "one two three", "zero one two three"],
    ["both at the end", "hello", "hello alpha", "hello beta", "hello alpha\nbeta"],
    ["mine goes on in its word", "alp", "alp\nbeta", "alpha one", "alpha one\nbeta"],
    ["theirs goes on in its word", "alp", "alpha", "alp beta", "alpha\nbeta"],
    ["both go on in the same word", "say alp", "say alpine", "say alpha", "say alpine\nalpha"],
    ["both rewrote one word", "a hello b", "a help b", "a hall b", "a help\nhall b"],
    ["the same change on both", "ab", "ab c", "ab c", "ab c"],
    ["Chinese at the end", "今天", "今天天气好", "今天去哪", "今天天气好\n去哪"],
    ["Chinese in front and behind", "天气", "今天天气", "天气很好", "今天天气很好"],
    [
      "a word taken away and lengthened",
      "I like red apples a lot",
      "I like a lot",
      "I like reddish apples a lot",
      "I like reddish a lot",
    ],
    [
      "one word mended and lengthened",
      "the serer is down",
      "the server is down",
      "the serers is down",
      "the server\nserers is down",
    ],
    [
      "two words side by side",
      "say red apples now",
      "say green apples now",
      "say red pears now",
      "say green apples\nred pears now",
    ],
    ["not through a pair", "😀", "😀😁", "😀a", "😀😁\na"],
  ])("%s", (_name, was, theirs, mine, joined) => {
    expect(join(was, theirs, mine)).toBe(joined);
  });

  it.each([
    ["a letter in its last word", "hello there", "hello therex", "therex"],
    ["a word behind it", "hello there", "hello there and more", "and more"],
    ["a letter at both ends", "hello there", "ahello thereb", "ahello thereb"],
    ["words inside it", "hello there", "hello my there", "my "],
    ["letters taken from it", "hello there", "hello the", "the"],
    ["nothing", "hello there", "hello there", ""],
    ["a word of it rewritten", "hello there", "goodbye there", "goodbye"],
    ["all of it rewritten", "hello there friend", "quite another text", "quite another text"],
    ["Chinese", "你好吗", "你好吗呀", "呀"],
  ])("of a message that was sent, only what was added is left: %s", (_name, was, mine, left) => {
    expect(join(was, "", mine)).toBe(left);
  });

  it("emptying a box removes what stood in it, and not what was added elsewhere", () => {
    expect(join("hello", "hello world", "").trim()).toBe("world");
  });

  it.each([
    ["", "words from A", "x|", "words from A\nx|"],
    ["", "words from A", "x|y", "words from A\nx|y"],
    ["mid", "front mid", "mid|", "front mid|"],
    ["mid", "front mid", "m|id", "front m|id"],
    ["mid", "mid behind", "mid|", "mid| behind"],
    ["alp", "alp\nbeta", "alpha|", "alpha|\nbeta"],
    ["hello", "", "hello x|", "x|"],
    ["hello", "", "he|llox", "he|llox"],
  ])("keeps the caret: %j, %j, %j", (was, theirs, marked, wanted) => {
    const at = marked.indexOf("|");
    const { text, place } = joinText(was, theirs, marked.replace("|", ""));
    const caret = place(at);
    expect(`${text.slice(0, caret)}|${text.slice(caret)}`).toBe(wanted);
  });

  it("joins changes at both ends of 20,000 characters, and one all over", () => {
    const long = Array.from({ length: 3_400 }, (_, i) => `w${i % 97} ${i}`)
      .join(" ")
      .slice(0, 20_000);
    expect(join(long, `A ${long}`, `${long} B`)).toBe(`A ${long} B`);
    const other = long.replaceAll("w", "v");
    expect(join(long, `A ${long}`, other)).toContain("A ");
  });
});

/** Numbers that are the same at every run (mulberry32). */
function numbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("two people who change one text", () => {
  const ENGLISH = "red apples like server down please the today a lot meeting notes send".split(
    " ",
  );
  const CHINESE = [..."今天天气很好我们去看海"];
  it.each([
    ["English", ENGLISH, " "],
    ["Chinese", CHINESE, ""],
    ["both", [...ENGLISH, ...CHINESE], " "],
  ])("make no word that neither wrote (%s)", (_name, words, space) => {
    const next = numbers(7);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    const wordsOf = (text: string) =>
      text.match(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu) ?? [];
    const change = (text: string, tag: string): string => {
      const at = Math.floor(next() * (text.length + 1));
      const to = Math.min(text.length, at + Math.floor(next() * 8));
      return text.slice(0, at) + pick(["", tag, `${tag} `, ` ${tag}`, `${tag}\n`]) + text.slice(to);
    };
    for (let i = 0; i < 5_000; i += 1) {
      const was = Array.from({ length: 1 + Math.floor(next() * 7) }, () => pick(words)).join(space);
      const theirs = change(change(was, "T"), "甲");
      const mine = change(change(was, "M"), "乙");
      const known = new Set([was, theirs, mine].flatMap(wordsOf));
      const joined = join(was, theirs, mine);
      const strange = wordsOf(joined).filter((word) => !known.has(word));
      expect(strange, JSON.stringify({ was, theirs, mine, joined })).toEqual([]);
    }
  });
});

describe("a long text", () => {
  const chinese = (length: number) =>
    Array.from({ length }, (_, i) => String.fromCharCode(0x4e00 + ((i * 37) % 6000))).join("");
  const english = Array.from({ length: 700 }, (_, i) => `word${i}`).join(" ");
  it.each([
    ["600 Chinese characters", chinese(600)],
    ["20,000 Chinese characters", chinese(20_000)],
    ["700 words", english],
  ])("stands once when both write at its start and its end (%s)", (_name, was) => {
    const text = join(was, `Theirs. ${was} And theirs.`, `Mine. ${was} And mine.`);
    expect(text).toBe(`Theirs. \nMine. ${was} And theirs.\nAnd mine.`);
  });

  it("is replaced as a whole when most of it was written anew", () => {
    const was = chinese(1000);
    const mine = "新".repeat(1000);
    expect(join(was, was, mine)).toBe(mine);
    expect(join(was, `${was}。后来`, mine)).toContain(mine);
  });
});

describe("whether a save got through", () => {
  it.each([
    ["the words stand at their place", "one ", "one two ", "one two three", true],
    ["they stand there beside the other's", "a\nx", "a bee1\nx", "a bee1\nx ant2 ", true],
    ["they are read in another way", "ant1 a\nb", "ant1 ant2 a\nb", "ant1 ant2 a\nb bee1 ", true],
    ["Chinese", "你", "你好吗", "先来\n你好吗", true],
    ["only the same letters, elsewhere", "bee4 bee1", "bee4 bee14 ", "bee4 bee1\nant0 ", false],
    ["the same words, elsewhere", "one\ntwo", "one more\ntwo", "one\ntwo more", false],
    ["only a part of a longer word", "", "an", "answer", false],
    ["nothing of it", "one", "one two", "one", false],
  ])("%s", (_name, was, sent, now, arrived) => {
    expect(hasArrived(was, sent, now)).toBe(arrived);
  });
});

describe("two devices that type at once", () => {
  /** One device: its box and caret, and the account's text as it last knew it. */
  interface Device {
    text: string;
    caret: number;
    known: string;
    words: string[];
    typing: string;
    saving: boolean;
  }

  it.each(Array.from({ length: 300 }, (_, seed) => seed))("end with the same text (%i)", (seed) => {
    const next = numbers(seed + 1);
    const chinese = seed % 3 === 0;
    const started = seed % 2 === 0 ? "" : chinese ? "开头的话" : "words at the start";
    let account = started;
    let saves = 0;
    let now = 0;
    const due: { at: number; run: () => void }[] = [];
    const later = (ms: number, run: () => void) => due.push({ at: now + ms, run });
    const device = (name: string): Device => ({
      text: started,
      caret: started.length,
      known: started,
      words: Array.from({ length: 12 }, (_, i) =>
        chinese
          ? `${name === "a" ? "甲" : "乙"}${"一二三四五六七八九十百千"[i]}`
          : `${name}${i}word`,
      ),
      typing: "",
      saving: false,
    });
    const devices = [device("a"), device("b")] as const;
    const take = (d: Device, theirs: string) => {
      const { text, place } = joinText(d.known, theirs, d.text);
      d.caret = place(d.caret);
      d.text = text;
      d.known = theirs;
    };
    const other = (d: Device) => (d === devices[0] ? devices[1] : devices[0]);
    // A save goes out, is compared at the account, and its answer comes back.
    const save = (d: Device) => {
      if (d.saving || d.text === d.known) return;
      d.saving = true;
      saves += 1;
      const [sent, from] = [d.text, d.known];
      const line = 100 + next() * 400;
      later(line, () => {
        const held = account !== from && account !== sent ? account : null;
        if (held === null && account !== sent) {
          account = sent;
          const to = other(d);
          later(line, () => {
            if (!to.saving && to.text === to.known) take(to, account);
          });
        }
        later(line, () => {
          d.saving = false;
          if (held !== null) take(d, held);
          else d.known = sent;
          save(d);
        });
      });
    };
    for (const d of devices) {
      let t = next() * 200;
      for (const word of d.words) {
        for (const letter of chinese ? word : `${word} `) {
          t += 30 + next() * 120;
          later(t, () => {
            d.text = d.text.slice(0, d.caret) + letter + d.text.slice(d.caret);
            d.caret += 1;
            later(300 + next() * 1000, () => save(d));
          });
        }
      }
    }
    let lastKey = 0;
    while (due.length > 0) {
      due.sort((x, y) => x.at - y.at);
      const step = due.shift()!;
      now = step.at;
      step.run();
      lastKey = now;
      expect(saves).toBeLessThan(400);
    }
    expect(lastKey).toBeLessThan(60_000);
    const [a, b] = devices;
    expect(a.text).toBe(account);
    expect(b.text).toBe(account);
    for (const word of [...a.words, ...b.words]) {
      expect(account.split(word).length - 1, `${word} in ${JSON.stringify(account)}`).toBe(1);
    }
  });
});

describe("two texts that already hold words of each other", () => {
  const join = (was: string, theirs: string, mine: string) =>
    joinText(withShared(was, theirs, mine), theirs, mine).text;

  it("have them once, and keep apart what each side wrote with a common word in it", () => {
    expect(join("so ", "so ant1 ant2 bee1", "so ant1 ant2 ant3")).toBe("so ant1 ant2 bee1\nant3");
    expect(join("", "I like the grey cat", "see the big dog run now")).toBe(
      "I like the grey cat\nsee the big dog run now",
    );
  });
});

it("keeps an emoji of several signs whole when one side changes it and the other writes beside it", () => {
  const [light, dark] = ["\u{1F44B}\u{1F3FB}", "\u{1F44B}\u{1F3FF}"];
  const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
  const bigger = `${family}\u200D\u{1F466}`;
  for (const [was, changed] of [
    [light, dark],
    [family, bigger],
    [bigger, family],
    ["\u{1F44B}", light],
  ] as const) {
    const { text } = joinText(`hi ${was}`, `hi ${changed}`, `hi ${was} you`);
    expect(text).toContain(changed);
    expect(text).toContain("you");
    expect(joinText(`hi ${was}`, `hi ${was}there`, `hi ${changed}`).text).toContain(changed);
  }
});
