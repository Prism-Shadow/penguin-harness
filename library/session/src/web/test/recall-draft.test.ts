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
 * nextReturned: given several messages that came back at once, they end up in the draft in the
 * order they were sent, in front of what was typed since; one already asked for is not asked for
 * again. While one is still awaited, none older than it is taken: it would stand below the late one.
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
} from "@prismshadow/penguin-library-session/web/chat/older-recall-draft";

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
});

describe("mergeRecalledDraft — staged goal chip", () => {
  it("releases the chip only when files come back while it is staged", () => {
    expect(merge({ goalOn: true, recalledFiles: 1 }).dropGoal).toBe(true);
    expect(merge({ goalOn: true, recalledFiles: 0 }).dropGoal).toBe(false);
    expect(merge({ goalOn: false, recalledFiles: 1 }).dropGoal).toBe(false);
  });
});

describe("nextReturned — several messages at once", () => {
  it("puts them into the draft in the order they were sent, each once", () => {
    const returned = [
      { id: "a", text: "first" },
      { id: "b", text: "second" },
      { id: "c", text: "third" },
    ];
    const asked = new Set<string>();
    let draft = "typed since";
    const next = () => nextReturned(returned, asked, new Set());
    for (let taken = next(); taken; taken = next()) {
      asked.add(taken.id);
      draft = merge({ recalledText: taken.text, currentText: draft }).text;
    }
    expect(draft).toBe("first\nsecond\nthird\ntyped since");
  });

  it("takes none that is older than one it still waits for", () => {
    const returned = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(nextReturned(returned, new Set(["c"]), new Set(["c"]))).toBeUndefined();
    expect(nextReturned(returned, new Set(["b", "c"]), new Set(["b"]))).toBeUndefined();
    expect(nextReturned(returned, new Set(["b"]), new Set(["b"]))).toEqual({ id: "c" });
    expect(nextReturned(returned, new Set(["c"]), new Set())).toEqual({ id: "b" });
  });
});

describe("notInTray — what the box does not have yet", () => {
  const file = (n: number) => ({ fileName: `${n}.txt`, dataUrl: `data:text/plain;base64,${n}` });
  const message = {
    text: "two files",
    images: ["data:one", "data:two"],
    files: [file(1), file(2)],
  };
  const tray = (images: string[], files: (typeof message)["files"] = []) =>
    ({
      images: images.map((url) => ({ url })),
      files: files.map(({ fileName, dataUrl }) => ({ name: fileName, url: dataUrl })),
      audio: [],
    }) as unknown as TraySnapshot;

  it("is all of it for an empty tray", () => {
    expect(notInTray(message, tray([]))).toMatchObject({
      images: message.images,
      files: message.files,
    });
  });

  it("is the rest when another message's file is there, or a part of this one's", () => {
    expect(notInTray(message, tray(["data:other", "data:two"], [file(1)]))).toMatchObject({
      images: ["data:one"],
      files: [file(2)],
    });
  });

  it("has a file that only says the same as one that is there", () => {
    const copy = { ...file(1), fileName: "copy of 1.txt" };
    expect(
      notInTray({ ...message, files: [file(1), copy] }, tray(message.images, [file(1)])),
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
