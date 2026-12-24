/**
 * The steps of a release.yml job as Actions runs them, for the suites that run them against
 * stand-ins: in the order of the file, with their conditions, `env` and `with` worked out. Reading
 * them from the workflow is the point: a step moved, dropped or given another value there fails the
 * suite.
 */
import fs from "node:fs";

const workflow = fs.readFileSync(
  new URL("../../.github/workflows/release.yml", import.meta.url),
  "utf8",
);

/** `text` with every `${{ … }}` worked out against the contexts (`needs`, `vars`, `github`, …). */
function evaluate(text, contexts) {
  return text.replace(/\$\{\{(.*?)\}\}/g, (_, expression) => value(expression, contexts));
}

/** An expression's value. Where the suites use it, the expression language is JavaScript's. */
function value(expression, contexts) {
  const names = ["needs", "vars", "github", "inputs", "steps", "env"];
  const js = expression.replace(/\.([a-z]+-[a-z-]+)/g, '["$1"]');
  const result = new Function(...names, `return (${js});`)(
    ...names.map((name) => contexts[name] ?? {}),
  );
  return result === undefined || result === null ? "" : result;
}

/** The `key: value` lines and `key: |` blocks right under `<indent>key:`. */
function mapping(step, key, contexts) {
  const lines = new RegExp(`^ {8}${key}:\\n((?: {10}.*\\n)+)`, "m").exec(step)?.[1] ?? "";
  const pairs = [...lines.matchAll(/^ {10}([\w-]+): (.*)$/gm)];
  return Object.fromEntries(pairs.map(([, name, text]) => [name, evaluate(text, contexts)]));
}

/**
 * The steps of `job` from the one named `from` on, or all of them, without those whose condition does not hold.
 * Each has its `name`, `uses`, `env`, `with` and `run`.
 */
export function steps(job, from, contexts) {
  const body = workflow.split(`\n  ${job}:\n`)[1].split(/^ {2}\S/m)[0];
  const all = body
    .split("\n    steps:\n")[1]
    .split(/^ {6}- /m)
    .slice(1)
    .map((text) => `        ${text}`);
  const field = (step, key) => new RegExp(`^ {8}${key}: (.*)$`, "m").exec(step)?.[1];
  const start = from === undefined ? 0 : all.findIndex((step) => field(step, "name") === from);
  if (start === -1) throw new Error(`${job} has no step named ${from}`);
  return all.slice(start).flatMap((step) => {
    const condition = field(step, "if");
    if (condition !== undefined && !value(condition, contexts)) return [];
    const block = /^ {8}run: \|\n((?: {10}.*\n|\n)+)/m.exec(step)?.[1].replace(/^ {10}/gm, "");
    const run = block ?? field(step, "run");
    return {
      name: field(step, "name"),
      uses: field(step, "uses"),
      env: mapping(step, "env", contexts),
      with: mapping(step, "with", contexts),
      run: run === undefined ? undefined : evaluate(run, contexts),
    };
  });
}
