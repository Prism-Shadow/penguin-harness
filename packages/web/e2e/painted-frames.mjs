/**
 * Reads the page as each frame paints it: `window.__painted(read)` calls `read` once a frame, and
 * the function it returns stops that. Install it before the page loads:
 * `await page.addInitScript(paintedFrames)`.
 *
 * What is painted is what stands after the last of the page's own resize observers, which may take
 * several rounds in a frame. Each round goes only to elements deeper than those of the one before,
 * so the probes here lie deeper than anything of the page: they are told last and take no round from
 * it. An observer of the root would be told in the first round, before the page's own corrections,
 * and would open rounds the page doesn't get by itself.
 */
export function paintedFrames() {
  window.__painted = (read) => {
    const probes = [];
    const root = document.body.appendChild(document.createElement("div"));
    root.style.cssText = "position: fixed; top: 0; left: 0; visibility: hidden; contain: strict";
    let nest = root;
    for (let depth = 0; depth < 200; depth += 1) {
      nest = nest.appendChild(document.createElement("div"));
      nest.style.cssText = "width: 9px; height: 9px";
      if (depth >= 192) probes.push(nest);
    }
    let on = true;
    const tick = () => {
      if (!on) return root.remove();
      let round = 0;
      const observer = new ResizeObserver(() => {
        round += 1;
        if (round < probes.length) return observer.observe(probes[round]);
        observer.disconnect();
        if (on) read();
      });
      observer.observe(probes[0]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return () => (on = false);
  };
}
