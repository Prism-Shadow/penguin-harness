/**
 * The page side of waiting: for the page to go quiet after an action, and for a condition the
 * agent names (`penguin browser wait`). Both watch the DOM with a MutationObserver for as long as
 * one evaluation lasts and leave nothing behind. Inline `style` changes do not count as change:
 * animations rewrite them every frame on pages that are otherwise at rest.
 *
 * JavaScript SOURCE STRINGS, for the reason simplify.ts gives; values travel as JSON.
 */
import { targetLibrary } from "./target.js";
import type { PageTarget } from "./target.js";

/**
 * Resolves once the page has loaded and gone `quietMs` without a DOM change, or after `capMs`:
 * `{ quiet, waitedMs }`.
 */
export function quietScript(opts: { quietMs: number; capMs: number }): string {
  return `const opts = ${JSON.stringify(opts)};
const start = performance.now();
let last = start;
const observer = new MutationObserver((records) => {
  for (const r of records) {
    if (r.type !== 'attributes' || r.attributeName !== 'style') { last = performance.now(); return; }
  }
});
observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
try {
  for (;;) {
    const now = performance.now();
    if (now - start >= opts.capMs) return { quiet: false, waitedMs: Math.round(now - start) };
    if (document.readyState === 'complete' && now - last >= opts.quietMs) return { quiet: true, waitedMs: Math.round(now - start) };
    await new Promise((resolve) => setTimeout(resolve, Math.max(10, Math.min(50, opts.quietMs - (now - last)))));
  }
} finally {
  observer.disconnect();
}`;
}

/** What `penguin browser wait` waits for. */
export type WaitCondition =
  | { kind: "visible"; target: PageTarget }
  | { kind: "gone"; target: PageTarget }
  | { kind: "text"; text: string };

/**
 * Checks the condition now and on every DOM change (at most every 100 ms, and every 250 ms
 * regardless), for up to `timeoutMs`: `{ met: true, tag?, text? }`, `{ met: false }` when the time
 * ran out, or `{ error, message }` when the target can never resolve (a selector that is not
 * CSS, an element ref whose element left the page). An element counts as visible when it has a
 * size and is not hidden by `display` or `visibility`; it is gone when it is missing or not
 * visible, or when its ref no longer names an element.
 */
export function waitScript(condition: WaitCondition, timeoutMs: number): string {
  return `${targetLibrary()}
const condition = ${JSON.stringify(condition)};
const timeoutMs = ${JSON.stringify(timeoutMs)};
const shown = (el) => {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
};
const check = () => {
  if (condition.kind === 'text') {
    const body = document.body;
    return body && String(body.innerText || '').includes(condition.text) ? { met: true } : null;
  }
  const found = __penguinResolveTarget(condition.target);
  // A ref whose element left the page is gone for good: what --gone waits for, and an error otherwise.
  if (found.error === 'ref_stale' && condition.kind === 'gone') return { met: true };
  if (found.error && found.error !== 'target_missing') return found;
  const visible = !found.error && shown(found.el);
  if (condition.kind === 'gone') return visible ? null : { met: true };
  return visible ? { met: true, tag: found.el.tagName.toLowerCase(), text: __penguinLabelOf(found.el) } : null;
};
const start = performance.now();
let dirty = true;
const observer = new MutationObserver(() => { dirty = true; });
observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
let lastCheck = 0;
try {
  for (;;) {
    const now = performance.now();
    if (dirty || now - lastCheck >= 250) {
      dirty = false;
      lastCheck = now;
      const answer = check();
      if (answer) return answer;
    }
    if (now - start >= timeoutMs) return { met: false };
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
} finally {
  observer.disconnect();
}`;
}
