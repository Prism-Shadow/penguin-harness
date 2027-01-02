import { describe, expect, it } from "vitest";
import type { HostCommandOffer } from "@prismshadow/penguin-server/api";
import {
  dismissHostNotice,
  pickHostNotice,
  readDismissedHostNotices,
} from "../src/lib/host-notice";

/** A Storage stand-in: the two calls the module makes. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const notice = { text: "Needs permission.", textZh: "需要授权。" };
const install: HostCommandOffer = {
  command: "install-cli",
  label: "Install",
  labelZh: "安装",
  notice,
};
const devtools: HostCommandOffer = { command: "open-devtools", label: "DevTools", labelZh: "" };

describe("the host's suggestion banner", () => {
  it("shows the offer that carries a suggestion, and nothing when none does", () => {
    const storage = memoryStorage();
    expect(pickHostNotice([devtools, install], readDismissedHostNotices(storage))).toEqual({
      offer: install,
      notice,
    });
    expect(pickHostNotice([devtools], readDismissedHostNotices(storage))).toBeNull();
  });

  it("stays away once dismissed in this browser, until the host says something new", () => {
    const storage = memoryStorage();
    dismissHostNotice(storage, "install-cli", notice);
    const dismissed = readDismissedHostNotices(storage);
    expect(pickHostNotice([install], dismissed)).toBeNull();
    const reworded = { ...install, notice: { text: "Still not installed.", textZh: "仍未安装。" } };
    expect(pickHostNotice([reworded], dismissed)?.notice.text).toBe("Still not installed.");
  });

  it("reads an unreadable memory as nothing dismissed", () => {
    const storage = memoryStorage({ "penguin.hostNoticeDismissed": "{ not json" });
    expect(pickHostNotice([install], readDismissedHostNotices(storage))).not.toBeNull();
  });
});
