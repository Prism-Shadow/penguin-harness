export default {
  entry: ["src/index.ts", "src/runtime.ts"],
  outDir: "dist",
  format: ["esm"],
  target: "node24",
  platform: "node",
  splitting: false,
  clean: true,
};
