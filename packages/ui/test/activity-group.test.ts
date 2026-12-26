/**
 * ActivityGroup (src/components/chat/activity-group/activity-group.tsx): the frame, activity and
 * tree hooks' markup and the expand policy's first render — open while running, closed once
 * settled, forced open by a pending approval, a static head with no body — for the agent's work
 * and a harness event alike; a failure's title takes the danger ink, and the title stays
 * sentence case (a theme uppercases it through the hook, never the component); a settled head
 * that needs attention says so on the hook (`data-attention`), so a theme that draws no status
 * marks keeps the mark that says why. A head that does not expand carries the caller's text
 * actions after its duration (a failed row's Report); an expandable head is one button and
 * renders none, its open body ending in the detail and the actions instead. The app's
 * containers decide the state; this reads what the card draws.
 *
 * The settle's motion, as far as a first render shows it: the body is a fold (the theme's layout
 * motion folds it away when the run settles), and a card that renders already settled, or rows
 * that are there when the body opens, carry no `data-reveal` — a transcript that loads moves
 * nothing. (The reveal itself needs a change on screen; fold.test.ts covers the fold's phases.)
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ActivityGroup } from "../src/components/chat/activity-group/activity-group";
import type { ActivityGroupProps } from "../src/components/chat/activity-group/activity-group";
import { renderStatic, markupStructure } from "../src/testing";

const ROWS = [
  { key: 1, content: "first step" },
  { key: 2, content: "second step" },
];

const card = (props: Partial<ActivityGroupProps>) =>
  renderStatic(
    createElement(ActivityGroup, { kind: "tool", state: "done", title: "Done", ...props }),
  );

describe("ActivityGroup", () => {
  it("opens while running, a sticky head over rows one tree level down, the last marked", () => {
    const html = card({
      state: "running",
      stepRunning: true,
      title: "Running",
      count: "2 steps",
      rows: ROWS,
    });
    expect(html).toMatch(
      /<div class="ui-frame [^"]*" data-activity-frame="" data-group-frame="" data-has-body=""><button type="button" data-group-header/,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(
      /class="ui-activity sticky [^"]*" data-slot="head" data-kind="tool" data-state="running"/,
    );
    expect(html).toContain(">2 steps</span>");
    expect(html).toContain('data-slot="progress"');
    expect(html).toMatch(
      /<div data-layout-motion="true" data-fold="settled" data-slot="body" class="grid"><div class="min-h-0 min-w-0 ui-tree [^"]*" data-no-root="">/,
    );
    expect(html).toContain('<div data-depth="1">first step</div>');
    expect(html).toContain('<div data-depth="1" data-last="true">second step</div>');
  });

  it("moves nothing on a first render: no reveal on the title, the mark or the rows already there", () => {
    for (const props of [
      { state: "running" as const, title: "Running", rows: ROWS },
      { durationMs: 2300, rows: ROWS },
      { state: "failed" as const, title: "Failed", pending: true, rows: ROWS },
    ]) {
      expect(card(props)).not.toContain("data-reveal");
    }
  });

  it("starts collapsed once settled, its duration settled and no progress slot", () => {
    const html = card({ durationMs: 2300, rows: ROWS });
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-state="done"');
    expect(html).toContain(">2.3s</span>");
    expect(html).not.toContain('data-slot="progress"');
    expect(html).not.toContain("first step");
  });

  it("is forced open by a pending approval, whose buttons live in the body", () => {
    const html = card({ pending: true, rows: ROWS });
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("first step");
  });

  it("is a static head with no body, its detail and duration after the title", () => {
    const html = card({ kind: "event", title: "Compacted", detail: "12 tools", durationMs: 1500 });
    expect(html).not.toContain("<button");
    expect(html).not.toContain('data-slot="toggle"');
    expect(html).toContain('data-kind="event" data-state="done"');
    expect(html).toMatch(/>Compacted<\/span><span data-slot="detail" data-tooltip="12 tools"/);
    expect(html).toContain(">1.5s</span>");
  });

  it("folds a failure onto the error state, closed, its title in the danger ink", () => {
    const html = card({ kind: "event", state: "failed", title: "Compaction", children: "report" });
    expect(html).toContain('data-state="error"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/<span data-slot="label" class="[^"]*">Compaction</);
  });

  it("shows a failed static head's actions after its duration; an expandable head renders none", () => {
    const actions = createElement("button", { type: "button", "data-act": "" }, "Report");
    const fixed = card({
      kind: "event",
      state: "failed",
      title: "Compaction",
      durationMs: 1500,
      actions,
    });
    expect(fixed).toMatch(
      />1\.5s<\/span>.*<span data-slot="actions"[^>]*><button type="button" data-act="">Report</,
    );
    const expandable = card({
      kind: "event",
      state: "failed",
      title: "Compaction",
      rows: ROWS,
      actions,
    });
    expect(expandable).not.toContain('data-act=""');
  });

  it("ends an expandable failed card's open body with its detail and actions, none in the head", () => {
    const actions = createElement("button", { type: "button", "data-act": "" }, "Report");
    const html = card({
      kind: "event",
      state: "failed",
      title: "Compaction",
      detail: "failed (the provider refused)",
      pending: true,
      rows: ROWS,
      actions,
    });
    const [head, body] = html.split('data-slot="body"');
    expect(head).not.toContain('data-act=""');
    expect(body).toMatch(
      /second step<\/div><div data-slot="foot"[^>]*><span[^>]*>failed \(the provider refused\)<\/span><span data-slot="actions"[^>]*><button type="button" data-act="">Report</,
    );
  });

  it("keeps a one-piece body out of the tree, and its title in sentence case", () => {
    const html = card({ kind: "event", state: "running", title: "Compacting", children: "report" });
    expect(markupStructure(html)).toContain('data-slot="body"><div>report</div>');
    expect(html).not.toContain("ui-tree");
  });

  it("tells the theme a settled head needs attention, expandable or not, and only when it does", () => {
    const mark = createElement("span", { "data-tooltip": "why" }, "!");
    for (const body of [{ children: "report" }, {}]) {
      const flagged = card({ kind: "event", title: "Compacted", mark, attention: true, ...body });
      expect(flagged).toMatch(/class="ui-activity [^"]*"[^>]*data-attention=""/);
      expect(flagged).toContain('data-tooltip="why"');
      expect(card({ kind: "event", title: "Compacted", mark, ...body })).not.toContain(
        "data-attention",
      );
    }
  });
});
