/**
 * Precompiles `workbenches/onboarding/index.ts` into a zero-dependency ESM artifact
 * (`workbenches/onboarding/dist/index.js`) referenced by `workbenches/onboarding/package.json#main`,
 * so `Workbench.open()` boots it directly from read-only installs with zero TypeScript compiler.
 */
export default {
  entry: { index: "workbenches/onboarding/index.ts" },
  outDir: "workbenches/onboarding/dist",
  format: ["esm"],
  outExtension: () => ({ js: ".js" }),
  target: "node24",
  platform: "node",
  tsconfig: "tsconfig.json",
  dts: false,
  clean: true,
  sourcemap: false,
  noExternal: [/.*/],
};
