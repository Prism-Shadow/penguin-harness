/**
 * Whether each download from outside has a mirror in China that is on by default, and whether it
 * goes there by itself when the original address does not answer. A gap is a result, not an error;
 * a proof that no longer holds is one, and so is a download nobody listed.
 */
import fs from "node:fs";
import path from "node:path";
import type { CheckedDownload, Download, DownloadProof } from "./types";

const REPOSITORY = "https://github.com/Prism-Shadow/penguin-harness/blob/main";

/** The program's own sources and installers: what runs at a user's, without tests and demos. */
const SHIPPED =
  /^(?:(?:packages|library|plugins)\/[^/]+\/src\/|packages\/landing\/public\/install\.|docker\/|install\.(?:sh|ps1)$)/;
const NOT_SHIPPED = /\.test\.|\/test\/|^packages\/(?:docs|ui-gallery)\//;

/** Addresses something is downloaded from. A new host belongs here with the code that uses it. */
const ADDRESS =
  /registry\.npmjs\.org|\/releases\/(?:latest\/)?download|api\.github\.com\/repos\/|raw\.githubusercontent\.com|\/raw\/refs\/heads\/|cdimage\.ubuntu\.com|alpinelinux\.org|nodejs\.org\/dist|^\s*image: \S+\//m;

export interface DownloadsContent {
  downloads: Download[];
  /** Files that name such an address and download nothing at a user's: path -> why. */
  noDownloads: Record<string, string>;
}

export function checkDownloads(
  repo: string,
  tracked: readonly string[],
  { downloads, noDownloads }: DownloadsContent,
): { checked: CheckedDownload[]; errors: string[]; omissions: string[] } {
  const errors: string[] = [];
  const read = (file: string): string | null => {
    const whole = path.join(repo, file);
    return fs.existsSync(whole) ? fs.readFileSync(whole, "utf8") : null;
  };
  const hrefOf = (id: string, proof: DownloadProof | null): string | null => {
    if (proof === null) return null;
    const source = read(proof.file);
    const at = source?.indexOf(proof.shows) ?? -1;
    if (at < 0) {
      errors.push(`the download ${id}: ${proof.file} no longer has "${proof.shows}"`);
      return null;
    }
    return `${REPOSITORY}/${proof.file}#L${source!.slice(0, at).split("\n").length}`;
  };
  const checked = downloads.map(({ id, title, origin, mirror, fallback }) => ({
    id,
    title,
    origin,
    mirror: hrefOf(id, mirror),
    fallback: hrefOf(id, fallback),
  }));

  const listed = new Set([...downloads.flatMap(({ files }) => files), ...Object.keys(noDownloads)]);
  for (const file of listed)
    if (read(file) === null) errors.push(`the downloads: ${file} does not exist`);
  const omissions = tracked
    .filter((file) => SHIPPED.test(file) && !NOT_SHIPPED.test(file) && !listed.has(file))
    .filter((file) => ADDRESS.test(read(file) ?? ""))
    .map((file) => `${file} downloads from outside and is not in content/downloads.ts`);
  return { checked, errors, omissions };
}

/** The gaps, a line each. */
export const downloadGaps = (downloads: readonly CheckedDownload[]): string[] =>
  downloads.flatMap(({ id, mirror, fallback }) => [
    ...(mirror === null ? [`the download ${id} has no mirror by default`] : []),
    ...(fallback === null ? [`the download ${id} does not go to a mirror by itself`] : []),
  ]);
