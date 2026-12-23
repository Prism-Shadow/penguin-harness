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
 * again.
 *
 * mergeRestoredSkills: a stopped run's message put back by 「[修改]」 brings the Skills it was sent
 * with. Given Skills already picked, they stay and the message's join after them, each once;
 * given a Skill the Agent no longer has, it is not picked.
 */
import { describe, expect, it } from "vitest";
import {
  mergeRecalledDraft,
  mergeRestoredSkills,
  nextReturned,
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
    for (let next = nextReturned(returned, asked); next; next = nextReturned(returned, asked)) {
      asked.add(next.id);
      draft = merge({ recalledText: next.text, currentText: draft }).text;
    }
    expect(draft).toBe("first\nsecond\nthird\ntyped since");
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
