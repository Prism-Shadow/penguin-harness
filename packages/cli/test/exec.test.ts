/**
 * `penguin exec`'s name resolution and its copyable lines — the pure halves, driven with a
 * synthetic discovery so no I/O is involved:
 *
 *   - an exact npm name always resolves;
 *   - a short name (`packageShortName`) resolves while exactly one contributing package
 *     carries it;
 *   - a short name two packages share is refused with BOTH full names — only the full
 *     name is unambiguous, so it is the one the error asks for;
 *   - a name no contributing package carries is refused with the candidate list;
 *   - `shellQuote` leaves a shell-safe word alone and single-quotes everything else the
 *     POSIX way, an embedded quote included — the ambiguity report's exec lines and any
 *     re-typed invocation both paste into a shell as one command.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { MockInstance } from "vitest";
import { Command } from "commander";
import os from "node:os";
import path from "node:path";
import type {
  PluginCliCommandInfo,
  PluginCliCommandRunRequest,
} from "@prismshadow/penguin-library-plugin/types";
import { registerExecCommand, resolveExecTarget } from "../src/commands/exec.js";
import { getMessages, type Messages } from "@prismshadow/penguin-server/cli";
import { shellQuote } from "../src/plugin-cli-commands.js";

const cmd = (pkg: string, key: string): PluginCliCommandInfo => ({
  package: pkg,
  key,
  summary: { en: "", zh: "" },
});
const commands = [
  cmd("@acme/one", "one.deploy"),
  cmd("@acme/two", "two.up"),
  cmd("solo", "run.now"),
];

describe("resolveExecTarget (exact dotted id, prefix only on collision)", () => {
  it("a dotted id resolves while exactly one plugin contributes it", () => {
    expect(resolveExecTarget(commands, "one.deploy")).toEqual({
      target: { pkg: "@acme/one", key: "one.deploy" },
    });
    expect(resolveExecTarget(commands, "run.now")).toEqual({
      target: { pkg: "solo", key: "run.now" },
    });
  });

  it("the prefixed form resolves too, and names the same target", () => {
    expect(resolveExecTarget(commands, "@acme/one:one.deploy")).toEqual({
      target: { pkg: "@acme/one", key: "one.deploy" },
    });
  });

describe("resolveExecPackage (exact name > unique short name > refuse with candidates)", () => {
  const discovery = discoveryOf(["@prismshadow/penguin-cli", "@acme/one", "@acme/two", "solo"]);

  it("an exact npm name resolves, scoped or bare", () => {
    expect(resolveExecPackage(discovery, "@acme/one")).toEqual({ pkg: "@acme/one" });
    expect(resolveExecPackage(discovery, "solo")).toEqual({ pkg: "solo" });
  });

  it("a short name resolves while exactly one contributing package carries it", () => {
    expect(resolveExecPackage(discovery, "one")).toEqual({ pkg: "@acme/one" });
    expect(resolveExecPackage(discovery, "solo")).toEqual({ pkg: "solo" });
  });

  it("a short name two packages share is refused with both full names", () => {
    const both = discoveryOf(["@acme/two", "@other/two"]);
    expect(resolveExecPackage(both, "two")).toEqual({
      collision: { short: "two", fulls: ["@acme/two", "@other/two"] },
    });
  });

  it("a name nothing contributes is refused, and the caller lists the candidates", () => {
    expect(resolveExecPackage(discovery, "@acme/nope")).toEqual({ unknown: "@acme/nope" });
    expect(resolveExecPackage(discoveryOf([]), "anything")).toEqual({ unknown: "anything" });
  });

  it("the CLI's own package resolves by name too — exec is for every contributor", () => {
    expect(resolveExecPackage(discovery, "penguin-cli")).toEqual({
      pkg: "@prismshadow/penguin-cli",
    });
  });
});

describe("shellQuote (one word of a copyable command line, POSIX)", () => {
  it("leaves a word the shell reads back unchanged alone", () => {
    expect(shellQuote("deploy")).toBe("deploy");
    expect(shellQuote("@acme/one")).toBe("@acme/one");
    expect(shellQuote("--flag=value")).toBe("--flag=value");
    expect(shellQuote("a.b.c")).toBe("a.b.c");
  });
  it("single-quotes everything else, an embedded quote included", () => {
    expect(shellQuote("hello world")).toBe("'hello world'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(shellQuote("$(rm -rf /)")).toBe("'$(rm -rf /)'");
    expect(shellQuote("")).toBe("''");
  });
});
