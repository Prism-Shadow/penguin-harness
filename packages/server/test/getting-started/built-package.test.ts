/**
 * The built getting-started package against this server: the check every server module passes
 * before it is loaded. A module that fails it is skipped with a log line, and the guide with it.
 *
 * - Given the package as its build leaves it, every interface it asks for fits the server's.
 */
import { expect, it } from "vitest";
import ts from "typescript";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { checkIfaces, ifaceQuestions } from "@prismshadow/penguin-library-plugin/iface-check";
import platformTable from "../../src/ifaces.json" with { type: "json" };
import { gettingStartedPlugin } from "./plugin.js";

it("asks this server only for interfaces it has", () => {
  for (const { modules, ifaces } of gettingStartedPlugin().entries().values()) {
    const questions = ifaceQuestions(modules.map((module) => module.manifest));
    expect(questions.length).toBeGreaterThan(0);
    const platform = platformTable as unknown as IfaceTable;
    expect(checkIfaces(ts, platform, ifaces!, questions)).toEqual({ problems: [], uncompared: [] });
  }
});
