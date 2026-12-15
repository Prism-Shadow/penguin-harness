/**
 * The system notification a plugin's web half asks for (lib/system-notification), behind the
 * task-completion notification's two gates.
 *
 * - With the person's switch off, nothing shows, whatever the platform allows.
 * - With the switch on but no permission granted here, nothing shows, and nothing is asked.
 * - With both, it shows the title, the body and the tag asked for, and answers that it showed.
 * - A platform that refuses to construct one answers that nothing showed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeNotificationsEnabled } from "../src/lib/notification-pref";
import { notifySystem } from "../src/lib/system-notification";

interface Shown {
  title: string;
  options: NotificationOptions | undefined;
}

/** A platform whose permission is fixed; it records each notification and each request. */
function platform(permission: NotificationPermission, refuses = false) {
  const seen = { shown: [] as Shown[], requests: 0 };
  class FakeNotification {
    static permission = permission;
    static async requestPermission(): Promise<NotificationPermission> {
      seen.requests += 1;
      return permission;
    }
    onclick: (() => void) | null = null;
    constructor(title: string, options?: NotificationOptions) {
      if (refuses) throw new TypeError("Illegal constructor");
      seen.shown.push({ title, options });
    }
    close(): void {}
  }
  vi.stubGlobal("Notification", FakeNotification);
  return seen;
}

const notice = { title: "Automatic backups are failing", body: "3 in a row.", tag: "t1" };

afterEach(() => {
  writeNotificationsEnabled(false);
  vi.unstubAllGlobals();
});

describe("a plugin's system notification", () => {
  it("shows nothing while the person's switch is off", () => {
    const seen = platform("granted");
    writeNotificationsEnabled(false);
    expect(notifySystem(notice)).toBe(false);
    expect(seen.shown).toEqual([]);
  });

  it("shows nothing, and asks nothing, without the platform's permission", () => {
    const seen = platform("default");
    writeNotificationsEnabled(true);
    expect(notifySystem(notice)).toBe(false);
    expect(seen.shown).toEqual([]);
    expect(seen.requests).toBe(0);
  });

  it("shows what was asked once both allow it", () => {
    const seen = platform("granted");
    writeNotificationsEnabled(true);
    expect(notifySystem(notice)).toBe(true);
    expect(seen.shown).toHaveLength(1);
    expect(seen.shown[0]!.title).toBe(notice.title);
    expect(seen.shown[0]!.options).toMatchObject({ body: notice.body, tag: notice.tag });
  });

  it("answers that nothing showed when the platform refuses to construct one", () => {
    platform("granted", true);
    writeNotificationsEnabled(true);
    expect(notifySystem(notice)).toBe(false);
  });
});
