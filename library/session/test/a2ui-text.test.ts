/**
 * Older replies that carry ```a2ui blocks: every kind reads as text, one that cannot be
 * read stays, and a reply that is still arriving shows no half of one.
 */
import { expect, it } from "vitest";
import { a2uiAsText } from "../src/a2ui-text.js";
import { ReplyTextService } from "../src/reply-text.js";

const block = (spec: object) => `\`\`\`a2ui\n${JSON.stringify(spec, null, 2)}\n\`\`\``;

const CHOICE = {
  type: "choice",
  question: "Which day?",
  options: [{ label: "Friday", description: "dry" }, { label: "Sunday" }],
};

it.each([
  [CHOICE, "**Which day?**\n\n- Friday: dry\n- Sunday"],
  [
    {
      type: "form",
      title: "Trip",
      fields: [
        { id: "a", label: "City", kind: "text", placeholder: "Kyoto" },
        { id: "d", label: "Nights", kind: "number", default: 3 },
        { id: "b", label: "Class", kind: "single", options: [{ label: "1st" }, { label: "2nd" }] },
        { id: "c", label: "Notes", kind: "textarea" },
      ],
    },
    "**Trip**\n\n- City\n- Nights: 3\n- Class: 1st / 2nd\n- Notes",
  ],
  [
    {
      type: "steps",
      steps: [{ text: "Stop it.", warning: "Save first.", code: "stop\nnow", lang: "sh" }],
    },
    "1. Save first.\n\n   Stop it.\n\n   ```sh\n   stop\n   now\n   ```",
  ],
  [{ type: "callout", tone: "tip", title: "Soon", text: "a\nb" }, "> **Soon**\n> \n> a\n> b"],
  [
    { type: "metrics", items: [{ label: "Disk", value: 320, max: 512, unit: "GB" }] },
    "- Disk: 320 / 512 GB",
  ],
  [
    {
      type: "chart",
      kind: "bar",
      title: "Build",
      categories: ["Mon", "a|b"],
      series: [
        { label: "main", values: [120, null] },
        { label: "dev", values: [130, 110] },
      ],
      yUnit: "s",
    },
    "**Build**\n\n|  | main (s) | dev (s) |\n| --- | ---: | ---: |\n| Mon | 120 | 130 |\n| a\\|b |  | 110 |",
  ],
  [
    {
      type: "chart",
      kind: "histogram",
      edges: [0, 10, 20],
      series: [{ label: "n", values: [3, 4] }],
    },
    "|  | n |\n| --- | ---: |\n| 0–10 | 3 |\n| 10–20 | 4 |",
  ],
  [
    { type: "chart", kind: "scatter", series: [{ label: "ms", points: [[1, 120]] }], xLabel: "KB" },
    "| KB | ms |\n| --- | ---: |\n| 1 | 120 |",
  ],
  [{ type: "chart", kind: "gauge", item: { label: "Quota", value: 3, max: 5 } }, "- Quota: 3 / 5"],
  [
    {
      type: "weather",
      place: "Oslo",
      condition: "rain",
      temp: 4,
      feelsLike: 1,
      daily: [{ date: "2026-10-01", high: 6, low: 2, condition: "snow" }],
    },
    "**Oslo**\n\n- condition: rain\n- temp: 4\n- feels like: 1\n- daily:\n  - 2026-10-01, high 6, low 2, snow",
  ],
  [
    { type: "countdown", label: "Launch", to: "2027-01-01T00:00:00Z" },
    "**Launch**\n\n- to: 2027-01-01T00:00:00Z",
  ],
])("reads %j", (spec, text) => {
  expect(a2uiAsText(`Hi.\n${block(spec)}\nBye.`)).toBe(`Hi.\n\n${text}\n\nBye.`);
});

it("leaves what is no block, or no readable one, as it stands", () => {
  for (const source of [
    '```a2ui\n{"type":"choice"\n```',
    '```a2ui\n["choice"]\n```',
    '```json\n{"type":"choice"}\n```',
    "````md\n" + block(CHOICE) + "\n````",
    "I used `a2ui` before.",
  ]) {
    expect(a2uiAsText(source)).toBe(source);
  }
});

it("shows no half of a block while the reply arrives, and loses nothing", () => {
  const source = `Hi.\n${block(CHOICE)}\n\n\`code\` and\n\`\`\`js\nx\n\`\`\`\nBye.`;
  for (const size of [1, 3, 7]) {
    const stream = new ReplyTextService(undefined).stream();
    const pieces: string[] = [];
    for (let at = 0; at < source.length; at += size) {
      pieces.push(stream.push(source.slice(at, at + size)));
    }
    expect(pieces.join("") + stream.end()).toBe(a2uiAsText(source));
    expect(pieces.join("")).not.toContain("a2ui");
  }
});
