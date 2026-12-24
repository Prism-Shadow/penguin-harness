/**
 * Which release a running version is offered (src/internal/release-offer.ts), and the ordering
 * it rests on (src/internal/version.ts).
 *
 * - A candidate ranks below its release and above every earlier one, and rc.10 above rc.9.
 * - Someone on a release is offered the newest release, never a candidate, however new.
 * - Someone on a candidate is offered the next candidate, then the release, and a release of a
 *   later line before a candidate of it; never an older version of either.
 * - GitHub's release list is read by version, not by place, and drafts, the plugins' releases
 *   and a candidate not marked as a pre-release are passed over.
 */
import { describe, expect, it } from "vitest";
import {
  compareVersions,
  isCandidateVersion,
  newestOf,
  offeredVersion,
  readReleaseList,
} from "../src/index.js";

describe("comparing versions", () => {
  it("ranks a candidate between the release before it and its own", () => {
    const ordered = [
      "0.2.23",
      "0.3.0-rc.1",
      "0.3.0-rc.2",
      "0.3.0-rc.10",
      "0.3.0",
      "0.3.1-rc.1",
      "0.3.1",
    ];
    expect([...ordered].reverse().sort(compareVersions)).toEqual(ordered);
    expect(compareVersions("v0.3.0-rc.1", "0.3.0-rc.1")).toBe(0);
  });
});

describe("what a running version is offered", () => {
  it.each([
    // running, newest release, newest candidate, offered
    ["0.2.23", "0.2.23", "0.3.0-rc.2", "0.2.23"],
    ["0.2.23", "0.2.24", "0.3.0-rc.2", "0.2.24"],
    ["0.3.0-rc.1", "0.2.24", "0.3.0-rc.10", "0.3.0-rc.10"],
    ["0.3.0-rc.2", "0.2.24", "0.3.0-rc.2", "0.3.0-rc.2"],
    ["0.3.0-rc.2", "0.3.0", "0.3.0-rc.2", "0.3.0"],
    ["0.3.0-rc.2", "0.3.0", "0.3.1-rc.1", "0.3.0"],
    ["0.3.0", "0.3.0", "0.3.1-rc.1", "0.3.0"],
    ["0.3.0-rc.2", "0.2.24", null, "0.3.0-rc.2"],
    ["0.3.0-rc.2", null, null, "0.3.0-rc.2"],
  ])("%s, with %s and %s out, is offered %s", (running, release, candidate, offered) => {
    expect(offeredVersion(running, { release, candidate })).toBe(offered);
  });

  it("counts the newest of each line when two sources differ or one knows nothing", () => {
    const mirror = { release: "0.2.24", candidate: "0.3.0-rc.9" };
    const github = { release: "0.2.23", candidate: "0.3.0-rc.10" };
    const newest = { release: "0.2.24", candidate: "0.3.0-rc.10" };
    expect(newestOf(mirror, github)).toEqual(newest);
    expect(newestOf(github, mirror)).toEqual(newest);
    expect(newestOf({ release: null, candidate: null }, mirror)).toEqual(mirror);
    expect(newestOf(mirror, { release: "0.2.24", candidate: null })).toEqual(mirror);
  });

  it("only the published form is a candidate", () => {
    expect(isCandidateVersion("v0.3.0-rc.1")).toBe(true);
    for (const other of ["0.3.0", "0.3.0-beta.1", "0.3.0-rc1", "dev"]) {
      expect(isCandidateVersion(other)).toBe(false);
    }
  });
});

describe("reading GitHub's release list", () => {
  const row = (tag_name: string, prerelease = false, draft = false) => ({
    tag_name,
    prerelease,
    draft,
    html_url: `https://github.example/${tag_name}`,
    published_at: "2026-12-23T00:00:00Z",
  });

  it("finds the newest of each line wherever it stands", () => {
    const found = readReleaseList([
      row("v0.2.22"),
      row("plugins/2026-12", true),
      row("v0.3.0-rc.9", true),
      row("v0.3.0-rc.10", true),
      row("v0.2.23"),
      row("v0.4.0", false, true),
      row("v0.4.0-rc.1", false),
      { no: "tag" },
    ]);
    expect(found?.release).toEqual({
      version: "0.2.23",
      url: "https://github.example/v0.2.23",
      publishedAt: "2026-12-23T00:00:00Z",
    });
    expect(found?.candidate?.version).toBe("0.3.0-rc.10");
  });

  it("an empty list holds neither, and anything else is no list", () => {
    expect(readReleaseList([])).toEqual({ release: null, candidate: null });
    expect(readReleaseList({ message: "rate limited" })).toBeNull();
  });
});
