/**
 * - Given a question on the home page, in either language, its answer leads to a page the docs have.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

const CONTENT = fileURLToPath(new URL("../../docs/content/", import.meta.url));

describe("the questions of the home page", () => {
  it.each([
    ["zh", zh],
    ["en", en],
  ])("lead to pages of the docs (%s)", (lang, strings) => {
    const missing = strings.faq.items
      .map(({ page }) => `${page.path.replace(/\/$/, "")}.${lang}.md`)
      .filter((file) => !existsSync(CONTENT + file));
    expect(missing).toEqual([]);
  });
});
