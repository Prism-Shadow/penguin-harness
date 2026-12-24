/**
 * The part of a long explanation that stays on a settings row (plugin-config-field.tsx).
 *
 * - Given two sentences, English or Chinese, the first stays and the rest goes behind the "?"; a
 *   file name's dot ends no sentence.
 * - Given one sentence, nothing is left over.
 */
import { describe, expect, it } from "vitest";
import { firstSentence } from "../plugin-config-field";

describe("an explanation's first sentence", () => {
  it.each([
    ["en", "One index.json document per address. Empty the list (no request)."],
    ["zh", "每个地址一份 index.json，按顺序尝试。清空列表后不发出请求。"],
  ] as const)("is cut off at its end in %s", (locale, text) => {
    const [first, rest] = firstSentence(text, locale);
    expect(first.endsWith(locale === "en" ? "address." : "尝试。")).toBe(true);
    expect(`${first}${locale === "en" ? " " : ""}${rest}`).toBe(text);
  });

  it("is all of a text that has one", () => {
    expect(firstSentence("Plugin catalogues", "en")).toEqual(["Plugin catalogues", undefined]);
  });
});
