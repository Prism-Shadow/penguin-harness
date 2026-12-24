// @vitest-environment jsdom
/**
 * What finds a settings list with two kinds of icon (e2e/one-icon-kind.mjs).
 *
 * - Given line icons in grey tiles beside a coloured drawing, however the row draws it (a plugin's
 *   icon, a provider's logo, a theme's swatches, a picture with paint of its own), then the list is
 *   named with its rows.
 * - Given a list of one kind, then nothing is named: a status dot in a grey tile is a line icon's
 *   equal, a mask's white and black are no paint, and a person's picture, a checkbox and a row on
 *   its way are no icons.
 * - Given two lists of different kinds, or one inside the other, then each is judged by itself.
 */
import { afterEach, describe, expect, it } from "vitest";
import { mixedIconLists } from "../e2e/one-icon-kind.mjs";

const LINE = '<svg stroke="currentColor" fill="none"><path d="M0 0" /></svg>';
const row = (name: string, mark: string, attrs = "") =>
  `<div data-slot="item"><div data-slot="item-media" ${attrs}>${mark}</div>` +
  `<div data-slot="item-title">${name}</div></div>`;
const list = (...rows: string[]) => `<div data-slot="inset-group-content">${rows.join("")}</div>`;
const found = (html: string) => {
  document.body.innerHTML = html;
  return mixedIconLists();
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("a settings list", () => {
  for (const [what, mark, attrs] of [
    ["a plugin's icon", '<span class="pk-app-icon"><img src="x.svg" alt=""></span>'],
    ["a provider's logo", `<div data-slot="model-selector-logo">${LINE}</div>`],
    ["a picture with paint of its own", '<svg><path fill="#0EA5E9" d="M0 0" /></svg>'],
    ["a theme's swatches", "<span></span>", 'style="background-color: rgb(1, 2, 3)"'],
  ]) {
    it(`is named when it has ${what} beside a line icon`, () => {
      expect(found(list(row("Import", LINE), row("Acme", mark!, attrs)))).toEqual([
        "Import: line, Acme: drawing",
      ]);
    });
  }

  it("is not named when its rows are of one kind", () => {
    const app = '<span class="pk-app-icon"></span>';
    expect(found(list(row("A", LINE), row("B", LINE)))).toEqual([]);
    expect(found(list(row("A", app), row("B", app)))).toEqual([]);
    expect(found(list(row("A", LINE), row("In use", '<span class="size-2"></span>')))).toEqual([]);
  });

  it("has a line icon where a stroke is cut by a mask, whose white and black are no paint", () => {
    const cut =
      '<svg fill="none"><defs><mask id="m"><rect fill="#fff" /><path fill="#000" stroke="#000" />' +
      '</mask></defs><g mask="url(#m)"><path stroke="currentColor" /></g></svg>';
    expect(found(list(row("Currency", cut), row("Cost Center", LINE)))).toEqual([]);
  });

  it("may have a person's picture, checkboxes and rows on their way", () => {
    const marks = [
      '<span data-slot="avatar"><img src="me.png" alt=""></span>',
      '<span role="checkbox"></span>',
      '<div data-slot="skeleton"></div>',
    ];
    expect(found(list(row("A", LINE), ...marks.map((mark) => row("B", mark))))).toEqual([]);
  });

  it("is judged by its own rows", () => {
    const app = row("Acme", '<span class="pk-app-icon"></span>');
    expect(found(list(row("A", LINE)) + list(app))).toEqual([]);
    expect(found(list(row("A", LINE), `<div>${list(app)}</div>`))).toEqual([]);
  });
});
