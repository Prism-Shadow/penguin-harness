/**
 * Tailwind's `optimize()`, sure to keep every rule.
 *
 * It minifies with lightningcss, which drops one whole rule in about 7 of 1,000 builds of our
 * sheets and says nothing (https://github.com/parcel-bundler/lightningcss/issues/1235): its search
 * for duplicates can take a rule for its own. A hash seed decides, and it is drawn once per
 * process, so passes in one process always agree. Hence two fresh processes: a sheet counts once
 * two of them wrote it. When they differ, the build names what was lost and runs more.
 *
 * Vite 7 minifies the finished sheet once more, with esbuild, which this fault does not touch;
 * Vite 8 does that with lightningcss by default, so there `build.cssMinify` must be "esbuild".
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const PASS = fileURLToPath(new URL("./tailwind-optimize-pass.mjs", import.meta.url));
const MOST_PASSES = 8;

/** The part of the longer sheet that the shorter one lacks, from the start of its rule. */
export function missingPart(a, b) {
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  let same = 0;
  while (same < short.length && long[same] === short[same]) same++;
  let tail = 0;
  while (tail < short.length - same && long.at(-1 - tail) === short.at(-1 - tail)) tail++;
  // The rule after a lost one often begins with the same letters: go back to where a rule starts.
  const start = Math.max(long.lastIndexOf("}", same - 1), long.lastIndexOf("{", same - 1)) + 1;
  return long.slice(start, start + long.length - same - tail);
}

/** Runs `pass` until two results are equal, two at once first; throws when none are. */
export async function untilTwoAgree(pass, { equal = Object.is, onDifference = () => {} } = {}) {
  const seen = await Promise.all([pass(), pass()]);
  for (;;) {
    const agreed = seen.find((one, i) => seen.some((other, k) => k > i && equal(one, other)));
    if (agreed !== undefined) return agreed;
    onDifference(seen.at(-2), seen.at(-1));
    if (seen.length >= MOST_PASSES) throw new Error(`No two of ${seen.length} passes agree.`);
    seen.push(await pass());
  }
}

/** One `optimize()` in a process of its own. */
function pass(module, css, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [PASS, module], { stdio: ["pipe", "pipe", "pipe"] });
    const out = [];
    const notes = [];
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => notes.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      const said = Buffer.concat(notes).toString();
      if (code !== 0) reject(new Error(`Minifying the stylesheet failed (${code}).\n${said}`));
      else resolve({ ...JSON.parse(Buffer.concat(out).toString()), said });
    });
    // A child that ended early says why in its exit code, not by a broken pipe here.
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ css, options }));
  });
}

/** `optimize(css, options)` of the Tailwind that `from` (a file or its URL) depends on. */
export async function optimizeSurely(css, options, from) {
  const module = createRequire(from).resolve("@tailwindcss/node");
  const { code, map, said } = await untilTwoAgree(() => pass(module, css, options), {
    equal: (a, b) => a.code === b.code,
    onDifference: (a, b) =>
      console.warn(
        "\n[tailwind-optimize] The minifier lost a part of the stylesheet, and is asked again " +
          `(lightningcss #1235):\n  ${missingPart(a.code, b.code).slice(0, 400)}\n`,
      ),
  });
  if (said) process.stderr.write(said);
  return { code, map };
}

/**
 * The plugins of `tailwindcss({ optimize: false })` from `@tailwindcss/vite`, with the build's
 * sheets minified by `optimizeSurely`. The dev server never minifies.
 */
export function minifySurely(plugins, from) {
  const build = plugins.find((plugin) => plugin.name === "@tailwindcss/vite:generate:build");
  if (typeof build?.transform?.handler !== "function")
    throw new Error(
      "@tailwindcss/vite has another shape now: adapt scripts/tailwind-optimize.mjs.",
    );
  const vite = createRequire(from).resolve("@tailwindcss/vite");
  const { handler } = build.transform;
  build.transform.handler = async function (code, id, ...rest) {
    const generated = await handler.call(this, code, id, ...rest);
    if (!generated) return generated;
    const minify = this.environment.config.build.cssMinify !== false;
    return optimizeSurely(generated.code, { minify, map: generated.map }, vite);
  };
  return plugins;
}
