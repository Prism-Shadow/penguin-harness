/**
 * How the suites read Kubai's React binding (vitest.config.ts `execArgv`). It stays a plain Node
 * dependency, with two things of the app's:
 *
 * - its `kubai-icons/runtime` import resolves to the app's shim (src/lib/kubai-runtime.js) as
 *   vite.config.ts's alias does in the app. The shim's own `kubai-icons-runtime-upstream` import
 *   is the real runtime;
 * - its entries, each of which imports every icon as a module of its own, are read from one
 *   bundle (kubai-bundle.mjs). Each suite is a process of its own, and nearly all of them reach
 *   an icon: thousands of files opened for each were most of what the web tests waited for.
 *
 * Why not vitest's `server.deps.inline`: that sent all of `kubai-icons` and `kubai-icons-react`
 * through Vite in every worker that touched the app's module graph.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ENTRIES, kubaiBundle, KUBAI } from "./kubai-bundle.mjs";

const SHIM = new URL("../src/lib/kubai-runtime.js", import.meta.url).href;
const bundle = kubaiBundle();
/** A module inside the React binding, to resolve what the bundle imports the way the binding would. */
const BINDING = pathToFileURL(path.join(KUBAI, "dist/create.js")).href;
const BUNDLE = pathToFileURL(`${bundle}${path.sep}`).href;
const bundled = new Map(
  ENTRIES.map((entry) => [
    pathToFileURL(path.join(KUBAI, "dist", `${entry}.js`)).href,
    pathToFileURL(path.join(bundle, `${entry}.js`)).href,
  ]),
);

export function resolve(specifier, context, next) {
  const from = context.parentURL ?? "";
  if (
    specifier === "kubai-icons/runtime" &&
    (from.startsWith(BUNDLE) || from.includes("/kubai-icons-react/"))
  )
    return { url: SHIM, shortCircuit: true };
  if (specifier === "kubai-icons-runtime-upstream")
    return next("kubai-icons/runtime", { ...context, parentURL: BINDING });
  if (from.startsWith(BUNDLE) && !specifier.startsWith("."))
    return next(specifier, { ...context, parentURL: BINDING });
  const found = next(specifier, context);
  const url = bundled.get(found.url);
  return url === undefined ? found : { ...found, url };
}
