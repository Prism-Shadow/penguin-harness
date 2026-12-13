/**
 * Node module hooks for the suites (vitest.config.ts `execArgv`): Kubai's React binding stays a
 * plain Node dependency, and its `kubai-icons/runtime` import resolves to the app's shim
 * (src/lib/kubai-runtime.js) as vite.config.ts's alias does in the app. The shim's own
 * `kubai-icons-runtime-upstream` import is the real runtime.
 *
 * Why not vitest's `server.deps.inline`: that sent all of `kubai-icons` and `kubai-icons-react`
 * through Vite — some 9,000 icon and data modules — in every worker that touched the app's
 * module graph, and suites that import the app's whole face (`@prismshadow/penguin-web/internal`)
 * spent a minute on it before their first test.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const SHIM = new URL("../src/lib/kubai-runtime.js", import.meta.url).href;
/** A module inside the React binding, to resolve the runtime the way the binding would. */
const BINDING = pathToFileURL(
  path.join(path.dirname(require.resolve("kubai-icons-react/package.json")), "dist/create.js"),
).href;

export async function resolve(specifier, context, next) {
  if (specifier === "kubai-icons/runtime" && context.parentURL?.includes("/kubai-icons-react/")) {
    return { url: SHIM, shortCircuit: true };
  }
  if (specifier === "kubai-icons-runtime-upstream") {
    return next("kubai-icons/runtime", { ...context, parentURL: BINDING });
  }
  return next(specifier, context);
}
