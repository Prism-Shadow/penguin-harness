import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { expect, it, onTestFinished, vi } from "vitest";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import {
  checkWorkbenchIfaces,
  createWorkbenchPlatformTable,
  installHarnessTypes,
  readHarnessTable,
} from "../src/harness-types.js";
import { HOST_IFACE, MAIN_IFACE, TABS_SLOT, WEB_IFACE } from "../src/service.js";

const roots = [HOST_IFACE, MAIN_IFACE];
const questions: IfaceQuestion[] = [
  { module: "Workbench", direction: "requires", alias: "host", key: HOST_IFACE },
  { module: "Workbench", direction: "provides", alias: "main", key: MAIN_IFACE },
];

function platform(): IfaceTable {
  return {
    ifaces: {
      [HOST_IFACE]: {
        name: "WorkbenchHost",
        methods: { log: { params: [{ data: "string" }], returns: { void: true } } },
        slots: {},
      },
      [MAIN_IFACE]: { name: "WorkbenchMain", methods: {}, slots: {} },
      [WEB_IFACE]: {
        name: "WebShell",
        methods: {},
        slots: { [TABS_SLOT]: { data: { renderer: { $ref: "penguin#Renderer" } } } },
      },
    },
    types: { "penguin#Renderer": { src: "string" } },
  };
}

function install(raw: IfaceTable) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-check-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const table = () =>
    createWorkbenchPlatformTable(raw, roots, { [WEB_IFACE]: [TABS_SLOT] }).table();
  installHarnessTypes(dir, table(), roots, new Date());
  const written = readHarnessTable(dir);
  if (typeof written === "string") throw new Error(written);
  const createProgram = vi.fn(ts.createProgram);
  const compiler = { ...ts, createProgram } as typeof ts;
  const check = (ask = questions) =>
    checkWorkbenchIfaces(compiler, dir, table(), written, written, roots, ask);
  return { check, createProgram };
}

it("reuses a successful check across unrelated platform changes", () => {
  const raw = platform();
  const { check, createProgram } = install(raw);
  expect(check()).toEqual({ problems: [], uncompared: [] });
  createProgram.mockClear();
  raw.ifaces["penguin#Extra"] = { name: "Extra", methods: {}, slots: {} };
  expect(check()).toEqual({ problems: [], uncompared: [] });
  expect(createProgram).not.toHaveBeenCalled();
});

it.each(["slot", "interface", "questions"])("rechecks changed %s", (change) => {
  const raw = platform();
  const { check, createProgram } = install(raw);
  expect(check().problems).toEqual([]);
  createProgram.mockClear();
  if (change === "slot") raw.types["penguin#Renderer"] = { src: "number" };
  if (change === "interface") delete raw.ifaces[HOST_IFACE]!.methods.log;
  const result = check(change === "questions" ? [...questions].reverse() : questions);
  if (change === "interface") expect(result.problems.length).toBeGreaterThan(0);
  expect(createProgram).toHaveBeenCalledTimes(1);
});

it("does not cache failed TypeScript checks", () => {
  const raw = platform();
  raw.ifaces[HOST_IFACE]!.methods.bad = {
    params: [{ data: { $ref: "penguin#_string_" } }],
    returns: { void: true },
  };
  raw.types["penguin#_string_"] = { v: "string" };
  const { check, createProgram } = install(raw);
  expect(check().problems.join("\n")).toContain("TS2457");
  expect(check().problems.join("\n")).toContain("TS2457");
  expect(createProgram).toHaveBeenCalledTimes(2);
});
