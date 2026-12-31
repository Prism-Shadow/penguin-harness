/**
 * Getting the base rootfs when a distribution's own site may be out of reach. The network is a
 * fetch fake keyed by host.
 *
 * - Given both sites answer, when the rootfs is fetched, the checksum and the file come from the
 *   distribution's own site and the mirror is never asked.
 * - Given the own site is unreachable, answers an error, or lists no rootfs, the mirror's checksum
 *   and file are used, for Ubuntu and for Alpine.
 * - Given the own site gave the checksum and then fails, cuts off or goes silent on the file, the
 *   mirror's file is taken when it matches that checksum.
 * - Given the mirror's file does not match the own site's checksum, nothing is kept and the
 *   failure names both addresses.
 * - Given neither site answers, the failure says why each did not.
 * - An Alpine list that names a file outside its directory is not a release.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadRootfs, resolveRelease } from "../src/rootfs.js";
import type { BaseImage } from "../src/rootfs.js";

const OWN = { ubuntu: "cdimage.ubuntu.com", alpine: "dl-cdn.alpinelinux.org" };
const MIRROR = "mirrors.tuna.tsinghua.edu.cn";
const ROOTFS = Buffer.from("the rootfs");
const sum = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const LISTS = {
  ubuntu: `${sum(ROOTFS)} *ubuntu-base-24.04.4-base-amd64.tar.gz\n`,
  alpine: `-\n  flavor: alpine-minirootfs\n  version: 3.25.1\n  file: alpine-minirootfs-3.25.1-x86_64.tar.gz\n  sha256: ${sum(ROOTFS)}\n`,
};

type Answer = (init: RequestInit | undefined) => Response | Promise<Response>;
interface Site {
  list?: Answer;
  file?: Answer;
}

const refused: Answer = () => {
  throw new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
};
/** Sends a first piece, then nothing until the request is given up. */
const stalled: Answer = (init) =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(ROOTFS.subarray(0, 3)));
        init!.signal!.addEventListener("abort", () => controller.error(init!.signal!.reason));
      },
    }),
  );

/** A network of two sites that both work, except where `sites` says otherwise. */
function network(base: BaseImage, sites: { own?: Site; mirror?: Site } = {}) {
  const asked: string[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const { host, pathname } = new URL(input);
    asked.push(host);
    const site = (host === OWN[base] ? sites.own : host === MIRROR ? sites.mirror : null) ?? {};
    if (pathname.endsWith(".tar.gz")) {
      return (site.file ?? (() => new Response(new Uint8Array(ROOTFS))))(init);
    }
    return (site.list ?? (() => new Response(LISTS[base])))(init);
  }) as typeof fetch;
  return { fetchImpl, asked };
}

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-rootfs-"));
  file = path.join(dir, "rootfs.tar.gz");
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function get(base: BaseImage, fetchImpl: typeof fetch): Promise<Buffer> {
  const release = await resolveRelease(base, fetchImpl, "x64");
  await downloadRootfs(release, file, { fetchImpl, onProgress: () => {} });
  return fs.readFileSync(file);
}

describe("the base rootfs", () => {
  it.each(["ubuntu", "alpine"] as const)(
    "comes from %s's own site when it answers",
    async (base) => {
      const { fetchImpl, asked } = network(base);
      expect(await get(base, fetchImpl)).toEqual(ROOTFS);
      expect(asked).toEqual([OWN[base], OWN[base]]);
    },
  );

  it.each([
    ["ubuntu", "is unreachable", refused],
    ["alpine", "is unreachable", refused],
    ["ubuntu", "answers an error", () => new Response("", { status: 503 })],
    ["alpine", "answers another page", () => new Response("<html>sign in</html>")],
  ] as const)("comes from the mirror when %s's own site %s", async (base, _how, list) => {
    const { fetchImpl } = network(base, { own: { list, file: refused } });
    expect(await get(base, fetchImpl)).toEqual(ROOTFS);
  });

  it.each([
    ["fails", refused],
    ["sends other bytes", () => new Response("half the root")],
  ] as const)("is taken from the mirror when the own site %s on the file", async (_how, answer) => {
    const { fetchImpl, asked } = network("ubuntu", { own: { file: answer } });
    expect(await get("ubuntu", fetchImpl)).toEqual(ROOTFS);
    expect(asked).toEqual([OWN.ubuntu, OWN.ubuntu, MIRROR]);
  });

  it("is taken from the mirror when the own site goes silent in the middle of the file", async () => {
    vi.useFakeTimers();
    const { fetchImpl } = network("ubuntu", { own: { file: stalled } });
    const got = get("ubuntu", fetchImpl);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await got).toEqual(ROOTFS);
  });

  it("is not kept when the mirror's file does not match the own site's checksum", async () => {
    const { fetchImpl } = network("ubuntu", {
      own: { file: refused },
      mirror: { file: () => new Response("something else") },
    });
    await expect(get("ubuntu", fetchImpl)).rejects.toThrow(
      /cdimage\.ubuntu\.com.*ECONNREFUSED.*mirrors\.tuna.*does not match its published sha256/,
    );
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("says why each site failed when neither answers", async () => {
    const { fetchImpl } = network("alpine", {
      own: { list: refused },
      mirror: { list: () => new Response("", { status: 404 }) },
    });
    await expect(get("alpine", fetchImpl)).rejects.toThrow(
      /dl-cdn\.alpinelinux\.org.*ECONNREFUSED.*mirrors\.tuna.*HTTP 404/,
    );
  });

  it("is never a file outside the release directory", async () => {
    const list = () => new Response(LISTS.alpine.replace("alpine-minirootfs-3", "../../evil-3"));
    const { fetchImpl } = network("alpine", { own: { list }, mirror: { list } });
    await expect(get("alpine", fetchImpl)).rejects.toThrow(/no rootfs listed/);
  });
});
