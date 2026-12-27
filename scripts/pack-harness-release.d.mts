/** Types for scripts/pack-harness-release.mjs, imported by typechecked server tests. */
export interface ReleaseInputPackage {
  readonly role: string;
  readonly name: string;
  readonly version: string;
  readonly integrity?: string;
}

export interface ReleaseInput {
  readonly schemaVersion?: 1;
  readonly version: string;
  readonly target?: string;
  readonly main: string;
  readonly packages: readonly ReleaseInputPackage[];
}

export interface IndexEntry {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
  readonly yanked?: boolean;
}

export interface PackedHostPackage {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
  readonly filePath: string;
  readonly size: number;
}

export declare function composeManifest(
  release: ReleaseInput,
  index: readonly IndexEntry[],
): string;

export declare function packHarnessRelease(options: {
  readonly releasePath: string;
  readonly indexPath: string;
  readonly outDir: string;
}): string;

export declare function packHostPackage(options: {
  readonly repoRoot?: string;
  readonly target?: string;
  readonly outDir: string;
}): PackedHostPackage;
