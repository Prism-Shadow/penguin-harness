// Registers the Kubai runtime hooks in each test worker (vitest.config.ts `execArgv`).
import { register } from "node:module";

register("./kubai-runtime-hooks.mjs", import.meta.url);
