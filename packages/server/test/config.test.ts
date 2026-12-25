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
import { RemovedServerEnvError } from "@prismshadow/penguin-library-setting/server-env";
import {
  normalizeModelScopeBridgeUrl,
  normalizePenguinGoOrigin,
  resolveServerConfig,
} from "../src/config.js";

const base = { PENGUIN_HOME: "/tmp/penguin-config-test" };

describe("resolveServerConfig: CLI listen options & ignored generic PORT/HOST", () => {
  it("ignores generic PORT/HOST env vars and uses defaults when CLI options are omitted", () => {
    const unset = resolveServerConfig({ ...base }, {});
    expect(unset.port).not.toBe(0);
    expect(unset.host).toBe("127.0.0.1");
    const withGenericEnv = resolveServerConfig({ ...base, PORT: "8930", HOST: "0.0.0.0" }, {});
    expect(withGenericEnv.port).toBe(unset.port);
    expect(withGenericEnv.host).toBe("127.0.0.1");
  });

  it("takes explicit CLI port/host options, including port 0", () => {
    expect(resolveServerConfig({ ...base }, { port: 8930, host: "0.0.0.0" })).toMatchObject({
      port: 8930,
      host: "0.0.0.0",
    });
    expect(resolveServerConfig({ ...base }, { port: 0 }).port).toBe(0);
  });

  it("throws on a non-integer or out-of-range CLI port", () => {
    for (const bad of [3.14, -1, 65536, Number.NaN]) {
      expect(() => resolveServerConfig({ ...base }, { port: bad }), String(bad)).toThrow(
        /Invalid port/,
      );
    }
  });
});

describe("resolveServerConfig: --dev-app-port CLI option & removed env rejection", () => {
  it("is absent when omitted, and takes an explicit CLI value", () => {
    expect(resolveServerConfig({ ...base }, {}).devAppPort).toBeUndefined();
    const config = resolveServerConfig({ ...base }, { port: 7368, devAppPort: 7365 });
    expect(config.port).toBe(7368);
    expect(config.devAppPort).toBe(7365);
  });

  it("throws on 0, non-integer, or out-of-range --dev-app-port", () => {
    for (const bad of [0, 3.14, -1, 65536]) {
      expect(() => resolveServerConfig({ ...base }, { devAppPort: bad }), String(bad)).toThrow(
        /--dev-app-port/,
      );
    }
  });

  it("rejects removed PENGUIN_* and MODELSCOPE_BRIDGE_URL env vars with RemovedServerEnvError", () => {
    for (const key of [
      "PENGUIN_DEV_APP_PORT",
      "PENGUIN_ACCEPT_OWN_ORIGIN",
      "PENGUIN_GO_ORIGIN",
      "MODELSCOPE_BRIDGE_URL",
      "PENGUIN_PLUGIN_MARKET",
      "PENGUIN_UPDATE_CHECK",
      "PENGUIN_WEB_DB",
      "PENGUIN_WEB_DIST",
    ]) {
      expect(() => resolveServerConfig({ ...base, [key]: "1" }, {}), key).toThrow(
        RemovedServerEnvError,
      );
    }
  });
});

describe("resolveServerConfig: seed password", () => {
  it("leaves the seed unpinned when unset, empty or blank, and keeps a value trimmed", () => {
    expect(resolveServerConfig({ ...base }, {}).seedAdminPassword).toBeNull();
    for (const blank of ["", "  "]) {
      expect(
        resolveServerConfig({ ...base, PENGUIN_SEED_ADMIN_PASSWORD: blank }, {}).seedAdminPassword,
      ).toBeNull();
    }
    expect(
      resolveServerConfig({ ...base, PENGUIN_SEED_ADMIN_PASSWORD: " penguin-9999 " }, {})
        .seedAdminPassword,
    ).toBe("penguin-9999");
  });
});

describe("resolveServerConfig: originRule", () => {
  it("does not enable acceptOwnOrigin from env or PENGUIN_DESKTOP_TOKEN", () => {
    const config = resolveServerConfig(
      { ...base, PENGUIN_TRUST_PROXY: "1", PENGUIN_DESKTOP_TOKEN: "tok" },
      { host: "0.0.0.0" },
    );
    expect(config.host).toBe("0.0.0.0");
    expect(config.desktopToken).toBeNull();
    expect(config.acceptOwnOrigin).toBe(false);
    expect(
      acceptsOrigin(
        "http://penguin.test",
        "http://penguin.test/api/me",
        { proto: "https" },
        originRule(config),
      ),
    ).toBe(false);
  });
});

describe("resolveServerConfig: PENGUIN_CLI_ENTRY parsing", () => {
  it("keeps a value trimmed — it is what the <root>/bin/penguin shim execs", () => {
    const config = resolveServerConfig(
      {
        ...base,
        PENGUIN_CLI_ENTRY: " /opt/penguin/dist/penguin.js ",
      },
      {},
    );
    expect(config.cliEntry).toBe("/opt/penguin/dist/penguin.js");
    expect(config.cliLaunch).toMatchObject({ execArgs: [], origin: "env", unavailable: null });
  });

  it("falls through to the checkout lookup on a blank value, like unset", () => {
    const blank = resolveServerConfig({ ...base, PENGUIN_CLI_ENTRY: "   " }, {});
    const unset = resolveServerConfig({ ...base }, {});
    expect(blank.cliEntry).toBe(unset.cliEntry);
    expect(blank.cliLaunch).toEqual(unset.cliLaunch);
    expect(blank.cliEntry?.endsWith(path.join("packages", "cli", "src", "penguin.ts"))).toBe(true);
  });
});

describe("normalizePenguinGoOrigin", () => {
  it("defaults to the primary Go domain and keeps an explicitly selected secondary domain", () => {
    expect(normalizePenguinGoOrigin(undefined)).toBe("https://go.penguin.ooo");
    expect(normalizePenguinGoOrigin("https://token.penguin.ooo")).toBe("https://token.penguin.ooo");
  });

  it("accepts a loopback HTTP origin for integration work, trimmed", () => {
    expect(normalizePenguinGoOrigin(" http://127.0.0.1:3000 ")).toBe("http://127.0.0.1:3000");
  });

  it("refuses anything but a bare origin, and plaintext HTTP to another host", () => {
    for (const bad of [
      "http://token.penguin.ooo",
      "https://token.penguin.ooo/path",
      "https://user:pass@token.penguin.ooo",
      "https://token.penguin.ooo?next=x",
    ]) {
      expect(() => normalizePenguinGoOrigin(bad), bad).toThrow(/Invalid PENGUIN_GO_ORIGIN/);
    }
  });
});

describe("normalizeModelScopeBridgeUrl", () => {
  it("allows a path prefix, trimmed of its surrounding space and trailing slash", () => {
    expect(normalizeModelScopeBridgeUrl(" https://go.penguin.ooo/modelscope/ ")).toBe(
      "https://go.penguin.ooo/modelscope",
    );
  });

  it("refuses plaintext HTTP, credentials, a query and a fragment", () => {
    for (const bad of [
      "http://go.penguin.ooo/modelscope",
      "https://user:pass@go.penguin.ooo/modelscope",
      "https://go.penguin.ooo/modelscope?next=x",
      "https://go.penguin.ooo/modelscope#token",
    ]) {
      expect(() => normalizeModelScopeBridgeUrl(bad), bad).toThrow(/Invalid MODELSCOPE_BRIDGE_URL/);
    }
  });
});
