/**
 * Runs the tests of the build-time patches (`patchBaseUiPerf()` in vite.config.ts) against the
 * transformed `@base-ui/react`, `@base-ui/utils`, `framer-motion` and `unist-util-visit-parents`
 * modules the app bundles. Kept apart from vitest.config.ts because inlining Base UI through Vite slows every suite that imports the kit.
 */
import { defineConfig, mergeConfig, type Plugin } from "vitest/config";
import base from "./vitest.config";
import { patchBaseUiPerf } from "./vite.config";

export default mergeConfig(
  { ...base, test: { ...base.test, include: [], exclude: [] } },
  defineConfig({
    plugins: [patchBaseUiPerf() as unknown as Plugin],
    test: {
      include: ["test/base-ui-patches/**/*.test.ts"],
      server: {
        deps: {
          inline: [
            /@base-ui\/react/,
            /@base-ui\/utils/,
            /framer-motion/,
            /motion\/dist/,
            // The way to the patched walk of a Markdown tree.
            /node_modules\/(react-markdown|remark|rehype|mdast|hast|unist)/,
          ],
        },
      },
    },
  }),
);
