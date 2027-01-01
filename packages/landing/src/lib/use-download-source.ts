/**
 * The source choice of lib/download-source.ts, run for a component that offers release files: the
 * download page and the home page's offline packages. It starts when the component mounts, so a
 * component is mounted only once its files are on screen.
 */
import { useEffect, useState } from "react";
import {
  GATE_BUDGET_MS,
  MIRROR_POINTER_MS,
  THROUGHPUT_BUDGET_MS,
  createDeadline,
  fetchMirror,
  gateDownloadSource,
  refineDownloadSourceWithReport,
  worthRefining,
} from "./download-source";
import type { DownloadProbeReport, DownloadSource, Mirror } from "./download-source";
import { GITHUB_LATEST_DOWNLOAD, OSS_ORIGIN } from "./links";
import { RELEASE_VERSION } from "./version";

/** The mirror to use until its pointer has answered: this site's own release. */
const RELEASE_MIRROR: Mirror = {
  tag: RELEASE_VERSION,
  base: `${OSS_ORIGIN}/releases/${RELEASE_VERSION}`,
};

export interface DownloadSourceState {
  /** Null until it is known whether GitHub answers. */
  source: DownloadSource | null;
  mirror: Mirror;
  report: DownloadProbeReport | null;
  /** The throughput pass is running: the source may still change. */
  refining: boolean;
}

/** Where a release file is downloaded from under a source choice. */
export function releaseFileUrl(source: DownloadSource, mirror: Mirror, file: string): string {
  return `${source === "oss" ? mirror.base : GITHUB_LATEST_DOWNLOAD}/${file}`;
}

export function useDownloadSource(): DownloadSourceState {
  const [mirror, setMirror] = useState<Mirror | null>(null);
  const [source, setSource] = useState<DownloadSource | null>(null);
  const [report, setReport] = useState<DownloadProbeReport | null>(null);
  const [refining, setRefining] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const mirrorPromise = fetchMirror(createDeadline(MIRROR_POINTER_MS));
    void mirrorPromise.then((resolved) => {
      if (!cancelled) setMirror(resolved);
    });
    void (async () => {
      const gated = await gateDownloadSource(mirrorPromise, createDeadline(GATE_BUDGET_MS));
      if (cancelled) return;
      setSource(gated);
      const resolved = await mirrorPromise;
      if (cancelled || !worthRefining(resolved) || !resolved) return;
      setRefining(true);
      const refined = await refineDownloadSourceWithReport(
        resolved,
        createDeadline(THROUGHPUT_BUDGET_MS),
      );
      if (cancelled) return;
      if (refined) {
        setSource(refined.source);
        setReport(refined);
      }
      setRefining(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { source, mirror: mirror ?? RELEASE_MIRROR, report, refining };
}
