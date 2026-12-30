/**
 * Taps `button` and waits for what it does (`then`). Where that never comes, the run's log says why
 * the press was lost: what each part of it reached, whether the button moved meanwhile, what lies
 * over its middle now, and whether the page was told a finger or a mouse points here (its bars are
 * higher for a finger, so a change of that moves everything).
 */
export async function tapTold(page, button, then) {
  await button.evaluate((element) => {
    const said = (window.tapTold = { element, lines: [] });
    const start = performance.now();
    const say = (...words) => {
      if (said === window.tapTold && said.lines.length < 60)
        said.lines.push([Math.round(performance.now() - start), "ms:", ...words].join(" "));
    };
    const name = (node) => {
      if (!(node instanceof Element)) return String(node);
      const { testid, slot } = node.closest("[data-testid], [data-slot]")?.dataset ?? {};
      return `<${node.localName}> in ${testid ?? slot ?? "nothing named"}`;
    };
    const finger = matchMedia("(pointer: coarse)");
    said.over = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      const place = `${Math.round(x)},${Math.round(y)} ${Math.round(width)}x${Math.round(height)}`;
      const free = top !== null && element.contains(top);
      return `button at ${place}, ${element.isConnected ? "" : "gone from the page, "}${free ? "free" : `under ${name(top)}`}, ${finger.matches ? "finger" : "mouse"}, pressed: ${element.ariaPressed}`;
    };
    const types = ["pointerdown", "pointerup", "pointercancel", "touchcancel", "click"];
    for (const type of types)
      window.addEventListener(
        type,
        (event) => {
          const { clientX: x, clientY: y } = event;
          say(type, x === undefined ? "" : `${Math.round(x)},${Math.round(y)}`, name(event.target));
        },
        true,
      );
    let last = "";
    const look = () => {
      if (said !== window.tapTold) return;
      const now = said.over();
      if (now !== last) say((last = now));
      requestAnimationFrame(look);
    };
    look();
  });
  await button.tap();
  try {
    await then();
  } catch (error) {
    const lines = await page.evaluate(() => [...window.tapTold.lines, window.tapTold.over()]);
    console.log(["The tap did nothing. What the page saw:", ...lines].join("\n  "));
    throw error;
  }
  await page.evaluate(() => {
    window.tapTold = undefined;
  });
}
