import { afterEach, beforeEach, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.js";

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(() => t.cleanup());

it("keeps reassembly off the tree and the real plugin service", () => {
  expect(t.boot.tree.api("RuntimeModule", "Reassembly")).toBeUndefined();
  expect(t.boot.tree.api("PluginModulesService", "pluginModules")).not.toHaveProperty("apply");
  expect(t.boot.instance.api).not.toHaveProperty("reassemble");
});

it("follows two successive live generations", async () => {
  const generations = new Set([t.boot.tree]);
  for (let i = 0; i < 2; i++) {
    expect(await t.reload()).toBe(true);
    expect(t.boot.tree).toBe(t.boot.instance.api.business());
    generations.add(t.boot.tree);
  }
  expect(generations.size).toBe(3);
  expect(t.boot.tree.api("PluginModulesService", "pluginModules")).not.toHaveProperty("apply");
});

it("recovers an inner dispose but never writes after host disposal", async () => {
  const previous = t.boot.tree;
  previous.dispose();
  expect(() => previous.api("HttpModule", "http")).toThrow();
  expect(await t.reload()).toBe(true);
  expect(t.boot.tree).not.toBe(previous);
  expect(t.boot.tree.api("HttpModule", "http")).toBeDefined();
  const host = t.boot.instance;
  host.dispose();
  const write = async () => {
    throw new Error("write after dispose");
  };
  expect(await t.reload({ write, undo: async () => {} })).toBe(false);
});
