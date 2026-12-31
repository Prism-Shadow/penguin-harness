/**
 * The base rootfs the distro is built from: which file is current, what it should hash to, and
 * getting it. Each base's own site is asked first, for the checksum as for the file; a site that
 * does not answer, answers with something else or goes silent leaves the turn to the TUNA mirror
 * in mainland China. Whatever address sends the file, it is kept only when it matches the
 * checksum, which comes from the mirror only when the base's own site gave none.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";

/** The Linux the distro is built from. */
export type BaseImage = "ubuntu" | "alpine";

/** The Ubuntu LTS series the base rootfs comes from. */
const UBUNTU_SERIES = "24.04";
/** Where each base's images are, in try order: its own site, then the mirror. */
const UBUNTU_SITES = [
  "https://cdimage.ubuntu.com/ubuntu-base/releases",
  "https://mirrors.tuna.tsinghua.edu.cn/ubuntu-cdimage/ubuntu-base/releases",
];
/** Alpine's packages come from the same two. */
export const ALPINE_SITES = [
  "https://dl-cdn.alpinelinux.org/alpine",
  "https://mirrors.tuna.tsinghua.edu.cn/alpine",
] as const;

/** How long an address may say nothing before the next one is tried. A slow transfer goes on. */
const STALL_MS = 15_000;

/** The rootfs one base offers: where to get it, what it should hash to, and its version. */
export interface BaseRelease {
  version: string;
  file: string;
  /** Its addresses in try order, the site that gave the checksum first. */
  urls: string[];
  sha256: string;
  size: number;
}

/** What a failed request says; undici keeps the reason in the cause of its "fetch failed". */
function reason(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.cause instanceof Error && err.cause.message !== "" ? err.cause.message : err.message;
}

/** The minirootfs entry of an Alpine latest-releases.yaml (a list of flat maps). */
export function parseMinirootfs(yaml: string): Omit<BaseRelease, "urls"> | null {
  for (const block of yaml.split(/^-\s*$/m)) {
    const field = (key: string) => new RegExp(`^\\s*${key}:\\s*(.+?)\\s*$`, "m").exec(block)?.[1];
    if (field("flavor") !== "alpine-minirootfs") continue;
    const file = field("file");
    const sha256 = field("sha256");
    if (file === undefined || sha256 === undefined) continue;
    // It becomes a path on this machine, and a mirror may have written it.
    if (!/^alpine-minirootfs-[\w.-]+\.tar\.gz$/.test(file)) continue;
    return {
      version: field("version") ?? "",
      file,
      sha256: sha256.toLowerCase(),
      size: Number(field("size") ?? 0),
    };
  }
  return null;
}

/**
 * The newest ubuntu-base tarball for one architecture, out of the release directory's
 * SHA256SUMS — which is both the listing and the checksum, so one fetch answers both.
 */
export function parseUbuntuSums(
  sums: string,
  arch: string,
): Omit<BaseRelease, "urls" | "size"> | null {
  const pattern = new RegExp(
    `^([0-9a-f]{64}) \\*?(ubuntu-base-([0-9.]+)-base-${arch}\\.tar\\.gz)$`,
  );
  let best: Omit<BaseRelease, "urls" | "size"> | null = null;
  const order = (v: string) => v.split(".").map(Number);
  for (const line of sums.split(/\r?\n/)) {
    const m = pattern.exec(line.trim());
    if (m === null) continue;
    const candidate = { sha256: m[1]!.toLowerCase(), file: m[2]!, version: m[3]! };
    if (best === null) best = candidate;
    else {
      const [a, b] = [order(candidate.version), order(best.version)];
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((a[i] ?? 0) === (b[i] ?? 0)) continue;
        if ((a[i] ?? 0) > (b[i] ?? 0)) best = candidate;
        break;
      }
    }
  }
  return best;
}

/** Asks the chosen base where its rootfs is. Rejects with what to tell the person. */
export async function resolveRelease(
  base: BaseImage,
  fetchImpl: typeof fetch,
  arch: string = process.arch,
): Promise<BaseRelease> {
  const arm = arch === "arm64";
  const dirs =
    base === "ubuntu"
      ? UBUNTU_SITES.map((site) => `${site}/${UBUNTU_SERIES}/release`)
      : ALPINE_SITES.map((site) => `${site}/latest-stable/releases/${arm ? "aarch64" : "x86_64"}`);
  const failures: string[] = [];
  for (const dir of dirs) {
    try {
      const res = await fetchImpl(
        `${dir}/${base === "ubuntu" ? "SHA256SUMS" : "latest-releases.yaml"}`,
        { signal: AbortSignal.timeout(STALL_MS) },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const release =
        base === "ubuntu" ? parseUbuntuSums(text, arm ? "arm64" : "amd64") : parseMinirootfs(text);
      if (release === null) throw new Error("no rootfs listed for this architecture");
      const urls = [dir, ...dirs.filter((other) => other !== dir)].map(
        (from) => `${from}/${release.file}`,
      );
      return { size: 0, ...release, urls };
    } catch (err) {
      failures.push(`${dir}: ${reason(err)}`);
    }
  }
  throw new Error(
    `could not read ${base === "ubuntu" ? "Ubuntu" : "Alpine"}'s list of base images (${failures.join("; ")})`,
  );
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Whether `file` is already the release's rootfs, whole. */
export function hasRootfs(file: string, release: BaseRelease): boolean {
  return fs.existsSync(file) && sha256(fs.readFileSync(file)) === release.sha256;
}

/** Downloads the release's rootfs to `file` from the first address that sends the right bytes. */
export async function downloadRootfs(
  release: BaseRelease,
  file: string,
  opts: { fetchImpl: typeof fetch; onProgress: (got: number, total: number) => void },
): Promise<void> {
  const failures: string[] = [];
  for (const url of release.urls) {
    try {
      const bytes = await download(url, release.size, opts);
      if (sha256(bytes) !== release.sha256) {
        throw new Error("the file does not match its published sha256");
      }
      fs.writeFileSync(`${file}.part`, bytes);
      fs.renameSync(`${file}.part`, file);
      return;
    } catch (err) {
      failures.push(`${url}: ${reason(err)}`);
    }
  }
  throw new Error(failures.join("; "));
}

/** One address's bytes. Rejects once it has been silent for STALL_MS. */
async function download(
  url: string,
  size: number,
  { fetchImpl, onProgress }: Parameters<typeof downloadRootfs>[2],
): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`nothing received for ${STALL_MS / 1000} seconds`)),
    STALL_MS,
  );
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok || res.body === null) throw new Error(`HTTP ${res.status}`);
    const total = size || Number(res.headers.get("content-length") ?? 0);
    const chunks: Buffer[] = [];
    let got = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      timer.refresh();
      chunks.push(Buffer.from(chunk));
      got += chunk.byteLength;
      onProgress(got, total);
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
  }
}
