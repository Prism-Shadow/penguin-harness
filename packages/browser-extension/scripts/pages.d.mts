import type { BuildOptions, BuildResult } from "esbuild";

export const root: string;
export function bundlePages(options: BuildOptions): Promise<BuildResult<{ write: false }>>;
