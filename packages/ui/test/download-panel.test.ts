/**
 * The download panel (overlays/download-panel).
 *
 * - Unfolded, it lists one row per download under the header: a running row draws its bar, its
 *   amount and its words (the bar with its value), every other row its words alone, and
 *   each row its actions as named buttons.
 * - Folded, only the header stays: no row is drawn, and the caret says it unfolds.
 * - The clear press is there only when the caller offers it.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { DownloadPanel } from "../src/components/overlays/download-panel/download-panel";
import type {
  DownloadPanelProps,
  DownloadRowView,
} from "../src/components/overlays/download-panel/download-panel";
import { ICONS } from "../src/components/icons/icons";
import { renderStatic } from "../src/testing";

const noop = () => undefined;

const ROWS: DownloadRowView[] = [
  {
    id: "1",
    name: "build.tar.gz",
    phase: "running",
    status: "1.2MB/s, 8 s left",
    amount: "3.2 / 9.6 MB",
    value: 32,
    max: 96,
    actions: [{ id: "cancel", glyph: ICONS.cross, label: "Cancel", onClick: noop }],
  },
  {
    id: "2",
    name: "dump.sql",
    phase: "failed",
    status: "Error 413: File exceeds the limit",
    actions: [
      { id: "retry", glyph: ICONS.rotateCw, label: "Retry", onClick: noop },
      { id: "remove", glyph: ICONS.trash, label: "Remove from list", onClick: noop },
    ],
  },
];

const render = (over: Partial<DownloadPanelProps> = {}) =>
  renderStatic(
    createElement(DownloadPanel, {
      title: "Downloads (1 in progress)",
      rows: ROWS,
      listLabel: "Downloads",
      expanded: true,
      onToggle: noop,
      toggleLabel: "Hide downloads",
      onClose: noop,
      closeLabel: "Close",
      floating: false,
      ...over,
    }),
  );

describe("DownloadPanel", () => {
  it("lists each download with its transfer line or its words, and its actions as named buttons", () => {
    const html = render();
    expect(html).toContain("Downloads (1 in progress)");
    expect(html).toContain('aria-expanded="true"');
    const running = html.slice(html.indexOf('data-download="running"'), html.indexOf("dump.sql"));
    expect(running).toContain("1.2MB/s, 8 s left");
    expect(running).toContain("3.2 / 9.6 MB");
    expect(running).toContain('aria-valuenow="32"');
    expect(running).toContain('aria-label="Cancel"');
    const failed = html.slice(html.indexOf('data-download="failed"'));
    expect(failed).toContain("Error 413: File exceeds the limit");
    expect(failed).not.toContain('role="progressbar"');
    expect(failed.indexOf('aria-label="Retry"')).toBeLessThan(
      failed.indexOf('aria-label="Remove from list"'),
    );
  });

  it("folds to the header alone, the caret saying it unfolds", () => {
    const html = render({ expanded: false, toggleLabel: "Show downloads" });
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Show downloads"');
    expect(html).not.toContain("build.tar.gz");
    expect(html).not.toContain("<li");
  });

  it("offers the clear press only when the caller does", () => {
    expect(render()).not.toContain("Clear finished");
    expect(render({ clear: { label: "Clear finished", onClick: noop } })).toContain(
      ">Clear finished<",
    );
  });
});
