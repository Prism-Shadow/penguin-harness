/** The question in which folder each request belongs, read back by the language it is written in. */
import { describe, expect, it } from "vitest";
import { checkFloe, createScope, formText, missingAnswers, parseFloe } from "@prismshadow/floe";
import type { FloeElement, FloeValue } from "@prismshadow/floe";
import { folderQuestion } from "../src/server/question.js";

const FOLDERS = ["~/work/shop", '~/work/it\'s "odd"'];

/** What the reader still has to fill in, and the message the form writes, with these answers. */
function filled(text: string, answers: Record<string, FloeValue> = {}) {
  expect(checkFloe(text).issues).toEqual([]);
  const doc = parseFloe(text);
  const form = doc.nodes[0] as FloeElement;
  const scope = createScope(doc, answers);
  return { missing: missingAnswers(form, scope).length, message: formText(form, scope, "en") };
}

describe("the question", () => {
  it("asks for every request at once, and each answer names its request and folder", () => {
    const text = folderQuestion(["Fix: the cart", "Write the notes"], FOLDERS);
    expect(filled(text).missing).toBe(2);
    const { missing, message } = filled(text, { folder1: FOLDERS[0]!, folder2: FOLDERS[1]! });
    expect(missing).toBe(0);
    const [first, second] = message.split("\n");
    expect(first).toContain("the cart");
    expect(first).toContain(FOLDERS[0]);
    expect(second).toContain("Write the notes");
    expect(second).toContain(FOLDERS[1]);
  });

  it("leaves a time in a request as it was written", () => {
    const text = folderQuestion(["Hours: 9:00–18:00"], FOLDERS);
    expect(filled(text, { folder1: FOLDERS[0]! }).message).toContain("9:00–18:00");
  });

  it("asks for the path once another folder is picked", () => {
    const text = folderQuestion(["Fix the cart"], FOLDERS);
    expect(filled(text, { folder1: "Another folder" }).missing).toBe(1);
    expect(filled(text, { folder1: "Another folder", path1: "~/new" })).toMatchObject({
      missing: 0,
      message: expect.stringContaining("~/new") as string,
    });
  });

  it("asks for the path straight away where no folder is known", () => {
    expect(filled(folderQuestion(["修购物车"], [])).missing).toBe(1);
    expect(filled(folderQuestion(["修购物车"], []), { folder1: "~/shop" }).missing).toBe(0);
  });
});
