/** The Harness Map alone: it frames nothing of the gallery, so the landing's own server will do. */
import { defineConfig } from "@playwright/test";
import landing from "./playwright.config.mjs";

export default defineConfig({
  ...landing,
  testMatch: "harness-map*.spec.mjs",
  outputDir: "../test-results",
  // One retry in CI, on a runner that shares its two cores with the dev server.
  retries: process.env.CI ? 1 : 0,
  webServer: [{ ...landing.webServer[0], timeout: 180_000 }],
});
