/**
 * Settings › General's Tab order (components/account/app-info-dialog.tsx): every element in the body
 * that a Tab stops on, in document order. A Tab stop inside a folded panel cannot take focus, so
 * a folded panel must hold none.
 *
 * - With both folds closed, the folded panels are mounted (`aria-controls` resolves) but empty,
 *   and the last stop is the licences fold's toggle.
 * - Opened, the licences fold's links and buttons follow its toggle.
 * - In the desktop window with no desktop app linked, the update card is one line saying so
 *   with a Retry action, and offers no check button.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppInfoBody, type AppInfoBodyProps } from "../src/components/account/app-info-dialog";

import { S, setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

const props = (over: Partial<AppInfoBodyProps> = {}): AppInfoBodyProps => ({
  mode: "release",
  flow: { kind: "up-to-date", version: "0.2.13" },
  currentVersion: "0.2.13",
  buildDate: "2026-09-15",
  locale: "zh",
  notesExpanded: false,
  onToggleNotes: () => {},
  notesPanelId: "notes-panel",
  licensesExpanded: false,
  onToggleLicenses: () => {},
  licensesPanelId: "licenses-panel",
  ...over,
});

const render = (over: Partial<AppInfoBodyProps> = {}): string =>
  renderToStaticMarkup(createElement(AppInfoBody, props(over)));

/**
 * The Tab stops as text names: every opening tag in the body that `FOCUSABLE_SELECTOR` matches
 * (an enabled button, a link with an href, an enabled form control, a tabindex other than -1),
 * named by its text with tags stripped.
 */
function tabRing(html: string): string[] {
  const stops: string[] = [];
  const opening = /<(button|a|input|select|textarea|[a-z][a-z0-9]*)\b([^>]*)>/g;
  for (const m of html.matchAll(opening)) {
    const [tag = "", attrs = ""] = [m[1], m[2]];
    const enabled = !/\sdisabled(?:=|\s|$)/.test(attrs);
    const focusable =
      (tag === "button" && enabled) ||
      (tag === "a" && /\shref="/.test(attrs)) ||
      (["input", "select", "textarea"].includes(tag) && enabled) ||
      /\stabindex="(?!-1")[^"]*"/.test(attrs);
    if (!focusable) continue;
    const end = html.indexOf(`</${tag}>`, m.index);
    const inner = end < 0 ? "" : html.slice(m.index + m[0].length, end);
    stops.push(inner.replace(/<[^>]*>/g, "").trim());
  }
  return stops;
}

/** What a panel element (by id) holds, or null when no element carries the id. */
function panelContent(html: string, id: string): string | null {
  const m = new RegExp(`<(\\w+)[^>]*\\sid="${id}"[^>]*>`).exec(html);
  if (m === null) return null;
  const end = html.indexOf(`</${m[1]}>`, m.index);
  return html.slice(m.index + m[0].length, end);
}

afterEach(() => {
  setActiveStrings(zh);
});

describe("Settings › General's Tab order", () => {
  it("with both folds closed, holds nothing folded away and ends on the licences fold", () => {
    const html = render();
    const ring = tabRing(html);
    const licenses = ring.indexOf(S.appInfo.licenses);

    // Both panels are mounted for their toggles' aria-controls, and fold nothing focusable away.
    expect(panelContent(html, "notes-panel")).toBe("");
    expect(panelContent(html, "licenses-panel")).toBe("");
    expect(licenses).toBe(ring.length - 1);
  });

  it("opened, the licences follow their toggle", () => {
    const html = render({ licensesExpanded: true, notesExpanded: true });
    const ring = tabRing(html);
    const licenses = ring.indexOf(S.appInfo.licenses);

    expect(licenses).toBeGreaterThan(0);
    expect(ring.length - 1).toBeGreaterThan(licenses);
    expect(ring.at(-1)).toBe(S.appInfo.creditsLicenseText);
  });
});

describe("the update card while the desktop app is not connected", () => {
  it("says so on one line with a Retry action, and offers no check", () => {
    for (const strings of [zh, en]) {
      setActiveStrings(strings);
      const html = render({ mode: "client", flow: { kind: "unlinked" } });
      expect(html).toContain(S.update.unlinked);
      // Retry is the line's one action, a link-style kit button after the sentence.
      expect(tabRing(html)).toContain(S.update.retry);
      expect(tabRing(html)).not.toContain(S.update.checkNow);
    }
  });
});
