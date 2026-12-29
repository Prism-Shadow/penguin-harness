/**
 * tsup's `entry` for a package with several entries, by name: `src/state/index.ts` is
 * `state/index`, the file tsup would write for it anyway.
 *
 * A list of files goes through tsup's file search, which returns them in another order from one
 * build to the next. The order decides that of the shared chunks and of the imports between them,
 * so two builds of the same sources gave their chunks other names, and whatever bundles the
 * package, or keeps a build by its content, took it for a change.
 */
export function namedEntries(files) {
  return Object.fromEntries(
    files.map((file) => {
      const name = /^src\/(.+)\.tsx?$/.exec(file)?.[1];
      if (name === undefined) throw new Error(`${file} is no source under src/`);
      return [name, file];
    }),
  );
}
