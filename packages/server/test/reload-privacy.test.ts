import { afterEach, beforeEach, expect, it } from "vitest";
import ifaceTable from "../src/ifaces.json" with { type: "json" };
import { createTestApp, type TestApp } from "./helpers.js";

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(() => t.cleanup());

it("keeps reassembly private off the tree, metadata, and plugin service", () => {
  expect(t.boot.tree.api("RuntimeModule", "Reassembly")).toBeUndefined();
  expect(() => t.boot.tree.api("AppReassembly", "reassembly")).toThrow(/no api/);
  expect(t.boot.tree.api("PluginModulesService", "pluginModules")).not.toHaveProperty("apply");
  expect(t.boot.instance.api).not.toHaveProperty("reassemble");
  expect(ifaceTable.ifaces).not.toHaveProperty("@prismshadow/penguin-server#Reassembly");
  expect(ifaceTable.ifaces).not.toHaveProperty(
    "@prismshadow/penguin-library-http#PluginReassembly",
  );
  expect(ifaceTable.ifaces).not.toHaveProperty(
    "@prismshadow/penguin-library-plugin#PluginReassembly",
  );
  expect(ifaceTable.modules).not.toHaveProperty("AppReassembly");
});

it("follows live generations, recovers an inner dispose, and stops writing after host disposal", async () => {
  const first = t.boot.tree;
  expect(await t.reload()).toBe(true);
  const second = t.boot.tree;
  expect(second).not.toBe(first);
  expect(second).toBe(t.boot.instance.api.business());
  expect(second.api("PluginModulesService", "pluginModules")).not.toHaveProperty("apply");

  second.dispose();
  expect(() => second.api("HttpModule", "http")).toThrow();
  expect(await t.reload()).toBe(true);
  expect(t.boot.tree).not.toBe(second);
  expect(t.boot.tree.api("HttpModule", "http")).toBeDefined();

  t.boot.instance.dispose();
  expect(
    await t.reload({
      write: async () => {
        throw new Error("write after dispose");
      },
      undo: async () => {},
    }),
  ).toBe(false);
});
