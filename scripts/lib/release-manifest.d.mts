export type ReleaseRole = "runtime" | "host" | "web" | "library" | "plugin" | "asset";

export interface ReleasePackage {
  readonly role: ReleaseRole;
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
}

export interface ReleaseManifest {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly target: string;
  readonly main: string;
  readonly packages: readonly ReleasePackage[];
}

export declare const HOST_PREFIX: string;
export declare function parseReleaseManifest(value: unknown): ReleaseManifest;
