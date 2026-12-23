/**
 * The thread the server compiles workbenches on (library/workbench/src/compile-worker.ts), as the
 * one self-contained file it is started from. A thread needs a real file and the server ships as a
 * bundle, so each form of it carries this file apart, where compiler-thread.ts looks for it: the
 * server package and the desktop app beside the bundle, a hot push in its assets. Without it the
 * server compiles on its main thread and answers nobody meanwhile.
 *
 * `.mjs`, because a push's assets lie under no package.json that says what `.js` is. The compiler
 * itself is not in it: the thread is told which one to load.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESM_CJS_BANNER } from "./esm-cjs-banner.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const WORKBENCH_COMPILE_WORKER = "workbench-compile-worker.mjs";

/** Builds it into `dir`. */
export async function buildWorkbenchCompiler(dir) {
  const esbuild = await import("esbuild");
  await esbuild.build({
    entryPoints: [path.join(ROOT, "library", "workbench", "src", "compile-worker.ts")],
    outfile: path.join(dir, WORKBENCH_COMPILE_WORKER),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    treeShaking: true,
    logLevel: "warning",
    banner: { js: ESM_CJS_BANNER },
  });
}
