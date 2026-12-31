/** Types of package-bundles.mjs, for its suite. */
export function bundlesKey(packages: readonly unknown[], esbuildVersion: string): string;
export function packageBundles(): { dir: string; bundle: string; entries: string[] }[];
export function setup(): void;
