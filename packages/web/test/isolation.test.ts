/**
 * Guards the precondition `packages/web/vitest.config.ts`'s `isolate: false` rests on:
 * no test file included by this suite may call `vi.mock(...)` or `vi.doMock(...)`, because a
 * mocked module would leak into every later file executed by the same worker.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "../..");

function collectTestFiles(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTestFiles(full, out);
    else if (entry.name.endsWith(".test.ts")) out.push(full);
  }
}

function includedWebTests(): string[] {
  const files: string[] = [];
  collectTestFiles(path.join(WEB_ROOT, "test"), files);
  const featuresDir = path.join(WEB_ROOT, "src", "features");
  if (fs.existsSync(featuresDir)) {
    for (const feat of fs.readdirSync(featuresDir, { withFileTypes: true })) {
      if (feat.isDirectory()) collectTestFiles(path.join(featuresDir, feat.name, "test"), files);
    }
  }
  const libDir = path.join(REPO_ROOT, "library");
  if (fs.existsSync(libDir)) {
    for (const lib of fs.readdirSync(libDir, { withFileTypes: true })) {
      if (lib.isDirectory())
        collectTestFiles(path.join(libDir, lib.name, "src", "web", "test"), files);
    }
  }
  const pluginsDir = path.join(REPO_ROOT, "plugins");
  if (fs.existsSync(pluginsDir)) {
    for (const plugin of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (plugin.isDirectory())
        collectTestFiles(path.join(pluginsDir, plugin.name, "test", "web"), files);
    }
  }
  return files.sort();
}

function stripComments(source: string): string {
  // Strip line and block comments so documentation mentions (e.g. web-modules.test.ts) pass.
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/(?:\\.|[^/\\\n])+\/[gimsuy]*/g, "");
}

function hasModuleMockCall(source: string): boolean {
  return /\bvi\.(?:mock|doMock)\s*\(/.test(stripComments(source));
}

function hasResetModulesCall(source: string): boolean {
  return /\bvi\.resetModules\s*\(/.test(stripComments(source));
}

describe("web suite isolation precondition", () => {
  it("has zero vi.mock / vi.doMock calls across all included web test files", () => {
    const offenders = includedWebTests()
      .filter((file) => hasModuleMockCall(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(REPO_ROOT, file));
    expect(offenders).toEqual([]);
  });

  it("has zero vi.resetModules calls across all included web test files", () => {
    const offenders = includedWebTests()
      .filter((file) => hasResetModulesCall(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(REPO_ROOT, file));
    expect(offenders).toEqual([]);
  });
});
