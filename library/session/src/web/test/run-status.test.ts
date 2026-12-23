/**
 * The chat toolbar's run indicator (features/chat/run-status.tsx).
 *
 * - Given a turn is running, then the toolbar shows the quiet spinner named in words, and the
 *   same words beside it, as the `ui-run` section's mark and label.
 * - Given an approval waits, then the mark is the warning hourglass and the words say so.
 * - Given a subagent's call waits, then the status is a button that goes to it, while the turn runs
 *   and after it has ended: a subagent in the background outlives its parent's turn.
 * - Given the conversation is compacting, has settled, or never ran, then the toolbar shows
 *   nothing: a compaction is the stream banner's to tell, and the conversation on screen is read.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RunStatus } from "@prismshadow/penguin-library-session/web/chat/run-status";
import { S, sessionActivityLabel } from "@prismshadow/penguin-web/internal";
import { elementsOf, readMarkup } from "@prismshadow/penguin-web/test-helpers/markup";

const render = (activity: Parameters<typeof RunStatus>[0]["activity"]) =>
  renderToStaticMarkup(createElement(RunStatus, { activity }));

describe("RunStatus", () => {
  it("shows the quiet spinner and its words while a turn runs", () => {
    const label = sessionActivityLabel("running");
    const root = readMarkup(render("running"));
    expect(root.children[0]).toMatchObject({ attrs: { "data-state": "running" } });
    const parts = elementsOf(root);
    const mark = parts.find((e) => e.attrs["data-slot"] === "mark")!;
    expect(
      elementsOf(mark).some((e) => e.attrs.role === "status" && e.attrs["aria-label"] === label),
    ).toBe(true);
    const words = parts.find((e) => e.attrs["data-slot"] === "label")!;
    expect(words.children).toEqual([label]);
  });

  it("turns to the warning hourglass, named for the person, only while an approval waits", () => {
    const root = readMarkup(
      renderToStaticMarkup(createElement(RunStatus, { activity: "running", waiting: true })),
    );
    expect(root.children[0]).toMatchObject({ attrs: { "data-state": "waiting" } });
    const parts = elementsOf(root);
    const words = parts.find((e) => e.attrs["data-slot"] === "label")!;
    expect(words.children).toEqual([S.chat.runWaiting]);
    expect(render("running")).not.toContain("--warning");
  });

  it("is a way to a subagent that waits, also after the turn has ended", () => {
    for (const activity of ["running", null] as const) {
      const root = readMarkup(
        renderToStaticMarkup(
          createElement(RunStatus, { activity, waiting: true, onShow: () => undefined }),
        ),
      );
      const press = elementsOf(root).find((e) => e.tag === "button")!;
      expect(press.attrs["aria-label"]).toBe(
        `${S.chat.runWaiting} · ${S.subagentPanel.showWaiting}`,
      );
      const words = elementsOf(root).find((e) => e.attrs["data-slot"] === "label")!;
      expect(words.children).toEqual([S.chat.runWaiting]);
    }
  });

  it("shows nothing while compacting, once settled, or for a conversation that never ran", () => {
    expect(render("compacting")).toBe("");
    expect(render("completedUnread")).toBe("");
    expect(render(null)).toBe("");
  });
});
