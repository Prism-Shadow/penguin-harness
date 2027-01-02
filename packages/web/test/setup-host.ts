import { beforeAll } from "vitest";

/**
 * Ensures the Web App's plugin-host bridge is provided before tests execute,
 * while deferring the import until after each test file's hoisted `vi.mock(...)` declarations.
 */
beforeAll(async () => {
  await import("../src/web-app/plugin-host");
});
