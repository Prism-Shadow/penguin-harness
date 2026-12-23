/**
 * The edit menu an app window opens on right-click (the guests' menu carries the same group and
 * is covered with the browser's rules).
 *
 * - Given a click on neither a field nor a selection, or on a selection of whitespace only, then
 *   nothing is offered, so the window opens no menu.
 * - Given a field that allows every edit command, when each entry is clicked, then it runs its
 *   own command, and only that one, on the contents the menu opened over.
 * - Given a word the spell checker underlined, its corrections come first, each putting itself in
 *   the word's place, then an entry that learns the word; given a word it did not, none of it.
 */
import { describe, expect, it } from "vitest";
import {
  editMenuItems,
  runEditAction,
  runSpellingAction,
  spellingItems,
} from "../src/edit-menu.js";
import type { EditMenuInput, EditTarget } from "../src/edit-menu.js";

const allowAll = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true };

describe("the app windows' edit menu", () => {
  it("offers nothing off a field and off a selection", () => {
    const plain: EditMenuInput = {
      locale: "en",
      isEditable: false,
      selectionText: "",
      editFlags: allowAll,
    };
    expect(editMenuItems(plain)).toEqual([]);
    expect(editMenuItems({ ...plain, selectionText: " \n\t" })).toEqual([]);
  });

  it("runs each entry's own command on the contents it opened over", () => {
    const ran: string[] = [];
    const contents: EditTarget = {
      cut: () => ran.push("cut"),
      copy: () => ran.push("copy"),
      paste: () => ran.push("paste"),
      selectAll: () => ran.push("selectAll"),
    };
    const items = editMenuItems({
      locale: "en",
      isEditable: true,
      selectionText: "",
      editFlags: allowAll,
    });
    for (const item of items) runEditAction(contents, item.action);
    expect(ran).toEqual(["cut", "copy", "paste", "selectAll"]);
  });

  it("offers the corrections of an underlined word, and to learn it", () => {
    const ran: string[] = [];
    const contents = {
      replaceMisspelling: (word: string) => ran.push(`replace with ${word}`),
      session: { addWordToSpellCheckerDictionary: (word: string) => ran.push(`learn ${word}`) },
    };
    const items = spellingItems({
      locale: "en",
      misspelledWord: "pengiun",
      dictionarySuggestions: ["penguin", "penguins"],
    });
    expect(items.map((item) => item.label).slice(0, 2)).toEqual(["penguin", "penguins"]);
    for (const item of items) runSpellingAction(contents, item);
    expect(ran).toEqual(["replace with penguin", "replace with penguins", "learn pengiun"]);
    // No guess: the word can still be learned.
    const unknown = { locale: "en" as const, misspelledWord: "qwrt", dictionarySuggestions: [] };
    expect(spellingItems(unknown)).toHaveLength(1);
    expect(spellingItems({ ...unknown, misspelledWord: "" })).toEqual([]);
  });
});
