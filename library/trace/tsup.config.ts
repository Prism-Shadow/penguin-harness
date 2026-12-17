import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/trace.ts",
    "src/repos/index.ts",
    "src/repos/trace-index.ts",
    "src/ports.ts",
    "src/trace-index.ts",
    "src/trace-service.ts",
    "src/trace-head.ts",
    "src/cost.ts",
    "src/dates.ts",
    "src/session-id.ts",
    "src/titles.ts",
    "src/listing.ts",
    "src/trace-prompt-label.ts",
    "src/trace-images.ts",
    "src/trace-line-index.ts",
    "src/history-wire.ts",
    "src/history-layout.ts",
    "src/message-window.ts",
    "src/routes.ts",
    "src/context-breakdown.ts",
    "src/session-history.ts",
    "src/stream-image.ts",
    "src/history-lines.ts",
    "src/history-stream.ts",
    "src/harness-history.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
