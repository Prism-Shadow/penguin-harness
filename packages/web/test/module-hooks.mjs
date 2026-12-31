/**
 * How the suites read installed packages (vitest.config.ts `execArgv`). They stay plain Node
 * dependencies, with two differences:
 *
 * - Kubai's React binding imports `kubai-icons/runtime`, which resolves to the app's shim
 *   (src/lib/kubai-runtime.js) as vite.config.ts's alias does in the app. The shim's own
 *   `kubai-icons-runtime-upstream` import is the real runtime;
 * - the packages of many small modules are read from their bundles (package-bundles.mjs). Each
 *   suite is a process of its own, and nearly all of them reach the kit and an icon: thousands of
 *   files opened for each were most of what the web tests waited for.
 *
 * Why not vitest's `server.deps.inline`: that sent all of `kubai-icons` and `kubai-icons-react`
 * through Vite in every worker that touched the app's module graph.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { packageBundles } from "./package-bundles.mjs";

const SHIM = new URL("../src/lib/kubai-runtime.js", import.meta.url).href;
const url = (...parts) => pathToFileURL(path.join(...parts)).href;

/** Each bundle's directory, with a module of the package itself: it resolves what both import. */
const origins = [];
const bundled = new Map();
for (const { dir, bundle, entries } of packageBundles()) {
  origins.push([`${url(bundle)}/`, url(dir, entries[0])]);
  for (const entry of entries) bundled.set(url(dir, entry), url(bundle, entry));
}
/** Kubai's is the first of them. */
const [KUBAI_BUNDLE, KUBAI] = origins[0];

export function resolve(specifier, context, next) {
  const from = context.parentURL ?? "";
  if (
    specifier === "kubai-icons/runtime" &&
    (from.startsWith(KUBAI_BUNDLE) || from.includes("/kubai-icons-react/"))
  )
    return { url: SHIM, shortCircuit: true };
  if (specifier === "kubai-icons-runtime-upstream")
    return next("kubai-icons/runtime", { ...context, parentURL: KUBAI });
  const origin = specifier.startsWith(".")
    ? undefined
    : origins.find(([bundle]) => from.startsWith(bundle));
  const found = next(specifier, origin ? { ...context, parentURL: origin[1] } : context);
  const entry = bundled.get(found.url);
  return entry === undefined ? found : { ...found, url: entry };
}
