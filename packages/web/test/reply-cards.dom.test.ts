// @vitest-environment jsdom
/**
 * The cards of a reply (src/reply-cards): every type draws without a word lost, a pick and a form
 * fill the message box, an answered question shows its answer and takes no more, and what can't be
 * drawn is one line with the source folded under it. A card fades in as it comes into its reply.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { A2uiActionsProvider, type A2uiActions } from "../src/reply-cards/actions";
import { ReplyCardBlock } from "../src/reply-cards/reply-card";
import { chartSummary } from "../src/reply-cards/chart-words";
import { S } from "../src/lib/strings";
import { LocaleProvider } from "../src/state/locale";
import { renderDocumentFence } from "../src/lib/document-grammar";

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.getAnimations ??= () => [];
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const words = () => S.chat.a2ui;
async function draw(spec: unknown, actions: Partial<A2uiActions> = {}, streaming = false) {
  await act(async () =>
    root.render(
      createElement(
        LocaleProvider,
        null,
        createElement(
          A2uiActionsProvider,
          { value: { interactive: true, fill: () => {}, lang: "en", ...actions } },
          createElement(ReplyCardBlock, {
            source: typeof spec === "string" ? spec : JSON.stringify(spec),
            streaming,
          }),
        ),
      ),
    ),
  );
}
const press = (text: string) => {
  const button = [...host.querySelectorAll<HTMLElement>("button")].find((el) =>
    el.textContent?.includes(text),
  );
  expect(button, text).toBeDefined();
  return act(async () => button!.click());
};

const CHOICE = {
  type: "choice",
  question: "Which store?",
  options: [
    { label: "SQLite", description: "One file", recommended: true },
    { label: "PostgreSQL", value: "Use PostgreSQL" },
  ],
  allowOther: true,
};
const FORM = {
  type: "form",
  title: "Nightly check",
  fields: [
    { id: "name", label: "Name", kind: "text", required: true },
    { id: "count", label: "Runs", kind: "number", min: 1, max: 9, unit: "times", default: 3 },
    { id: "tell", label: "Tell me", kind: "switch" },
  ],
  submitLabel: "Schedule",
};

describe("every type", () => {
  it.each([
    [
      "choice",
      CHOICE,
      () => ["Which store?", "SQLite", "One file", words().recommended, words().other],
    ],
    ["form", FORM, () => ["Nightly check", "Name", "Runs", "1–9 times", "Tell me", "Schedule"]],
    [
      "steps",
      {
        type: "steps",
        title: "Move",
        steps: [{ warning: "Back up", text: "Stop `it`", note: "Slow", code: "stop" }],
      },
      () => ["Move", "Back up", "Stop", "Slow", "stop"],
    ],
    ["callout", { type: "callout", tone: "tip", text: "Shorter" }, () => [words().tip, "Shorter"]],
    [
      "weather",
      {
        type: "weather",
        place: "Lisbon",
        condition: "rain",
        temp: 18,
        humidity: 60,
        source: "Station",
        asOf: "2026-10-04T14:00Z",
        hourly: [
          { time: "14:00", temp: 18, condition: "fog", precip: 40 },
          { time: "15:00", temp: 17 },
        ],
        daily: [
          { date: "2026-10-04", high: 20, low: 11, condition: "snow" },
          { date: "2026-10-05", high: 21, low: 12, condition: "wind" },
        ],
      },
      () => ["Lisbon", "18°", "60%", "Station", "40%", "11°", words().conditions.snow],
    ],
    [
      "clock",
      { type: "clock", zones: [{ zone: "UTC", label: "Harbour" }, { zone: "Asia/Tokyo" }] },
      () => ["Harbour", "Tokyo"],
    ],
    [
      "countdown",
      { type: "countdown", to: "2020-01-01", label: "Launch", doneLabel: "Out" },
      () => ["Launch", "Out", "2020-01-01"],
    ],
    [
      "metrics",
      {
        type: "metrics",
        items: [
          {
            label: "Disk",
            value: 90,
            max: 100,
            unit: "GB",
            kind: "used",
            warn: 80,
            delta: 2,
            history: [1, 2],
          },
        ],
        asOf: "2026-10-04T14:00Z",
      },
      () => ["Disk", "90", "GB", words().ratherHigh, words().ofWhole("100 GB"), "+2 GB"],
    ],
    [
      "resources",
      {
        type: "resources",
        host: "build-01",
        cpu: { percent: 97 },
        disks: [{ path: "/data", used: 9, total: 10 }],
      },
      () => ["build-01", "97", words().tooHigh, "/data", "9 / 10 GB"],
    ],
  ])("%s", async (type, spec, texts) => {
    await draw(spec);
    const card = host.querySelector(`[data-a2ui=${type}]`);
    expect(card).not.toBeNull();
    if (card?.getAttribute("role") === "group") {
      const named = document.getElementById(card.getAttribute("aria-labelledby") ?? "");
      expect(card.getAttribute("aria-label") ?? named?.textContent).toBeTruthy();
    }
    for (const text of texts()) expect(host.textContent).toContain(text);
  });

  it("a chart keeps its room and is told in words", async () => {
    const chart = {
      type: "chart" as const,
      kind: "bar" as const,
      title: "Builds",
      categories: ["Mon", "Tue"],
      series: [{ label: "main", values: [2, null] }],
      yUnit: "s",
    };
    await draw(chart);
    expect(host.querySelector("[data-a2ui=chart]")?.textContent).toContain("Builds");
    expect(chartSummary(chart, words())).toContain("main 2 s");
  });
});

describe("answers", () => {
  it("a pick fills the message box, again at a second press, and Other… empties it", async () => {
    const fill = vi.fn();
    await draw(CHOICE, { fill });
    await press("PostgreSQL");
    await press("PostgreSQL");
    expect(fill.mock.calls).toEqual([["Use PostgreSQL"], ["Use PostgreSQL"]]);
    await press(words().other);
    expect(fill).toHaveBeenLastCalledWith("");
    expect(host.querySelector("[aria-pressed=true]")).toBeNull();
  });

  it("several picks wait for the button", async () => {
    const fill = vi.fn();
    await draw({ ...CHOICE, multiple: true }, { fill });
    await press("PostgreSQL");
    await press("SQLite");
    expect(fill).not.toHaveBeenCalled();
    await press(words().fill);
    expect(fill).toHaveBeenCalledWith("SQLite, Use PostgreSQL");
  });

  it("an answered question shows its answer and takes no other", async () => {
    const fill = vi.fn();
    await draw(CHOICE, { interactive: false, fill, answeredWith: "SQLite" });
    expect(host.querySelector("[aria-pressed=true]")?.textContent).toContain("SQLite");
    await press("PostgreSQL");
    expect(fill).not.toHaveBeenCalled();
  });

  it("a form says what is missing, goes there, and fills once it is right", async () => {
    const fill = vi.fn();
    await draw(FORM, { fill });
    await press("Schedule");
    expect(fill).not.toHaveBeenCalled();
    expect(host.textContent).toContain(words().fillThis);
    const name = host.querySelector<HTMLInputElement>("input")!;
    expect(document.activeElement).toBe(name);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        name,
        "Harbour",
      );
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Schedule");
    expect(fill).toHaveBeenCalledWith("Name: Harbour\nRuns: 3 times\nTell me: No");
  });
});

describe("what can't be drawn", () => {
  it("is one line, the source folded under it", async () => {
    await draw({ type: "metrics", items: [{ label: "CPU", value: "a lot" }] });
    expect(host.textContent).toBe(words().notDrawn);
    await press(words().notDrawn);
    expect(host.textContent).toContain("a lot");
    expect(host.textContent).toContain(words().notDrawnWhy);
  });

  it("waits as a line while the reply streams", async () => {
    await draw('{"type":"cho', {}, true);
    expect(host.textContent).toBe(words().composing);
  });

  it("shows no code block while the fence's own name is being written", () => {
    for (const begun of ["", "a", "a2", "a2u"])
      expect(renderDocumentFence(begun, "", true)).toBeNull();
    // Any other fence, one with code in it, and one that stays like this are the document's.
    expect(renderDocumentFence("ts", "", true)).toBeUndefined();
    expect(renderDocumentFence("", "ls", true)).toBeUndefined();
    expect(renderDocumentFence("a", "", false)).toBeUndefined();
  });
});

it("a card comes into its reply with the kit's arrival, in every theme", async () => {
  const sheet = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../kit/src/styles/reader.css"),
    "utf8",
  );
  const arrives = /([^{}]+)\{\s*animation: pk-reply-arrival/.exec(sheet)![1]!.trim();
  await draw(FORM);
  const card = host.querySelector("[data-reveal]")!;
  expect(card.matches(arrives)).toBe(false);
  host.className = "pk-markdown";
  expect(card.matches(arrives)).toBe(true);
});
