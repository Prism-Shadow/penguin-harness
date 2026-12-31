export default [{
  entry: ["src/index.ts", "src/runtime.ts"],
  outDir: "dist",
  format: ["esm"],
  target: "node24",
  platform: "node",
  splitting: false,
  clean: true,
}, {entry:["workbenches/onboarding/index.ts"],outDir:"workbenches/onboarding/dist",format:["esm"],target:"node24",platform:"node",clean:true}];
