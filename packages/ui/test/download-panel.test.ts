/**
 * The download panel (shell/download-panel).
 *
 * - It lists one row per download under the header: a running row draws its bar, its amount and
 *   its words (the bar with its value), every other row its words alone, and each row its
 *   actions as named buttons.
 * - The clear press is there only when the caller offers it; the close cross always is.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { DownloadPanel } from "../src/components/shell/download-panel/download-panel";
import type {
  DownloadPanelProps,
  DownloadRowView,
} from "../src/components/shell/download-panel/download-panel";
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
      onClose: noop,
      closeLabel: "Close downloads",
      ...over,
    }),
  );

describe("DownloadPanel", () => {
  it("lists each download with its transfer line or its words, and its actions as named buttons", () => {
    const html = render();
    expect(html).toContain("Downloads (1 in progress)");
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

  it("offers the clear press only when the caller does, and the close cross always", () => {
    expect(render()).toContain('aria-label="Close downloads"');
    expect(render()).not.toContain("Clear finished");
    expect(render({ clear: { label: "Clear finished", onClick: noop } })).toContain(
      ">Clear finished<",
    );
  });
});
