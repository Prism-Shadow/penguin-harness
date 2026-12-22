/**
 * Whether this window composites in software: no GPU, a blocklisted one, a VM, remote desktop,
 * Chromium or Electron run with --disable-gpu. The search palette's scrim blurs the page behind it,
 * and a blur redrawn on the CPU every frame costs more than it gives there, so the kit drops it
 * when the root carries `data-software-compositing`.
 *
 * - In the desktop window the shell answers: `app.getGPUFeatureStatus().gpu_compositing` through
 *   the window bridge, and again whenever Chromium's GPU state changes (a GPU process that falls
 *   back to software after launch).
 * - In a browser the page can only look at WebGL: software where a context asked with
 *   `failIfMajorPerformanceCaveat` is refused, or where the renderer is a software one by name
 *   (SwiftShader, llvmpipe, Microsoft Basic Render, anything "Software"). A browser that
 *   composites on the CPU while WebGL still runs on the GPU cannot be told from here; it keeps
 *   the blur.
 *
 * It runs once, when the browser is idle after the shell mounts, and frees its context at once.
 */
import { windowBridge } from "../window-bridge";

const ATTRIBUTE = "data-software-compositing";

/** A WebGL renderer string that names a software rasterizer. */
export function isSoftwareRenderer(renderer: string | null | undefined): boolean {
  return renderer != null && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
}

/**
 * The browser's verdict: software when a strict context is refused (`strictRefused`) or when the
 * renderer is a software one by name.
 */
export function softwareFromWebGl(strictRefused: boolean, renderer: string | null): boolean {
  return strictRefused || isSoftwareRenderer(renderer);
}

function mark(software: boolean): void {
  if (software) document.documentElement.setAttribute(ATTRIBUTE, "");
  else document.documentElement.removeAttribute(ATTRIBUTE);
}

/** The browser's probe: a strict context, and the renderer's name from a plain one. */
function probeWebGl(): boolean {
  const strict = document
    .createElement("canvas")
    .getContext("webgl", { failIfMajorPerformanceCaveat: true });
  strict?.getExtension("WEBGL_lose_context")?.loseContext();
  const gl = document.createElement("canvas").getContext("webgl");
  let renderer: string | null = null;
  if (gl !== null) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name: unknown = gl.getParameter(
      info !== null ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
    );
    renderer = typeof name === "string" ? name : null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return softwareFromWebGl(strict === null, renderer);
}

let checked = false;

export function markSoftwareCompositing(): void {
  if (checked || typeof document === "undefined") return;
  checked = true;
  const bridge = windowBridge();
  if (bridge?.gpuCompositing !== undefined) {
    void bridge.gpuCompositing().then(
      (on) => mark(!on),
      () => undefined,
    );
    bridge.onGpuCompositingChange?.((on) => mark(!on));
    return;
  }
  const run = () => {
    try {
      mark(probeWebGl());
    } catch {
      // A browser that cannot answer keeps the blur, as the kit's default.
    }
  };
  const idle = (globalThis as { requestIdleCallback?: (fn: () => void) => number })
    .requestIdleCallback;
  if (idle !== undefined) idle(run);
  else setTimeout(run, 0);
}
