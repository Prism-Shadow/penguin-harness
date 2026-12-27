import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { build } from "tsup";
import { expect, it } from "vitest";
import { runPenguinKit, type GenIfacesHost } from "../src/penguin-kit.js";

it("compares nested outputs using the build cwd even after sibling sources are removed", async () => {
  mkdirSync("dist", { recursive: true });
  const root = mkdtempSync("dist/pek-size-");
  try {
    const dir = join(root, "p");
    const nested = basename(root) + "/p/dist/a";
    const dep = join(root, "q");
    mkdirSync(dir, { recursive: true });
    mkdirSync(dep);
    writeFileSync(join(dep, "package.json"), '{"type":"module"}');
    writeFileSync(join(dep, "shared.ts"), "export const value = 42;");
    writeFileSync(join(root, "a.ts"), 'export { value } from "./q/shared";');
    writeFileSync(join(root, "b.ts"), 'export { value } from "./via";');
    writeFileSync(join(root, "via.ts"), 'export { value } from "./q/shared";');
    await build({
      config: false,
      entry: { a: join(root, "a.ts"), [nested]: join(root, "b.ts") },
      outDir: join(dir, "dist"),
      format: ["esm"],
      splitting: false,
      metafile: true,
      silent: true,
    });
    rmSync(join(dep, "shared.ts"));
    let output = "";
    const write = (s: string) => (output += s);
    const args = ["size", dir, "--build-root", ".", "-i", dep];
    const code = runPenguinKit(args, {} as GenIfacesHost, { stdout: write, stderr: write });
    expect(code, output).toBe(0);
    expect(output).toContain(" | 2 | " + join(dep, "shared.ts"));
    expect(output).toContain(root + "/via.ts");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
