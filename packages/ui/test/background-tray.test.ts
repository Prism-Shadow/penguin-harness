/**
 * BackgroundTray (src/components/chat/background-tray/background-tray.tsx): work that goes on
 * behind the conversation, on the composer's top edge.
 *
 * - Given one task, the tray is its row: the state named, the title, what it is doing, Stop.
 * - Given several, they fold into one line that says whether it is open; the rows show only then.
 * - Given a task that is over, its row has its settled time and nothing to stop.
 * - Given a task that waits, its time so far stands in whole seconds, none if it has not begun, and Stop stays.
 * - Given a stop that has been asked for, Stop waits.
 * - Given no task, nothing is drawn.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { BackgroundTray } from "../src/components/chat/background-tray/background-tray";
import type { BackgroundTaskRow } from "../src/components/chat/background-tray/background-tray";
import { renderStatic } from "../src/testing";

const row = (id: string, more: Partial<BackgroundTaskRow> = {}): BackgroundTaskRow => ({
  id,
  state: "running",
  stateLabel: "Running",
  title: `Task ${id}`,
  detail: "Reads the notes",
  onOpen: () => {},
  onStop: () => {},
  stopLabel: "Stop",
  ...more,
});
const tray = (rows: BackgroundTaskRow[], open?: boolean) =>
  renderStatic(
    createElement(BackgroundTray, {
      label: "Background tasks",
      rows,
      ...(open !== undefined
        ? { summary: { ...row("all", { title: "2 tasks" }), open, onToggle: () => {} } }
        : {}),
    }),
  );
const stops = (html: string) => html.match(/<button[^>]*aria-label="Stop"[^>]*>/g) ?? [];

describe("BackgroundTray", () => {
  it("is one task's row, its state named, then its title, its step and Stop", () => {
    const html = tray([row("a")]);
    const order = ['aria-label="Running"', "Task a", "Reads the notes", 'aria-label="Stop"'];
    const places = order.map((part) => html.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((x, y) => x - y));
    expect(html).not.toContain("aria-expanded");
  });

  it("folds several into one line, and shows their rows once it is open", () => {
    const rows = [row("a"), row("b")];
    const folded = tray(rows, false);
    expect(folded).toContain('aria-expanded="false"');
    expect(folded).toContain("2 tasks");
    expect(folded).not.toContain("Task a");
    const open = tray(rows, true);
    expect(open).toContain('aria-expanded="true"');
    expect(open.match(/<li/g)).toHaveLength(2);
  });

  it("gives a task that is over its settled time and no Stop", () => {
    const { onStop: _onStop, ...over } = row("a", { state: "failed", durationMs: 65_000 });
    const html = tray([over]);
    expect(html).toContain("1m5s");
    expect(stops(html)).toHaveLength(0);
  });

  it("stands a waiting task's time still, in whole seconds, and still offers Stop", () => {
    const html = tray([row("a", { state: "queued", pausedMs: 12_700 })]);
    expect(html).toContain(">12s<");
    expect(tray([row("a", { state: "queued", pausedMs: 80 })])).not.toContain(">0s<");
    expect(stops(html)).toHaveLength(1);
  });

  it("holds Stop while a stop is under way", () => {
    expect(stops(tray([row("a", { stopping: true })]))[0]).toContain("disabled");
    expect(stops(tray([row("a")]))[0]).not.toContain('disabled=""');
  });

  it("draws nothing without a task", () => {
    expect(tray([])).toBe("");
  });
});
