/**
 * The build's map module (scripts/map-plugin.ts), typed where it is read (data.ts): an ambient
 * module cannot import this repository's own types by relative path.
 */
declare module "virtual:harness-map" {
  export const world: unknown;
  export const loadIndex: () => Promise<unknown>;
  export const loadRegion: (id: string) => Promise<unknown>;
}
