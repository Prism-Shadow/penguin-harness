/**
 * Whether this window composites in software: no GPU, a blocklisted one (a VM, remote desktop,
 * Electron run with --disable-gpu). The search palette's scrim blurs the page behind it, and a
 * blur redrawn on the CPU every frame costs more than it gives there, so the kit drops it when the
 * root carries `data-software-compositing`.
 *
 * The test is WebGL's own: a context asked with `failIfMajorPerformanceCaveat` is refused where
 * rendering would run on the CPU (SwiftShader, llvmpipe). It runs once, when the browser is idle
 * after the shell mounts, and frees its context at once.
 */
let checked = false;

export function markSoftwareCompositing(): void {
  if (checked || typeof document === "undefined") return;
  checked = true;
  const run = () => {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true });
      if (gl === null) document.documentElement.setAttribute("data-software-compositing", "");
      else gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      // A browser that cannot answer keeps the blur, as the kit's default.
    }
  };
  const idle = (globalThis as { requestIdleCallback?: (fn: () => void) => number })
    .requestIdleCallback;
  if (idle !== undefined) idle(run);
  else setTimeout(run, 0);
}
