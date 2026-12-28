import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/types.ts",
    "src/credentials-service.ts",
    "src/sign-in-service.ts",
    "src/routes.ts",
    "src/repos/mcp-credentials.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
