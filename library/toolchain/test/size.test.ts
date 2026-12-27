import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { build } from "tsup";
import { expect, it } from "vitest";
import { runPenguinKit, type GenIfacesHost } from "../src/penguin-kit.js";

it("traces each output back to its own entry when built from a parent directory", async () => {
  mkdirSync("dist", { recursive: true });
  const dir = mkdtempSync("dist/pek-size-");
  try {
    mkdirSync(join(dir, "src/generated/src"), { recursive: true });
    writeFileSync(join(dir, "package.json"), '{"type":"module","sideEffects":false}');
    writeFileSync(join(dir, "a.ts"), 'export { value } from "./shared";');
    writeFileSync(join(dir, "b.ts"), 'import "./a"; export { value } from "./via";');
    writeFileSync(join(dir, "via.ts"), 'export { value } from "./src/generated/src/bridge";');
    writeFileSync(
      join(dir, "src/generated/src/bridge.ts"),
      'export { value } from "../../../shared";',
    );
    writeFileSync(join(dir, "shared.ts"), "export const value = 42;");
    await build({
      config: false,
      entry: [join(dir, "a.ts"), join(dir, "b.ts")],
      outDir: join(dir, "dist"),
      format: ["esm"],
      splitting: false,
      metafile: true,
      silent: true,
    });
    rmSync(join(dir, "shared.ts"));
    let output = "";
    const write = (s: string) => (output += s);
    const code = runPenguinKit(["size", dir, "-i", normalize(dir)], {} as GenIfacesHost, {
      stdout: write,
      stderr: write,
    });
    expect(code, output).toBe(0);
    expect(output).toContain(`${dir}/a.ts -> ${dir}/shared.ts`);
    expect(output).toContain(
      `${dir}/b.ts -> ${dir}/via.ts -> ${dir}/src/generated/src/bridge.ts -> ${dir}/shared.ts`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
