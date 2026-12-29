import { existsSync } from "node:fs";
import { chromium, defineConfig } from "@playwright/test";

// On a Mac the full Chromium draws with the real graphics chip, headless too. The default headless
// shell imitates one on the CPU: about eight times the CPU for the same animated page, and it draws
// unlike the desktop app. CI and machines without the full browser keep the default.
const onMetal =
  process.platform === "darwin" && !process.env.CI && existsSync(chromium.executablePath())
    ? {
        channel: "chromium",
        launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
      }
    : {};

export default defineConfig({
  testDir: ".",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    ...onMetal,
    baseURL: process.env.BASE_URL,
    headless: true,
    locale: "zh-CN",
    permissions: ["clipboard-read", "clipboard-write"],
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
