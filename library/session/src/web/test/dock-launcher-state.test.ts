/**
 * The floating dock launcher's decisions (features/dock/dock-launcher-state.ts).
 *
 * - It shows on a wide layout while the right dock is hidden and on a narrow one while neither
 *   dock is up, hides behind the narrow merged surface, and stays away once put away.
 * - Put away reads only the stored "1"; writing either state notifies subscribers (both
 *   renderers follow), and a throwing storage still tells this session.
 * - The stored ratio parses and clamps a decimal, rejects anything else, and survives a throwing
 *   storage.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAUNCHER_RATIO,
  LAUNCHER_HIDDEN_KEY,
  LAUNCHER_Y_KEY,
  launcherHiddenVersion,
  parseLauncherRatio,
  readLauncherHidden,
  readLauncherRatio,
  shouldShowLauncher,
  subscribeLauncherHidden,
  writeLauncherHidden,
  writeLauncherRatio,
  type LauncherVisibility,
} from "@prismshadow/penguin-library-session/web/dock/dock-launcher-state";

import { blockedStorage, memoryStorage } from "@prismshadow/penguin-web/test-helpers/storage";

describe("visibility", () => {
  const at = (v: Partial<LauncherVisibility>): boolean =>
    shouldShowLauncher({
      rightDockVisible: false,
      bottomDockVisible: false,
      rightDockKeptBack: false,
      narrow: false,
      hidden: false,
      ...v,
    });

  it("shows on a wide layout while the right dock — the one it opens into — is hidden", () => {
    expect(at({})).toBe(true);
    expect(at({ bottomDockVisible: true })).toBe(true);
  });

  it("hides while the right dock is on screen", () => {
    expect(at({ rightDockVisible: true })).toBe(false);
  });

  it("shows on a narrow layout while neither dock is up", () => {
    expect(at({ narrow: true })).toBe(true);
  });

  it("hides behind the narrow merged surface, whichever dock put it there", () => {
    expect(at({ narrow: true, rightDockVisible: true })).toBe(false);
    expect(at({ narrow: true, bottomDockVisible: true })).toBe(false);
  });

  it("leaves a dock that is kept back to that dock's own button", () => {
    expect(at({ rightDockKeptBack: true })).toBe(false);
    expect(at({ rightDockKeptBack: true, narrow: true })).toBe(false);
  });

  it("stays away once the user put it away, whatever the layout", () => {
    expect(at({ hidden: true })).toBe(false);
    expect(at({ hidden: true, narrow: true })).toBe(false);
  });
});

describe("put away", () => {
  it('hides only on the stored "1"; anything else — absent, stale, garbage — shows it', () => {
    expect(readLauncherHidden(memoryStorage({ [LAUNCHER_HIDDEN_KEY]: "1" }))).toBe(true);
    expect(readLauncherHidden(memoryStorage())).toBe(false);
    expect(readLauncherHidden(memoryStorage({ [LAUNCHER_HIDDEN_KEY]: "0" }))).toBe(false);
    expect(readLauncherHidden(memoryStorage({ [LAUNCHER_HIDDEN_KEY]: "yes" }))).toBe(false);
  });

  it("writes both states and notifies subscribers, so both renderers of it follow", () => {
    const storage = memoryStorage();
    let seen = 0;
    const stop = subscribeLauncherHidden(() => {
      seen += 1;
    });
    const before = launcherHiddenVersion();
    writeLauncherHidden(true, storage);
    expect(readLauncherHidden(storage)).toBe(true);
    writeLauncherHidden(false, storage);
    expect(readLauncherHidden(storage)).toBe(false);
    expect(seen).toBe(2);
    expect(launcherHiddenVersion()).toBe(before + 2);
    stop();
    writeLauncherHidden(true, storage);
    expect(seen).toBe(2);
  });

  it("survives a storage that throws, and still tells this session", () => {
    const broken = blockedStorage();
    expect(readLauncherHidden(broken)).toBe(false);
    const before = launcherHiddenVersion();
    expect(() => writeLauncherHidden(true, broken)).not.toThrow();
    expect(launcherHiddenVersion()).toBe(before + 1);
  });
});

describe("stored ratio", () => {
  it("parses a decimal and clamps it into [0, 1]", () => {
    expect(parseLauncherRatio("0.25")).toBe(0.25);
    expect(parseLauncherRatio("1.7")).toBe(1);
    expect(parseLauncherRatio("-2")).toBe(0);
  });

  it("rejects anything that is not a number", () => {
    expect(parseLauncherRatio(null)).toBeNull();
    expect(parseLauncherRatio(undefined)).toBeNull();
    expect(parseLauncherRatio("")).toBeNull();
    expect(parseLauncherRatio("middle")).toBeNull();
    expect(parseLauncherRatio("Infinity")).toBeNull();
  });

  it("reads back what it wrote, under the one global key", () => {
    const storage = memoryStorage();
    writeLauncherRatio(0.3, storage);
    expect(storage.map.get(LAUNCHER_Y_KEY)).toBe("0.3");
    expect(readLauncherRatio(storage)).toBe(0.3);
  });

  it("falls back to the default when the entry is missing or malformed", () => {
    expect(readLauncherRatio(memoryStorage())).toBe(DEFAULT_LAUNCHER_RATIO);
    expect(readLauncherRatio(memoryStorage({ [LAUNCHER_Y_KEY]: "{}" }))).toBe(
      DEFAULT_LAUNCHER_RATIO,
    );
  });

  it("survives a storage that throws", () => {
    const broken = blockedStorage();
    expect(readLauncherRatio(broken)).toBe(DEFAULT_LAUNCHER_RATIO);
    expect(() => writeLauncherRatio(0.4, broken)).not.toThrow();
  });
});
