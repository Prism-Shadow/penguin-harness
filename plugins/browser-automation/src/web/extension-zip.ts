/**
 * The address the pairing steps download the extension's zip from: GitHub's newest release, or
 * the same file on the release mirror when this browser cannot reach GitHub. Whether it can is
 * the browser's own question, since the download is the browser's: an opaque HEAD of the file,
 * the way the website's download page asks (GitHub's release files refuse a cross-origin read).
 * Whether the mirror holds the file is the server's to say; until it does, GitHub stays.
 */
import { useEffect, useState } from "react";
import * as api from "./api";

/**
 * The extension's release zip, loaded unpacked where the store is out of reach. The manifest's
 * pinned key gives it the store listing's id, so either install pairs the same way.
 */
export const EXTENSION_DOWNLOAD_URL =
  "https://github.com/Prism-Shadow/penguin-harness/releases/latest/download/penguin-browser-extension.zip";

/** GitHub not having answered by here is unreachable: a click on its link would not start. */
const GITHUB_REACHABILITY_MS = 2_500;

async function githubReachable(): Promise<boolean> {
  try {
    await fetch(EXTENSION_DOWNLOAD_URL, {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      signal: AbortSignal.timeout(GITHUB_REACHABILITY_MS),
    });
    return true;
  } catch {
    return false;
  }
}

/** Where to download the zip from here. */
export async function extensionZipUrl(): Promise<string> {
  if (await githubReachable()) return EXTENSION_DOWNLOAD_URL;
  try {
    return (await api.getBrowserExtensionDownload()).mirror ?? EXTENSION_DOWNLOAD_URL;
  } catch {
    return EXTENSION_DOWNLOAD_URL;
  }
}

/** The zip's address for a link: GitHub's at once, the mirror's when that turns out to be it. */
export function useExtensionZipUrl(): string {
  const [url, setUrl] = useState(EXTENSION_DOWNLOAD_URL);
  useEffect(() => {
    let shown = true;
    void extensionZipUrl().then((found) => {
      if (shown) setUrl(found);
    });
    return () => {
      shown = false;
    };
  }, []);
  return url;
}
