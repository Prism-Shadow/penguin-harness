/**
 * - Given a root owned by a server with no reachable URL, server and web both
 *   report the conflict before starting a child or waiting on another port.
 * - Given a reachable server, server reports its URL and web reuses that URL.
 * - After release the old owner file does not prevent a new launch.
 */
import { acquireRootOwner } from "@prismshadow/penguin-server/lock";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cli } from "../src/index.js";
import { FakeServer } from "./fake-server.js";

describe("a second CLI launch against an occupied data root", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("refuses both commands before startup and lets a later command proceed after release", async () => {
    const cleanup = new FakeServer().install();
    try {
      const claim = await acquireRootOwner(process.env.PENGUIN_HOME!);
      if (!claim.ok) throw new Error("Could not take the test root");
      // A port that fails validation if startup begins keeps even a regression
      // from launching a server in the test worker.
      vi.stubEnv("PORT", "bad-port");
      vi.stubEnv("PENGUIN_LANG", "en");
      const error = vi.spyOn(process.stderr, "write").mockReturnValue(true);
      try {
        for (const command of [["server"], ["web", "--no-open"]]) {
          error.mockClear();
          expect(await cli(command)).toBe(1);
          const message = error.mock.calls.flat().join("");
          expect(message).toContain("data root");
          expect(message).not.toMatch(/http:|bad-port/);
        }
      } finally {
        claim.owner.release();
      }
      error.mockClear();
      expect(await cli(["server"])).toBe(1);
      expect(error.mock.calls.flat().join("")).toContain("bad-port");
    } finally {
      cleanup();
    }
  });

  it("prints the existing address for server and reuses it for web", async () => {
    const server = new FakeServer();
    const cleanup = server.install();
    const listener = await server.listen();
    try {
      const claim = await acquireRootOwner(process.env.PENGUIN_HOME!);
      if (!claim.ok) throw new Error("Could not take the test root");
      try {
        const port = Number(new URL(listener.url).port);
        claim.owner.publish({ pid: process.pid, port, startedAt: "now" });
        const error = vi.spyOn(process.stderr, "write").mockReturnValue(true);
        const out = vi.spyOn(process.stdout, "write").mockReturnValue(true);
        expect(await cli(["server"])).toBe(1);
        expect(error.mock.calls.flat().join("")).toContain(`http://localhost:${port}/`);
        expect(await cli(["web", "--no-open"])).toBe(0);
        expect(out.mock.calls.flat().join("")).toContain(`http://localhost:${port}/`);
      } finally {
        claim.owner.release();
      }
    } finally {
      await listener.close();
      cleanup();
    }
  });
});
