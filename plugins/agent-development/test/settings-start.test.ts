/**
 * Given the settings start that Agents build from, with nothing saved yet,
 * when it is asked, then it answers with the defaults.
 * When a value is wrong, or the values don't fit together, then it says which and saves nothing.
 * When two windows each save what they changed, then both changes are kept.
 */
import { beforeEach, expect, it } from "vitest";
import start from "../skills/penguin-plugin/starts/settings/index.js";

let state: Record<string, unknown> | null;
let ask: (
  method: string,
  body?: unknown,
) => Promise<{ status?: number; body: { settings: Record<string, unknown>; errors?: string[] } }>;

beforeEach(() => {
  state = null;
  const host = {
    getState: () => state,
    setState: async (next: typeof state) => void (state = next),
  };
  const { main } = start.modules.Workbench.create({ use: { host } } as never).api;
  ask = (method, body) =>
    main.handle({ method, path: "/settings", body, query: {} } as never) as never;
});

it("has defaults while nothing is saved", async () => {
  const { body } = await ask("GET");
  expect(body.settings).toMatchObject({ start: "09:00", focus: 25, rounds: 8 });
  expect(state).toBeNull();
});

it("names every wrong value and saves none", async () => {
  const wrong = await ask("PUT", { goal: "Read", focus: 500, rounds: null });
  expect(wrong).toEqual({ status: 400, body: { errors: ["focus", "rounds"] } });
  expect(state).toBeNull();
});

it("refuses a day that would end after midnight", async () => {
  const late = await ask("PUT", { start: "23:00" });
  expect(late).toEqual({ status: 400, body: { errors: ["late"] } });
});

it("keeps the change of each window, and leaves out what is no setting", async () => {
  await Promise.all([ask("PUT", { focus: 50, other: 1 }), ask("PUT", { rounds: 4 })]);
  expect(state).toEqual({ focus: 50, rounds: 4 });
});

it("goes back to the defaults", async () => {
  await ask("PUT", { focus: 50 });
  expect((await ask("DELETE")).body.settings.focus).toBe(25);
});
