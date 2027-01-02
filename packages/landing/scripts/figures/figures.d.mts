/** Types for figures.mjs. */

/** What the network is asked for. */
export interface NetworkFigures {
  releaseDownloads: number;
  npmDownloads: number;
  stars: number;
}

export interface CommittedFigures extends NetworkFigures {
  /** The day the values were read, as YYYY-MM-DD. */
  asOf: string;
  plugins: number;
}

export interface Release {
  assets: { name: string; download_count: number }[];
}

export declare const COMMITTED: CommittedFigures;
export declare function isAppPackage(name: string): boolean;
export declare function countPackageDownloads(releases: readonly Release[]): number;
export declare function readFigures(options?: {
  env?: Record<string, string | undefined>;
  fetchImpl?: (
    url: string,
    init?: { signal?: AbortSignal; headers?: Record<string, string> },
  ) => Promise<Response>;
  committed?: CommittedFigures;
  now?: number;
  warn?: (message: string) => void;
}): Promise<NetworkFigures>;
