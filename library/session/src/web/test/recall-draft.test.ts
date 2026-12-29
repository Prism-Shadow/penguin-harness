/**
 * mergeRecalledDraft: how a recalled queued message (#287) merges back into the composer.
 *
 * Two rules live here. The recalled text goes in front of whatever is typed (it was composed
 * first), joined by a newline only when both sides carry text. And a staged goal chip is
 * released exactly when file attachments come back: a goal draft cannot carry files (engaging
 * the chip clears them, the server refuses them), and the recalled files' scratchpad copies
 * are already deleted server-side — keeping the chip would park their only remaining copy
 * behind a Send that can never enable.
 *
 * A message that came later than older ones goes below their words, as long as the draft begins with
 * them; after they were changed or sent, it goes on top like any other.
 *
 * nextReturned: given several messages that came back at once, they end up in the draft in the
 * order they were sent, in front of what was typed since; one already asked for is not asked for
 * again. While another page is taking one, none older than it is taken.
 *
 * notInTray: a page that went before the server heard that it has a message finds the message offered
 * again. Of what was attached, what the box has already stays as it is and the rest is put to it.
 *
 * mergeRestoredSkills: a stopped run's message put back by 「[修改]」 brings the Skills it was sent
 * with. Given Skills already picked, they stay and the message's join after them, each once;
 * given a Skill the Agent no longer has, it is not picked.
 */
import { describe, expect, it } from "vitest";
import type { TraySnapshot } from "@prismshadow/penguin-web/internal";
import {
  mergeRecalledDraft,
  mergeRestoredSkills,
  nextReturned,
  notInTray,
} from "@prismshadow/penguin-library-session/web/chat/recall-draft";

const merge = (over: Partial<Parameters<typeof mergeRecalledDraft>[0]> = {}) =>
  mergeRecalledDraft({
    recalledText: "recalled",
    currentText: "",
    recalledFiles: 0,
    goalOn: false,
    ...over,
  });

describe("mergeRecalledDraft — text placement", () => {
  it("recalled text lands in front of the current draft, newline-joined", () => {
    expect(merge({ currentText: "already typed" }).text).toBe("recalled\nalready typed");
  });

  it("either side alone comes through without a stray newline", () => {
    expect(merge().text).toBe("recalled");
    // An attachments-only recall (empty text) leaves the typed draft untouched.
    expect(merge({ recalledText: "", currentText: "already typed" }).text).toBe("already typed");
  });

  it("a whitespace-only draft counts as empty", () => {
    expect(merge({ currentText: "  \n " }).text).toBe("recalled");
    expect(merge({ recalledText: "", currentText: "  " }).text).toBe("");
  });

  it.each([
    ["alone", "one\ntwo", "one\ntwo\nrecalled"],
    ["over more", "one\ntwo\ntyped", "one\ntwo\nrecalled\ntyped"],
    ["continued on their line", "one\ntwo and more\ntyped", "one\ntwo and more\nrecalled\ntyped"],
    ["changed since", "one\n2\ntyped", "recalled\none\n2\ntyped"],
    ["sent since", "", "recalled"],
  ])("goes below the words that were sent before it: %s", (_, currentText, text) => {
    expect(merge({ currentText, above: "one\ntwo" }).text).toBe(text);
  });

  it("without words leaves the draft as it is below older words", () => {
    const currentText = "one\ntwo\ntyped";
    expect(merge({ recalledText: "", currentText, above: "one\ntwo" }).text).toBe(currentText);
  });
});

describe("mergeRecalledDraft — staged goal chip", () => {
  it("releases the chip only when files come back while it is staged", () => {
    expect(merge({ goalOn: true, recalledFiles: 1 }).dropGoal).toBe(true);
    expect(merge({ goalOn: true, recalledFiles: 0 }).dropGoal).toBe(false);
    expect(merge({ goalOn: false, recalledFiles: 1 }).dropGoal).toBe(false);
  });
});

describe("nextReturned — several messages at once", () => {
  const known = (asked: string, awaited = "") =>
    new Map([...asked].map((id) => [id, { asked: true, awaited: awaited.includes(id) }]));

  it("puts them into the draft in the order they were sent, each once", () => {
    const returned = [
      { id: "a", text: "first" },
      { id: "b", text: "second" },
      { id: "c", text: "third" },
    ];
    let asked = "";
    let draft = "typed since";
    const next = () => nextReturned(returned, known(asked));
    for (let taken = next(); taken; taken = next()) {
      asked += taken.id;
      draft = merge({ recalledText: taken.text, currentText: draft }).text;
    }
    expect(draft).toBe("first\nsecond\nthird\ntyped since");
  });

  it("takes none that is older than one another page is taking", () => {
    const returned = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(nextReturned(returned, known("c", "c"))).toBeUndefined();
    expect(nextReturned(returned, known("bc", "b"))).toBeUndefined();
    expect(nextReturned(returned, known("b", "b"))).toEqual({ id: "c" });
    expect(nextReturned(returned, known("c"))).toEqual({ id: "b" });
  });
});

describe("notInTray — what the box does not have yet", () => {
  const file = (n: number) => ({ fileName: `${n}.txt`, dataUrl: `data:text/plain;base64,${n}` });
  const message = {
    text: "two files",
    images: ["data:one", "data:two"],
    audio: ["data:audio/wav;base64,1", "data:audio/wav;base64,2"],
    files: [file(1), file(2)],
  };
  const tray = (images: string[], files: (typeof message)["files"] = [], audio: string[] = []) =>
    ({
      images: images.map((url) => ({ url })),
      audio: audio.map((url) => ({ url })),
      files: files.map(({ fileName, dataUrl }) => ({ name: fileName, url: dataUrl })),
    }) as unknown as TraySnapshot;

  it("is all of it for an empty tray", () => {
    const { images, audio, files } = message;
    expect(notInTray(message, tray([]))).toEqual({ images, audio, files });
  });

  it("is the rest when another message's file is there, or a part of this one's", () => {
    const there = tray(["data:other", "data:two"], [file(1)], ["data:audio/wav;base64,2"]);
    expect(notInTray(message, there)).toEqual({
      images: ["data:one"],
      audio: ["data:audio/wav;base64,1"],
      files: [file(2)],
    });
  });

  it("has a file that only says the same as one that is there", () => {
    const copy = { ...file(1), fileName: "copy of 1.txt" };
    expect(
      notInTray(
        { ...message, audio: undefined, files: [file(1), copy] },
        tray(message.images, [file(1)]),
      ),
    ).toEqual({ images: [], audio: [], files: [copy] });
  });
});

describe("mergeRestoredSkills — a stopped message's Skills", () => {
  it("keeps the current picks and adds the message's after them, each once", () => {
    expect(
      mergeRestoredSkills({
        selected: ["review"],
        restored: ["deploy", "review", "deploy"],
        installed: ["deploy", "review"],
      }),
    ).toEqual(["review", "deploy"]);
  });

  it("leaves out a Skill the Agent no longer has", () => {
    expect(
      mergeRestoredSkills({ selected: [], restored: ["gone", "deploy"], installed: ["deploy"] }),
    ).toEqual(["deploy"]);
  });
});
