// Ported from GenericAgent's simphtml.py (MIT, Copyright (c) 2025 lsdefine) — https://github.com/lsdefine/genericagent
/**
 * What an action did to the page, measured in the page (execute_js_rich's monitoring):
 *
 * - The transient-text monitor (`startStrMonitor` / `stopStrMonitor`): text that appears while
 *   the action runs and may be gone again by the time anyone looks — a toast, a flash, a
 *   "Saved". It samples the page's text every 450 ms, and once more at the end (the wait after an
 *   action may be shorter than one interval), and reports what was new. Texts are
 *   still told apart by their first 20 characters, as upstream, but reported with up to 80
 *   (upstream reports the 20, which rarely says which item a toast was about).
 * - The change diff: a baseline of the simplified page is kept in the page itself
 *   (`__penguinWorld.snap`) before the action, and compared with the page after it —
 *   find_changed_elements, on the simplified trees themselves instead of BeautifulSoup's parse
 *   of their HTML (parsing is a Trusted Types sink, see simplify.ts). It reports how many
 *   elements changed and the largest changed subtree (at most 2000 characters).
 *
 * Both keep their state on `globalThis.__penguinWorld` of the isolated world the driver runs our
 * scripts in (`evaluateLibrary`), never in the page's own window: the page cannot see it, and a
 * navigation takes it with the world, so the end script then answers `{ lost: true }`, which the
 * action reports as a reload. JavaScript SOURCE STRINGS, for the reason simplify.ts gives.
 */
import { SIMPLIFY_LIBRARY } from "./simplify.js";

/** The isolated world's own state, kept between one call and the next. */
const WORLD_STATE = "const __penguinWorld = (globalThis.__penguinWorld ??= {});";

const STR_MONITOR = String.raw`function startStrMonitor(interval) {
  if (__penguinWorld.tm && __penguinWorld.tm.id) clearInterval(__penguinWorld.tm.id);
  const tm = {extract: () => {
    const texts = new Map(), walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let node, t, s; while (node = walker.nextNode())
      ((t = node.textContent.trim()) && t.length > 10 && !(s = t.substring(0, 20)).includes('_')) && !texts.has(s) && texts.set(s, t.substring(0, 80));
    return texts;
  }};
  tm.init = tm.extract();
  tm.all = new Map();
  tm.id = setInterval(() => tm.extract().forEach((text, key) => tm.all.has(key) || tm.all.set(key, text)), interval);
  __penguinWorld.tm = tm;
}
function stopStrMonitor() {
  const tm = __penguinWorld.tm;
  if (!tm) return null;
  clearInterval(tm.id);
  const final = tm.extract();
  // The last look counts as a sample: after a short quiet wait it may be the only one.
  final.forEach((text, key) => tm.all.has(key) || tm.all.set(key, text));
  const newlySeen = [...tm.all].filter(([key]) => !tm.init.has(key));
  let result;
  if (newlySeen.length < 8) {
    result = newlySeen;
  } else {
    result = newlySeen.filter(([key]) => !final.has(key));
  }
  delete __penguinWorld.tm;
  return result.map(([, text]) => text);
}`;

const FIND_CHANGED = String.raw`function findChangedElements(before, after) {
  const directText = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join('').trim();
  const sig = (el) => el.localName + ':' + JSON.stringify(Array.from(el.attributes).filter((a) => a.name !== 'data-track-id').map((a) => [a.name, a.value])) + ':' + directText(el);
  const bySig = (els) => {
    const map = new Map();
    for (const el of els) {
      const key = sig(el);
      const list = map.get(key);
      if (list) list.push(el); else map.set(key, [el]);
    }
    return map;
  };
  const beforeEls = __penguinTags(before), afterEls = __penguinTags(after);
  const beforeSigs = bySig(beforeEls), afterSigs = bySig(afterEls);
  const changed = [];
  for (const [key, els] of afterSigs) {
    const prev = beforeSigs.get(key);
    if (!prev) changed.push(...els);
    else if (els.length > prev.length) changed.push(...els.slice(0, els.length - prev.length));
  }
  if (changed.length === 0 && before.outerHTML !== after.outerHTML) {
    for (let i = 0; i < Math.min(beforeEls.length, afterEls.length); i++) {
      if (sig(beforeEls[i]) !== sig(afterEls[i])) changed.push(afterEls[i]);
    }
  }
  // The change's boundaries: changed elements whose parent did not change
  const ids = new Set(changed);
  const boundaries = changed.filter((el) => !el.parentElement || !ids.has(el.parentElement));
  let top = null, topLen = -1;
  for (const el of boundaries) {
    const len = el.outerHTML.length;
    if (len > topLen) { top = el; topLen = len; }
  }
  const result = { changed: changed.length };
  if (top) {
    const h = top.outerHTML;
    result.topChange = h.length <= 2000 ? h : h.slice(0, 2000) + '...[TRUNCATED]';
  }
  return result;
}`;

/**
 * Before an action: start the transient monitor, then keep the baseline — the simplified tree
 * itself, a detached copy that nothing renders. The monitor starts even when the baseline cannot
 * be taken; the end then reports transients without a diff.
 */
export const MONITOR_BEGIN_SCRIPT = [
  WORLD_STATE,
  SIMPLIFY_LIBRARY,
  STR_MONITOR,
  "startStrMonitor(450);",
  "try { __penguinWorld.snap = __penguinSimplified(); } catch (e) { __penguinWorld.snap = null; }",
  "return true;",
].join("\n");

/**
 * After it: `{ transients, changed?, topChange? }`, or `{ lost: true }` when the document the
 * monitor started in is gone.
 */
export const MONITOR_END_SCRIPT = [
  WORLD_STATE,
  SIMPLIFY_LIBRARY,
  STR_MONITOR,
  FIND_CHANGED,
  String.raw`const snap = __penguinWorld.snap;
delete __penguinWorld.snap;
const transients = stopStrMonitor();
if (transients === null) return { lost: true };
const out = { transients };
if (snap) {
  try {
    const now = __penguinSimplified();
    if (now) {
      const diff = findChangedElements(snap, now);
      out.changed = diff.changed;
      if (diff.topChange) out.topChange = diff.topChange;
    }
  } catch (e) {}
}
return out;`,
].join("\n");

/** Stops a monitor an action started but could not finish (its target was never clicked). */
export const MONITOR_STOP_SCRIPT = [
  WORLD_STATE,
  STR_MONITOR,
  "stopStrMonitor();",
  "delete __penguinWorld.snap;",
  "return true;",
].join("\n");
