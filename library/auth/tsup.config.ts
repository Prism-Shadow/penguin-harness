import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: [
    "src/account-data.ts",
    "src/account-settings.ts",
    "src/admin-routes.ts",
    "src/admin-service.ts",
    "src/api-token.ts",
    "src/auth-routes.ts",
    "src/auth.ts",
    "src/auth-token.ts",
    "src/cli/index.ts",
    "src/cookie-name.ts",
    "src/index.ts",
    "src/initial-password.ts",
    "src/live-streams.ts",
    "src/me-routes.ts",
    "src/middleware.ts",
    "src/password.ts",
    "src/require-human.ts",
    "src/reset-admin-password.ts",
    "src/runtime-state.ts",
    "src/service.ts",
    "src/repos/auth-sessions.ts",
    "src/repos/background-images.ts",
    "src/repos/index.ts",
    "src/repos/user-drafts.ts",
    "src/repos/users.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
