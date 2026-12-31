export interface FilmManifest {
  /** The commit of the community repository the films are taken from. */
  commit: string;
  /** File name to sha256. */
  films: Record<string, string>;
}
export interface FilmReport {
  fetched: string[];
  /** Local copies that differ from the pinned ones. */
  own: string[];
  missing: { name: string; reason: string }[];
}
export function sha256(bytes: Uint8Array): string;
export function fetchHomeFilms(options: {
  manifest: FilmManifest;
  dir: string;
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>;
}): Promise<FilmReport>;
