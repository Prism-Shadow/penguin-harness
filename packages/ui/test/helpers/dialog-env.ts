/**
 * What a portaled overlay needs to render once in Node: a `document` whose body the portal
 * targets, an `HTMLElement` for the focus-restore read a dialog makes during render, and inline
 * portals since the server renderer refuses `createPortal`.
 *
 * Only the markup is reachable this way; effects never run under the static renderer.
 */
import { afterAll, beforeAll, vi } from "vitest";
import { setInlinePortalsForTest } from "../../src/primitives/portal";

export function stubDialogGlobals(): void {
  beforeAll(() => {
    setInlinePortalsForTest(true);
    vi.stubGlobal("document", { body: {}, activeElement: null });
    vi.stubGlobal("HTMLElement", class {});
  });
  afterAll(() => {
    setInlinePortalsForTest(false);
    vi.unstubAllGlobals();
  });
}
