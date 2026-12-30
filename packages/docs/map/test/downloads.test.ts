import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDownloads, downloadGaps } from "../src/downloads";
import type { Download } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const FETCHER = "library/kit/src/fetch.ts";
const BARE = "plugins/kit/src/bare.ts";
const files: Record<string, string> = {
  [FETCHER]: 'const ORIGIN = "https://registry.npmjs.org";\nconst MIRROR = 1;\ntryNext();\n',
  [BARE]: 'const URL = "https://cdimage.ubuntu.com/base";\n',
  "library/kit/test/fetch.test.ts": "https://registry.npmjs.org",
  "library/kit/src/plain.ts": "https://example.com",
};
let repo = "";
beforeAll(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "map-downloads-"));
  for (const [file, source] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), source);
  }
});
afterAll(() => fs.rmSync(repo, { recursive: true }));

const download = (id: string, rest: Partial<Download>): Download => ({
  id,
  title: text(id),
  origin: text("origin"),
  files: [],
  mirror: null,
  fallback: null,
  ...rest,
});
const packages = download("packages", {
  files: [FETCHER],
  mirror: { file: FETCHER, shows: "MIRROR" },
  fallback: { file: FETCHER, shows: "tryNext()" },
});
const check = (downloads: Download[], noDownloads = {}) =>
  checkDownloads(repo, Object.keys(files), { downloads, noDownloads });

describe("the downloads from outside", () => {
  it("lead to the lines of code that have the mirror and go to it", () => {
    const { checked, errors } = check([packages], { [BARE]: "a comment" });
    expect(errors).toEqual([]);
    expect(checked[0]!.mirror).toMatch(/fetch\.ts#L2$/);
    expect(checked[0]!.fallback).toMatch(/fetch\.ts#L3$/);
    expect(downloadGaps(checked)).toEqual([]);
  });

  it("show a gap where there is no mirror", () => {
    const { checked } = check([download("image", { files: [BARE] })]);
    expect(downloadGaps(checked)).toHaveLength(2);
  });

  it("fail when the code no longer shows what is claimed", () => {
    const gone = { ...packages, mirror: { file: FETCHER, shows: "OLD_MIRROR" } };
    const { checked, errors } = check([gone]);
    expect(checked[0]!.mirror).toBeNull();
    expect(errors).toHaveLength(1);
  });

  it("name a file that downloads and is not listed, tests aside", () => {
    const { omissions } = check([packages]);
    expect(omissions).toHaveLength(1);
    expect(omissions[0]).toContain(BARE);
  });
});
