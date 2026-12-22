// Registers the Kubai hooks in each test worker (vitest.config.ts `execArgv`). In the worker's own
// thread: `register` would ask another one about every import of every module.
import { registerHooks } from "node:module";
import { resolve } from "./kubai-runtime-hooks.mjs";

registerHooks({ resolve });
