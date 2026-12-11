/**
 * resolveServerConfig: how the server reads its environment.
 *
 * - An empty PORT (the common `PORT=` line in `.env`) reads as unset, never as port 0; an
 *   explicit value takes effect and an explicit "0" is kept (bind a random free port); a
 *   non-integer or out-of-range value throws. This matches the CLI's resolvePort.
 * - PENGUIN_DEV_APP_PORT (set by `pnpm dev`, the port the first-login link points at): unset
 *   or empty leaves it out, so the link keeps the server's own port; a value takes effect;
 *   0, a non-integer or an out-of-range value throws rather than falling back silently.
 * - PENGUIN_SEED_ADMIN_PASSWORD: unset, empty or blank leaves the seed unpinned (null, so the
 *   seed generates its own); a value is kept trimmed.
 * - PENGUIN_ACCEPT_OWN_ORIGIN=1 (what the desktop app sets when it starts a server) has the
 *   origin check also take the request's own origin behind a trusted proxy; unset or any other
 *   value does not. PENGUIN_DESKTOP_TOKEN is no longer read: it neither takes the transition nor
 *   holds the server to a loopback HOST.
 * - PENGUIN_CLI_ENTRY: a value is kept trimmed; a blank one falls through to the checkout
 *   lookup like an unset one.
 * - PENGUIN_GO_ORIGIN accepts a loopback HTTP origin for integration work and refuses anything
 *   that is not a bare origin, or plaintext HTTP to another host.
 * - MODELSCOPE_BRIDGE_URL may carry a path prefix but refuses plaintext HTTP, credentials, a
 *   query and a fragment.
 */
import { describe, expect, it } from "vitest";
import path from "node:path";
import { acceptsOrigin, originRule } from "@prismshadow/penguin-library-http/public-origin";
import { resolveServerConfig } from "../src/config.js";

const base = { PENGUIN_HOME: "/tmp/penguin-config-test" };

describe("resolveServerConfig: PORT parsing", () => {
  it("reads an empty PORT as unset, not as port 0", () => {
    const unset = resolveServerConfig({ ...base }).port;
    expect(unset).not.toBe(0);
    expect(resolveServerConfig({ ...base, PORT: "" }).port).toBe(unset);
  });

  it('takes an explicit value, and keeps "0" (binds a random available port)', () => {
    expect(resolveServerConfig({ ...base, PORT: "8930" }).port).toBe(8930);
    expect(resolveServerConfig({ ...base, PORT: "0" }).port).toBe(0);
  });

  it("throws on a non-integer or out-of-range value", () => {
    for (const bad of ["abc", "3.14", "-1", "65536"]) {
      expect(() => resolveServerConfig({ ...base, PORT: bad }), bad).toThrow(/Invalid port/);
    }
  });
});

describe("resolveServerConfig: PENGUIN_DEV_APP_PORT parsing", () => {
  it("is absent when unset or empty, so the link keeps the server's own port", () => {
    expect(resolveServerConfig({ ...base }).devAppPort).toBeUndefined();
    expect(resolveServerConfig({ ...base, PENGUIN_DEV_APP_PORT: "" }).devAppPort).toBeUndefined();
  });

  it("takes an explicit value, independent of PORT", () => {
    const config = resolveServerConfig({ ...base, PORT: "7368", PENGUIN_DEV_APP_PORT: "7365" });
    expect(config.port).toBe(7368);
    expect(config.devAppPort).toBe(7365);
  });

  it("throws on 0, a non-integer or an out-of-range value", () => {
    for (const bad of ["0", "abc", "3.14", "-1", "65536"]) {
      expect(() => resolveServerConfig({ ...base, PENGUIN_DEV_APP_PORT: bad }), bad).toThrow(
        /PENGUIN_DEV_APP_PORT/,
      );
    }
  });
});

describe("resolveServerConfig: seed password", () => {
  it("leaves the seed unpinned when unset, empty or blank, and keeps a value trimmed", () => {
    expect(resolveServerConfig({ ...base }).seedAdminPassword).toBeNull();
    for (const blank of ["", "  "]) {
      expect(
        resolveServerConfig({ ...base, PENGUIN_SEED_ADMIN_PASSWORD: blank }).seedAdminPassword,
      ).toBeNull();
    }
    expect(
      resolveServerConfig({ ...base, PENGUIN_SEED_ADMIN_PASSWORD: " penguin-9999 " })
        .seedAdminPassword,
    ).toBe("penguin-9999");
  });
});

describe("resolveServerConfig: PENGUIN_ACCEPT_OWN_ORIGIN", () => {
  /**
   * A write from the page the relay rewrote to `http://` on a server behind a trusted
   * proxy that says the request arrived over https — the case the transition is for.
   */
  const relayedWriteAccepted = (env: NodeJS.ProcessEnv): boolean =>
    acceptsOrigin(
      "http://penguin.test",
      "http://penguin.test/api/me",
      { proto: "https" },
      originRule(resolveServerConfig({ ...base, PENGUIN_TRUST_PROXY: "1", ...env })),
    );

  it("takes the request's own origin only when set to 1", () => {
    expect(relayedWriteAccepted({ PENGUIN_ACCEPT_OWN_ORIGIN: "1" })).toBe(true);
    for (const value of [undefined, "", "0", "true"]) {
      expect(relayedWriteAccepted({ PENGUIN_ACCEPT_OWN_ORIGIN: value }), String(value)).toBe(false);
    }
  });

  it("is not taken from PENGUIN_DESKTOP_TOKEN, which no longer binds the server to loopback", () => {
    expect(relayedWriteAccepted({ PENGUIN_DESKTOP_TOKEN: "tok" })).toBe(false);
    const config = resolveServerConfig({ ...base, PENGUIN_DESKTOP_TOKEN: "tok", HOST: "0.0.0.0" });
    expect(config.host).toBe("0.0.0.0");
    expect(config.desktopToken).toBeNull();
  });
});

describe("resolveServerConfig: PENGUIN_CLI_ENTRY parsing", () => {
  it("keeps a value trimmed — it is what the <root>/bin/penguin shim execs", () => {
    const config = resolveServerConfig({
      ...base,
      PENGUIN_CLI_ENTRY: " /opt/penguin/dist/penguin.js ",
    });
    expect(config.cliEntry).toBe("/opt/penguin/dist/penguin.js");
    expect(config.cliLaunch).toMatchObject({ execArgs: [], origin: "env", unavailable: null });
  });

  it("falls through to the checkout lookup on a blank value, like unset", () => {
    // This test runs from the checkout's source, as `pnpm dev` runs the server, so the lookup
    // offers the checkout's CLI source (see cli-shim.test.ts for offeredCli itself); the
    // claim here is only that a blank value is not treated as an entry.
    const blank = resolveServerConfig({ ...base, PENGUIN_CLI_ENTRY: "   " });
    const unset = resolveServerConfig({ ...base });
    expect(blank.cliEntry).toBe(unset.cliEntry);
    expect(blank.cliLaunch).toEqual(unset.cliLaunch);
    expect(blank.cliEntry?.endsWith(path.join("packages", "cli", "src", "penguin.ts"))).toBe(true);
  });
});

describe("resolveServerConfig: PENGUIN_GO_ORIGIN parsing", () => {
  // Without an override, authorize on the primary domain; an explicit secondary stays selected.
  it("defaults to the primary Go domain and keeps an explicitly selected secondary domain", () => {
    expect(resolveServerConfig(base).penguinGoOrigin).toBe("https://go.penguin.ooo");
    expect(
      resolveServerConfig({ ...base, PENGUIN_GO_ORIGIN: "https://token.penguin.ooo" })
        .penguinGoOrigin,
    ).toBe("https://token.penguin.ooo");
  });

  it("accepts a loopback HTTP origin for integration work, trimmed", () => {
    expect(
      resolveServerConfig({ ...base, PENGUIN_GO_ORIGIN: " http://127.0.0.1:3000 " })
        .penguinGoOrigin,
    ).toBe("http://127.0.0.1:3000");
  });

  it("refuses anything but a bare origin, and plaintext HTTP to another host", () => {
    for (const bad of [
      "http://token.penguin.ooo",
      "https://token.penguin.ooo/path",
      "https://user:pass@token.penguin.ooo",
      "https://token.penguin.ooo?next=x",
    ]) {
      expect(() => resolveServerConfig({ ...base, PENGUIN_GO_ORIGIN: bad }), bad).toThrow(
        /Invalid PENGUIN_GO_ORIGIN/,
      );
    }
  });
});

describe("resolveServerConfig: MODELSCOPE_BRIDGE_URL parsing", () => {
  it("allows a path prefix, trimmed of its surrounding space and trailing slash", () => {
    expect(
      resolveServerConfig({
        ...base,
        MODELSCOPE_BRIDGE_URL: " https://go.penguin.ooo/modelscope/ ",
      }).modelscopeBridgeUrl,
    ).toBe("https://go.penguin.ooo/modelscope");
  });

  it("refuses plaintext HTTP, credentials, a query and a fragment", () => {
    for (const bad of [
      "http://go.penguin.ooo/modelscope",
      "https://user:pass@go.penguin.ooo/modelscope",
      "https://go.penguin.ooo/modelscope?next=x",
      "https://go.penguin.ooo/modelscope#token",
    ]) {
      expect(() => resolveServerConfig({ ...base, MODELSCOPE_BRIDGE_URL: bad }), bad).toThrow(
        /Invalid MODELSCOPE_BRIDGE_URL/,
      );
    }
  });
});
