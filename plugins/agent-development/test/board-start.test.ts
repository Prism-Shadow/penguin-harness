/**
 * Given the board start that Agents build from, and a card that two windows have open,
 * when one moves it and the other renames it, then both changes are in the card.
 * When a card has no title or an unknown column, then it is refused with a code.
 * When a label is no longer used, then the others keep their places, and so their colors.
 */
import { beforeEach, expect, it } from "vitest";
import start from "../skills/penguin-plugin/starts/board/index.js";

const card = { id: "a", title: "Draw the map", due: "", labels: ["Text"], stage: "todo", since: 1 };
let state: { cards: (typeof card)[]; labels: string[] } | null;
let ask: (method: string, path: string, body?: unknown) => Promise<unknown>;

beforeEach(() => {
  state = { cards: [card], labels: ["Text"] };
  const host = {
    getState: () => state,
    setState: async (next: typeof state) => void (state = next),
  };
  const { main } = start.modules.Workbench.create({ use: { host } } as never).api;
  ask = (method, path, body) => main.handle({ method, path, body, query: {} } as never);
});

it("is empty while nothing is saved", async () => {
  state = null;
  expect(await ask("GET", "/cards")).toEqual({ body: { cards: [], labels: [] } });
});

it("keeps the change of each window", async () => {
  await Promise.all([
    ask("PUT", "/cards/a", { ...card, stage: "done", since: 2, was: card }),
    ask("PUT", "/cards/a", { ...card, title: "Draw both maps", was: card }),
  ]);
  expect(state?.cards).toEqual([{ ...card, title: "Draw both maps", stage: "done", since: 2 }]);
});

it("brings a deleted card back as it was", async () => {
  await ask("DELETE", "/cards/a");
  expect(state?.cards).toEqual([]);
  await ask("PUT", "/cards/a", card);
  expect(state?.cards).toEqual([card]);
});

it("refuses a card without a title and one in an unknown column", async () => {
  const refused = (error: string) => ({ status: 400, body: { error } });
  expect(await ask("POST", "/cards", { ...card, title: " " })).toEqual(refused("title"));
  expect(await ask("POST", "/cards", { ...card, stage: "later" })).toEqual(refused("stage"));
  expect(await ask("POST", "/cards", null)).toEqual(refused("title"));
  expect(state?.cards).toEqual([card]);
});

it("keeps every label at its place", async () => {
  await ask("POST", "/cards", { title: "Buy ink", stage: "todo", labels: ["Money", " Text ", ""] });
  await ask("DELETE", "/cards/a");
  expect(state?.cards[0]?.labels).toEqual(["Money", "Text"]);
  expect(state?.labels).toEqual(["Text", "Money"]);
});
