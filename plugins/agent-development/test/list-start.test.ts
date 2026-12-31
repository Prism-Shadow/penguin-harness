/**
 * Given the list start that Agents build from, and an order that two windows have open,
 * when each window saves its own change, then both changes are in the order.
 * When an order has no name, no amount or a kind that doesn't exist, then it is refused with a code.
 * When one window has deleted the order, then what the other one saves is kept as an order.
 */
import { beforeEach, expect, it } from "vitest";
import start from "../skills/penguin-plugin/starts/list/index.js";

const order = { id: "a", name: "Ada", kind: "sale", amount: 5, due: "", note: "", done: false };
let state: { orders: (typeof order)[] };
let ask: (method: string, path: string, body?: unknown) => Promise<unknown>;

beforeEach(() => {
  state = { orders: [order] };
  const host = {
    getState: () => state,
    setState: async (next: typeof state) => void (state = next),
  };
  const { main } = start.modules.Workbench.create({ use: { host } } as never).api;
  ask = (method, path, body) => main.handle({ method, path, body, query: {} } as never);
});

it("keeps the change of each window", async () => {
  await ask("PUT", "/orders/a", { ...order, note: "By courier", was: order });
  await ask("PUT", "/orders/a", { ...order, amount: 7, was: order });
  expect(state.orders).toEqual([{ ...order, note: "By courier", amount: 7 }]);
});

it("keeps what was written into an order that another window deleted", async () => {
  await ask("DELETE", "/orders/a");
  await ask("PUT", "/orders/a", { ...order, note: "By courier", was: order });
  expect(state.orders).toEqual([{ ...order, note: "By courier" }]);
});

it("takes a whole order from a caller that doesn't say what it was", async () => {
  await ask("PUT", "/orders/a", { ...order, name: "Grace", note: "Fragile" });
  expect(state.orders).toEqual([{ ...order, name: "Grace", note: "Fragile" }]);
});

it("refuses an order without a name and one of an unknown kind or amount", async () => {
  const refused = (error: string) => ({ status: 400, body: { error } });
  expect(await ask("POST", "/orders", { ...order, name: " " })).toEqual(refused("name"));
  expect(await ask("POST", "/orders", { ...order, kind: "gift" })).toEqual(refused("kind"));
  expect(await ask("POST", "/orders", { ...order, amount: null })).toEqual(refused("amount"));
  expect(state.orders).toEqual([order]);
});
