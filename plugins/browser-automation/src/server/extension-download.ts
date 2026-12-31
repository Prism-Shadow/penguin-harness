/**
 * Where the extension's release zip can be had when the user's browser cannot reach GitHub: the
 * same file of the newest release on the OSS mirror.
 *
 * The server looks, not the dialog: the bucket answers no cross-origin read from a server's own
 * address, so a page there cannot tell a zip that is there from one that is not.
 */
import { userAgent } from "@prismshadow/penguin-core/version";
import { latestMirroredRelease } from "@prismshadow/penguin-library-setting/release-mirror";

const EXTENSION_ZIP = "penguin-browser-extension.zip";
const TIMEOUT_MS = 8_000;

/** The zip's address on the mirror; null when it is unreachable or the release has no zip there. */
export async function mirroredExtensionZip(): Promise<string | null> {
  try {
    const { baseUrl } = await latestMirroredRelease(fetch);
    const zip = `${baseUrl}/${EXTENSION_ZIP}`;
    const res = await fetch(zip, {
      method: "HEAD",
      headers: { "user-agent": userAgent() },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok ? zip : null;
  } catch {
    return null;
  }
}
