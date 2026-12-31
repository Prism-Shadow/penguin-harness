/**
 * The OSS mirror of the GitHub Releases: a bucket in mainland China the release workflow copies
 * every release's assets to (scripts/publish-release-to-oss.sh). Its `latest.json` names the
 * newest mirrored release. The installers, the desktop updater and the download page read the
 * same pointer and accept the same shape.
 */
import { userAgent } from "@prismshadow/penguin-core/version";

const OSS_ORIGIN = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com";
export const OSS_LATEST_JSON_URL = `${OSS_ORIGIN}/latest.json`;
const TIMEOUT_MS = 8_000;

/** A release the mirror holds. */
export interface MirroredRelease {
  tag: string;
  /** Where its assets are, under their GitHub names. */
  baseUrl: string;
}

/**
 * The release a parsed `latest.json` names, or null when it is not one: schema 1, a safe v-tag,
 * and the bucket path that tag implies, so the pointer cannot aim a download at another host.
 */
function mirroredRelease(value: unknown): MirroredRelease | null {
  if (typeof value !== "object" || value === null) return null;
  const { schemaVersion, tag, releaseBaseUrl } = value as Record<string, unknown>;
  if (schemaVersion !== 1 || typeof tag !== "string") return null;
  if (!/^v[0-9A-Za-z][0-9A-Za-z._-]*$/.test(tag)) return null;
  const baseUrl = `${OSS_ORIGIN}/releases/${tag}`;
  return releaseBaseUrl === baseUrl ? { tag, baseUrl } : null;
}

/** The newest release the mirror holds. Rejects when it does not answer with one in time. */
export async function latestMirroredRelease(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
  signal?: AbortSignal,
): Promise<MirroredRelease> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetchImpl(OSS_LATEST_JSON_URL, {
    headers: { "user-agent": userAgent() },
    signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${OSS_LATEST_JSON_URL}`);
  const release = mirroredRelease(await res.json());
  if (release === null) throw new Error(`${OSS_LATEST_JSON_URL} names no release`);
  return release;
}
