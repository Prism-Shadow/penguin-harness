import { describe, expect, it } from "vitest";
import { plainTextStream, withoutUndrawnTags } from "../src/plain-reply.js";

const REPLY = [
  "Three nights fit.",
  '<Card title="Hotel > Kyoto" note={a > 1 ? "x" : "y"}>',
  "  Close to the **river**.",
  "  - one",
  "    - two",
  "  <Row>",
  '    <Stat label="Per night" value={180} /><Stat label="Total" value={540} />',
  "  </Row>",
  '  <Step title="Book">Call them.</Step>',
  "  <Step>Pay.</Step>",
  "  ```tsx",
  "  <Card>",
  "  ```",
  "</Card>",
  "Good night.",
].join("\n");

const READ = [
  "Three nights fit.",
  "",
  "Close to the **river**.",
  "- one",
  "  - two",
  "",
  "Call them.",
  "",
  "Pay.",
  "```tsx",
  "<Card>",
  "```",
  "",
  "Good night.",
].join("\n");

describe("a reply whose tags nobody draws", () => {
  it("keeps the text of its blocks and leaves the tags out, but not in code", () => {
    expect(withoutUndrawnTags(REPLY)).toEqual({ text: READ, incomplete: true });
  });

  it("is complete when no tag carried anything of its own", () => {
    expect(withoutUndrawnTags("<Card>\nRain.\n</Card>")).toEqual({
      text: "Rain.\n\n",
      incomplete: false,
    });
  });

  it.each([
    "Use `<Card>` and a < b, x <Foo> y.",
    "<div>html</div>",
    "```\n<Card>\n```",
    "    indented code\n\n1. a\n   - b\n",
    "<Unfinished and then prose\n\nthat goes on.",
  ])("is untouched when it only looks like one: %j", (text) => {
    expect(withoutUndrawnTags(text)).toEqual({ text, incomplete: false });
  });

  it("reads the same however it is cut while it arrives, and never shows a tag", () => {
    for (const size of [1, 2, 3, 7, 20]) {
      const stream = plainTextStream((text, done) => withoutUndrawnTags(text, done).text);
      const parts: string[] = [];
      for (let i = 0; i < REPLY.length; i += size)
        parts.push(stream.push(REPLY.slice(i, i + size)));
      parts.push(stream.end());
      expect(parts.join("")).toBe(READ);
    }
  });

  it("passes prose on at once", () => {
    const stream = plainTextStream((text, done) => withoutUndrawnTags(text, done).text);
    expect(stream.push("Good mor")).toBe("Good mor");
    expect(stream.push("ning, a <")).toBe("ning, a <");
  });
});
