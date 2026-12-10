/**
 * The tray-icon preference on the assembled server: the /api/desktop/tray routes are the
 * desktop app's alone, so a plain server has no such route — the assembly property this file
 * stays to pin.
 *
 * The routes themselves, and the shell port they ride, moved with the package that owns them:
 * library/setting/test/desktop-tray.test.ts, mounted standalone over a real DesktopService.
 */
import { describe, expect, it } from "vitest";
import { createTestApp, loginAdmin } from "./helpers.js";

describe("GET /api/desktop/tray", () => {
  it("does not exist outside desktop mode", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const res = await t.app.request("/api/desktop/tray", { headers: { cookie: admin.cookie } });
      expect(res.status).toBe(404);
    } finally {
      await t.cleanup();
    }
  });
});
