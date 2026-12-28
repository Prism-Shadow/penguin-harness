/**
 * Running a hook script from content the host holds (HostedHook.files) and not from its file: a
 * program that rewrites the file between the host's check and Node's reading changes nothing.
 *
 * The content goes ahead of the hook's own input on stdin, and a loader takes every module of the
 * package from it. A module of the package that is not in the content does not load, and no other
 * file takes its place. Built-in modules, and files the script names outside its package, load as
 * they always do; so does what a script opens itself, or starts as a program of its own.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Without double quotes or line breaks, so that every shell and sandbox runner passes it on whole. */
const LOADER = [
  `const { readSync } = require('node:fs')`,
  `const { registerHooks } = require('node:module')`,
  `const { pathToFileURL } = require('node:url')`,
  // Exactly the content, a byte more would be the script's.
  `const take = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; ) { try { const got = readSync(0, b, i, n - i, null); if (got === 0) throw new Error('the hook has no content'); i += got; } catch (err) { if (err.code !== 'EAGAIN') throw err; } } return b; }`,
  `const { base, modules } = JSON.parse(take(Number(take(12).toString())).toString())`,
  `const plain = (url) => url.replace(/[?#].*$/, '')`,
  `const own = (url) => url.startsWith(base)`,
  // CommonJS leaves the ending away. The refusal carries no stack: only the end of stderr is kept.
  `const known = (url) => { const found = ['', '.js', '.json', '.cjs', '/index.js'].map((end) => url + end).find((u) => Object.hasOwn(modules, plain(u))); if (!found) { const no = new Error('not in the hook that was agreed to: ' + url.slice(base.length)); no.stack = no.message; throw no; } return found; }`,
  `const resolve = (name, context, next) => { const near = /^(\\.{0,2}\\/|file:)/.test(name); const url = near ? new URL(name, context.parentURL).href : next(name, context).url; if (own(url)) return { url: known(url), shortCircuit: true }; return next(name, context); }`,
  `const load = (url, context, next) => own(url) ? { ...modules[plain(known(url))], shortCircuit: true } : next(url, context)`,
  `registerHooks({ resolve, load })`,
  // A program the script forks is given these, and is not to run the loader.
  `process.execArgv = []`,
  `import(pathToFileURL(process.argv[1]).href)`,
].join("; ");

const COMMONJS = "commonjs";
/** How Node would read a file of the package. */
function formatOf(name: string, text: string, isModulePackage: boolean): string {
  const ending = path.extname(name);
  if (ending === ".mjs") return "module";
  if (ending === ".json") return "json";
  if (ending === ".cjs") return COMMONJS;
  return isModulePackage || /^\s*(?:import|export)\b/m.test(text) ? "module" : COMMONJS;
}

/** The Node arguments that run `script`, a file of the package in `dir`, and what goes first on its stdin. */
export function fromMemory(
  script: string,
  dir: string,
  files: Readonly<Record<string, string>>,
): { args: string[]; ahead: Buffer } {
  let isModulePackage = false;
  try {
    const manifest = JSON.parse(files["package.json"] ?? "{}") as { type?: unknown } | null;
    isModulePackage = manifest?.type === "module";
  } catch {
    // Not a manifest Node could read either.
  }
  const modules = Object.fromEntries(
    Object.entries(files).map(([name, source]) => [
      pathToFileURL(path.join(dir, name)).href,
      { format: formatOf(name, source, isModulePackage), source },
    ]),
  );
  const base = pathToFileURL(dir + path.sep).href;
  const content = Buffer.from(JSON.stringify({ base, modules }));
  return {
    args: ["--input-type=commonjs", "-e", LOADER, script],
    ahead: Buffer.concat([Buffer.from(String(content.length).padStart(12, "0")), content]),
  };
}
