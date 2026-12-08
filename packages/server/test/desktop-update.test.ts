/**
 * The client-update relay on the assembled server: the /api/desktop/update routes are the
 * desktop app's alone, so a plain server has no such routes — the assembly property this file
 * stays to pin (install replaces the running app, so its absence is pinned for the POSTs too).
 *
 * The relay routes themselves, the host commands under /api/command, and the shell port they
 * all ride moved with the package that owns them: library/setting/test/desktop-update.test.ts,
 * mounted standalone over a real DesktopService.
 */
import { describe, expect, it } from "vitest";
import { createDesktopApp, createTestApp, loginAdmin } from "./helpers.js";

describe("/api/desktop/update", () => {
  it("does not exist outside desktop mode", async () => {
    const t = await createTestApp();
    try {
      const admin = await loginAdmin(t.app);
      const res = await t.app.request("/api/desktop/update", {
        headers: { cookie: admin.cookie },
      });
      expect(res.status).toBe(404);
      for (const action of ["check", "download", "install"]) {
        const post = await t.app.request(`/api/desktop/update/${action}`, {
          method: "POST",
          headers: { cookie: admin.cookie, "content-type": "application/json" },
          body: "{}",
        });
        expect(post.status, action).toBe(404);
      }
    } finally {
      await t.cleanup();
    }
  });

  it("requires authentication for update action POSTs in desktop mode", async () => {
    const t = await createDesktopApp();
    try {
      for (const action of ["check", "download", "install"]) {
        const res = await t.app.request(`/api/desktop/update/${action}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        expect(res.status, action).toBe(401);
      }
    } finally {
      await t.cleanup();
    }
  });
});
