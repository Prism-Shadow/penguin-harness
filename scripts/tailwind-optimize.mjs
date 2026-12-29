/**
 * Tailwind's `optimize()` until two results are equal. It minifies with lightningcss, which drops
 * one whole rule in about 7 of 1,000 builds of the kit's sheet and says nothing
 * (https://github.com/parcel-bundler/lightningcss/issues/1235). A hash seed decides, drawn once per
 * process, so each pass is a process of its own.
 */
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const PASS = fileURLToPath(new URL("./tailwind-optimize-pass.mjs", import.meta.url));

/** The first answer that `pass` gave twice; two are asked at once. */
export async function untilTwoAgree(pass) {
  const seen = await Promise.all([pass(), pass()]);
  for (;;) {
    const twice = seen.find((one, i) => seen.indexOf(one) < i);
    if (twice !== undefined) return twice;
    if (seen.length === 8) throw new Error("No two of 8 passes wrote the same stylesheet.");
    seen.push(await pass());
  }
}

/** `optimize(css, options)` of the Tailwind that `from` (a file or its URL) depends on. */
export async function optimizeSurely(css, options, from) {
  const tailwind = createRequire(from).resolve("@tailwindcss/node");
  const answer = await untilTwoAgree(async () => {
    const pass = promisify(execFile)(process.execPath, [PASS, tailwind], { maxBuffer: 2 ** 28 });
    pass.child.stdin.end(JSON.stringify({ css, options }));
    const { stdout, stderr } = await pass;
    process.stderr.write(stderr);
    return stdout;
  });
  return JSON.parse(answer);
}

/** For the sheets a build has Tailwind write, behind `tailwindcss({ optimize: false })`. */
export const minifySurely = (from, sheets = /\/src\/styles\.css$/) => ({
  name: "penguin:minify-surely",
  apply: "build",
  enforce: "pre",
  transform: {
    filter: { id: sheets },
    handler: (css) =>
      optimizeSurely(css, { minify: true }, createRequire(from).resolve("@tailwindcss/vite")),
  },
});
