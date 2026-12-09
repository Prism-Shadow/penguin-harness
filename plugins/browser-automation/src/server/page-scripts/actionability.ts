/**
 * The page side of actionability: whether the element a target names can take a click now, and
 * where. One script waits in the page until the element is attached, visible, enabled, in view
 * and still across two frames, picks the landing point inside its visible part, and checks with a
 * hit test that the point really reaches it (or a label for it, or the control it sits in). A
 * second script repeats the hit test right before the press, after the pointer has moved, which
 * catches what the hover itself opened over the element.
 *
 * While the page keeps changing, a failing check is retried; once the page has been idle (no DOM
 * change, loaded) for `idleMs`, the failure is the answer, so a missing element on a settled page
 * fails fast instead of running out the clock. An element outside the viewport is answered with a
 * wheel plan: a point over its nearest scrolling container and the scroll that centres it, for the
 * server to send as wheel input (actionability.ts). Answers are data, never throws:
 * `{ ok: true, … }`, `{ scroll: … }`, `{ moved: true }` or `{ error, … }`.
 *
 * JavaScript SOURCE STRINGS, for the reason simplify.ts gives; values travel as JSON.
 */
import { targetLibrary, targetLiteral } from "./target.js";
import type { PageTarget } from "./target.js";

const LIBRARY = String.raw`function __penguinParentOf(node) {
  if (node.parentNode && node.parentNode.nodeType === 11 && node.parentNode.host) return node.parentNode.host;
  if (node.parentElement) return node.parentElement;
  if (node.parentNode && node.parentNode.nodeType === 9) {
    const win = node.parentNode.defaultView;
    return win && win.frameElement ? win.frameElement : null;
  }
  return null;
}
function __penguinContains(ancestor, node) {
  for (let n = node; n; n = __penguinParentOf(n)) if (n === ancestor) return true;
  return false;
}
function __penguinClip(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width), bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, r - x), height: Math.max(0, bottom - y) };
}
function __penguinTopRect(el) {
  const rect = el.getBoundingClientRect();
  const off = __penguinFrameOffset(el.ownerDocument);
  return { x: rect.left + off.x, y: rect.top + off.y, width: rect.width, height: rect.height };
}
function __penguinViewportOf(doc) {
  const win = doc.defaultView;
  const off = __penguinFrameOffset(doc);
  const root = doc.documentElement;
  return { x: off.x, y: off.y, width: root.clientWidth || win.innerWidth, height: root.clientHeight || win.innerHeight };
}
function __penguinScrollsY(el) {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
}
function __penguinScrollsX(el) {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1;
}
function __penguinClips(el) {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return style.overflowX !== 'visible' || style.overflowY !== 'visible';
}
function __penguinClientRect(el) {
  const rect = __penguinTopRect(el);
  return { x: rect.x + el.clientLeft, y: rect.y + el.clientTop, width: el.clientWidth, height: el.clientHeight };
}
// The part of the element's box a person can see: inside the top viewport, every frame around it
// and every clipping container above it.
function __penguinVisibleRect(el, box) {
  let vis = __penguinClip(box, __penguinViewportOf(document));
  for (let n = __penguinParentOf(el); n && vis.width > 0 && vis.height > 0; n = __penguinParentOf(n)) {
    if (n.tagName === 'IFRAME' || n.tagName === 'FRAME') {
      const sub = __penguinSubDocument(n);
      if (sub) vis = __penguinClip(vis, __penguinViewportOf(sub));
    } else if (n !== n.ownerDocument.documentElement && n !== n.ownerDocument.body && __penguinClips(n)) {
      vis = __penguinClip(vis, __penguinClientRect(n));
    } else if (n === n.ownerDocument.documentElement) {
      vis = __penguinClip(vis, __penguinViewportOf(n.ownerDocument));
    }
  }
  return vis;
}
function __penguinDisabled(el) {
  try {
    if (el.matches(':disabled')) return true;
  } catch (e) {}
  const aria = el.closest && el.closest('[aria-disabled="true"]');
  return !!aria;
}
function __penguinShown(el, box) {
  if (box.width < 1 || box.height < 1) return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}
// Enough of the element is in view to act on: half of it, or a 24 px square of it.
function __penguinInView(box, vis) {
  if (vis.width < 1 || vis.height < 1) return false;
  if (vis.width >= Math.min(box.width, 24) - 0.5 && vis.height >= Math.min(box.height, 24) - 0.5) {
    return vis.width * vis.height >= box.width * box.height * 0.5 || (vis.width >= 24 && vis.height >= 24);
  }
  return false;
}
function __penguinScrollerAt(x, y, wantY, wantX) {
  const hit = __penguinDeepHit(x, y);
  for (let n = hit; n; n = __penguinParentOf(n)) {
    if (n.nodeType !== 1) continue;
    const doc = n.ownerDocument;
    if (n === doc.documentElement || n === doc.body) {
      const se = doc.scrollingElement || doc.documentElement;
      if ((wantY && se.scrollHeight > se.clientHeight + 1) || (wantX && se.scrollWidth > se.clientWidth + 1)) return se;
      continue;
    }
    if ((wantY && __penguinScrollsY(n)) || (wantX && __penguinScrollsX(n))) return n;
  }
  return null;
}
// Where a wheel would bring the element to the middle of its nearest scrolling container: a point
// over that container (one the wheel really reaches; where the pointer already is, \`from\`, when
// it is one) and the deltas, clamped to how far it scrolls.
function __penguinScrollPlan(el, box, from) {
  const cy = box.y + box.height / 2, cx = box.x + box.width / 2;
  for (let n = __penguinParentOf(el); n; n = __penguinParentOf(n)) {
    if (n.nodeType !== 1) continue;
    const doc = n.ownerDocument;
    const isRoot = n === doc.documentElement;
    if (!isRoot && n === doc.body) continue;
    const scroller = isRoot ? (doc.scrollingElement || doc.documentElement) : n;
    const canY = isRoot ? scroller.scrollHeight > scroller.clientHeight + 1 : __penguinScrollsY(n);
    const canX = isRoot ? scroller.scrollWidth > scroller.clientWidth + 1 : __penguinScrollsX(n);
    if (!canY && !canX) continue;
    const area = isRoot ? __penguinViewportOf(doc) : __penguinClientRect(n);
    let dy = 0, dx = 0;
    if (canY && (box.y < area.y || box.y + box.height > area.y + area.height)) dy = cy - (area.y + area.height / 2);
    if (canX && (box.x < area.x || box.x + box.width > area.x + area.width)) dx = cx - (area.x + area.width / 2);
    if (dy > 0) dy = Math.min(dy, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
    if (dy < 0) dy = Math.max(dy, -scroller.scrollTop);
    if (dx > 0) dx = Math.min(dx, scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft);
    if (dx < 0) dx = Math.max(dx, -scroller.scrollLeft);
    if (Math.abs(dy) < 1 && Math.abs(dx) < 1) continue;
    const seen = __penguinVisibleRect(n, area);
    if (seen.width < 4 || seen.height < 4) continue;
    const points = [[0.5, 0.5], [0.5, 0.25], [0.5, 0.75], [0.25, 0.5], [0.75, 0.5]].map(([fx, fy]) => ({ x: Math.round(seen.x + seen.width * fx), y: Math.round(seen.y + seen.height * fy) }));
    if (from && from.x >= seen.x && from.x < seen.x + seen.width && from.y >= seen.y && from.y < seen.y + seen.height) points.unshift(from);
    for (const { x, y } of points) {
      if (__penguinScrollerAt(x, y, dy !== 0, dx !== 0) === scroller) return { x, y, dx: Math.round(dx), dy: Math.round(dy) };
    }
    return null;
  }
  return null;
}
function __penguinHitRelation(el, hit) {
  if (!hit) return null;
  if (hit === el || __penguinContains(el, hit)) return 'target';
  const label = hit.closest && hit.closest('label');
  if (label && (label.control === el || __penguinContains(label, el))) return 'label';
  if (__penguinContains(hit, el) && hit.matches && hit.matches('a,button,label,summary,select,option,[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[role=checkbox],[role=radio],[role=switch],[onclick],[tabindex]')) return 'control';
  return null;
}
function __penguinMeasure(target) {
  const found = __penguinResolveTarget(target);
  if (found.error) return { retry: found.error === 'target_missing', failure: { error: found.error, message: found.message } };
  const el = found.el;
  const box = __penguinTopRect(el);
  const label = { tag: el.tagName.toLowerCase(), text: __penguinLabelOf(el) };
  if (!el.isConnected) return { retry: true, failure: { error: 'target_missing', message: 'The element left the page.' } };
  if (!__penguinShown(el, box)) return { retry: true, failure: { error: 'target_hidden', element: __penguinDescribe(el) } };
  if (__penguinDisabled(el)) return { retry: true, failure: { error: 'target_disabled', element: __penguinDescribe(el) } };
  return { el, box, label, vis: __penguinVisibleRect(el, box) };
}
function __penguinWatchPage() {
  const state = { last: performance.now(), observers: [] };
  const note = (records) => {
    for (const r of records) {
      if (r.type !== 'attributes' || r.attributeName !== 'style') { state.last = performance.now(); return; }
    }
  };
  const watch = (root) => {
    const observer = new MutationObserver(note);
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    state.observers.push(observer);
  };
  watch(document);
  state.deep = () => {
    if (state.deepDone) return;
    state.deepDone = true;
    for (const scope of __penguinScopes(document)) if (scope !== document) watch(scope);
  };
  state.stop = () => { for (const o of state.observers) o.disconnect(); };
  return state;
}
const __penguinFrames = () => new Promise((resolve) => {
  let done = false;
  const finish = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => requestAnimationFrame(finish));
  setTimeout(finish, 100);
});
const __penguinSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));`;

/** Options of the locate script: the landing fractions and the waits. */
export interface LocateOptions {
  /** Where in the visible part of the element the point falls, as fractions of its width and height. */
  u: number;
  v: number;
  /** The longest the script waits for the element. */
  timeoutMs: number;
  /** How long the page must be idle before a failing check is the answer. */
  idleMs: number;
  /** Where the pointer is, when known: a wheel goes from there when it reaches the right scroller. */
  from?: { x: number; y: number };
}

/**
 * Waits for the target to be actionable and answers `{ ok, point, box, tag, text, viewport }`, or
 * `{ scroll: { x, y, dx, dy } | null, box }` when it must be scrolled into view first (null: no
 * wheel reaches it), or `{ error, message?, element?, covering?, point? }`.
 */
export function locateScript(target: PageTarget, opts: LocateOptions): string {
  return `${targetLibrary()}
${LIBRARY}
const target = ${targetLiteral(target)};
const opts = ${JSON.stringify(opts)};
const start = performance.now();
const watch = __penguinWatchPage();
const idle = () => document.readyState === 'complete' && performance.now() - watch.last >= opts.idleMs;
const late = () => performance.now() - start >= opts.timeoutMs;
const viewport = { width: window.innerWidth, height: window.innerHeight };
try {
  for (;;) {
    const m = __penguinMeasure(target);
    let failure = null;
    if (m.failure) {
      if (!m.retry) return m.failure;
      watch.deep();
      failure = m.failure;
    } else if (!__penguinInView(m.box, m.vis)) {
      return { scroll: __penguinScrollPlan(m.el, m.box, opts.from), box: m.box, viewport };
    } else {
      await __penguinFrames();
      const again = __penguinMeasure(target);
      if (again.failure) { failure = again.failure; }
      else if (Math.abs(again.box.x - m.box.x) > 0.5 || Math.abs(again.box.y - m.box.y) > 0.5 ||
               Math.abs(again.box.width - m.box.width) > 0.5 || Math.abs(again.box.height - m.box.height) > 0.5) {
        failure = { error: 'target_unstable', element: __penguinDescribe(again.el) };
        watch.last = performance.now();
      } else {
        const vis = again.vis;
        const points = [
          { x: vis.x + vis.width * opts.u, y: vis.y + vis.height * opts.v },
          { x: vis.x + vis.width / 2, y: vis.y + vis.height / 2 },
        ].map((p) => ({ x: Math.round(Math.min(vis.x + vis.width - 1, Math.max(vis.x, p.x))), y: Math.round(Math.min(vis.y + vis.height - 1, Math.max(vis.y, p.y))) }));
        let covering = null;
        for (const point of points) {
          const hit = __penguinDeepHit(point.x, point.y);
          const relation = __penguinHitRelation(again.el, hit);
          if (relation) {
            const shown = relation === 'target' ? again.el : hit;
            return { ok: true, point, box: again.box, viewport, tag: shown.tagName.toLowerCase(), text: __penguinLabelOf(shown) };
          }
          if (!covering) covering = { covering: __penguinDescribe(hit), point };
        }
        failure = { error: 'target_covered', element: __penguinDescribe(again.el), ...covering };
      }
    }
    if (idle() || late()) return failure;
    await __penguinSleep(50);
  }
} finally {
  watch.stop();
}`;
}

/**
 * Right before the press: the hit test again at `point`. `{ ok, tag, text }` (the element the
 * press reaches, the target itself when the point is inside it), `{ moved: true }` when the
 * element no longer covers the point, or `{ error, … }`.
 */
export function hitCheckScript(target: PageTarget, point: { x: number; y: number }): string {
  return `${targetLibrary()}
${LIBRARY}
const point = ${JSON.stringify(point)};
const m = __penguinMeasure(${targetLiteral(target)});
if (m.failure) return m.failure;
const b = m.box;
if (point.x < b.x - 1 || point.x > b.x + b.width + 1 || point.y < b.y - 1 || point.y > b.y + b.height + 1) return { moved: true };
const hit = __penguinDeepHit(point.x, point.y);
const relation = __penguinHitRelation(m.el, hit);
if (!relation) return { error: 'target_covered', element: __penguinDescribe(m.el), covering: __penguinDescribe(hit), point };
const shown = relation === 'target' ? m.el : hit;
return { ok: true, tag: shown.tagName.toLowerCase(), text: __penguinLabelOf(shown) };`;
}

/** What is at a viewport point, for a click by coordinates: `{ tag?, text?, viewport }`. */
export function pointScript(point: { x: number; y: number }): string {
  return `${targetLibrary()}
const hit = __penguinDeepHit(${JSON.stringify(point.x)}, ${JSON.stringify(point.y)});
const viewport = { width: window.innerWidth, height: window.innerHeight };
return hit ? { tag: hit.tagName.toLowerCase(), text: __penguinLabelOf(hit), viewport } : { viewport };`;
}

/** The fallback when no wheel reaches the element: the browser scrolls it to the middle itself. */
export function scrollIntoViewScript(target: PageTarget): string {
  return `${targetLibrary()}
const found = __penguinResolveTarget(${targetLiteral(target)});
if (found.error) return found;
found.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
return true;`;
}

/**
 * Before typing: waits (as the locate script does) for the target to be attached, visible and
 * enabled, scrolls it into view, focuses it and selects what it holds, so the text replaces it.
 * Answers `{ ok, tag, before, secret }` (`before`: what the field held; `secret`: a password
 * field, whose value is never reported), or `{ error, … }`.
 */
export function focusTargetScript(
  target: PageTarget,
  opts: { timeoutMs: number; idleMs: number },
): string {
  return `${targetLibrary()}
${LIBRARY}
${FIELD_VALUE}
const target = ${targetLiteral(target)};
const opts = ${JSON.stringify(opts)};
const start = performance.now();
const watch = __penguinWatchPage();
try {
  for (;;) {
    const m = __penguinMeasure(target);
    if (!m.failure) {
      const el = m.el;
      if (!__penguinInView(m.box, m.vis)) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      el.focus();
      const active = __penguinActiveElement();
      if (active !== el && !__penguinContains(el, active)) return { error: 'target_not_editable', element: __penguinDescribe(el) };
      const field = __penguinFieldOf(el);
      const before = __penguinFieldValue(field);
      if (typeof field.select === 'function' && /^(INPUT|TEXTAREA)$/.test(field.tagName)) field.select();
      else if (field.isContentEditable) {
        const range = field.ownerDocument.createRange();
        range.selectNodeContents(field);
        const selection = field.ownerDocument.defaultView.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
      return { ok: true, tag: el.tagName.toLowerCase(), before, secret: __penguinSecret(field) };
    }
    if (!m.retry) return m.failure;
    watch.deep();
    if ((document.readyState === 'complete' && performance.now() - watch.last >= opts.idleMs) || performance.now() - start >= opts.timeoutMs) return m.failure;
    await __penguinSleep(50);
  }
} finally {
  watch.stop();
}`;
}

/** The field-reading helpers: the deep active element, the editable field of an element, its value. */
const FIELD_VALUE = String.raw`function __penguinActiveElement() {
  let active = document.activeElement;
  for (let depth = 0; active && depth < 16; depth++) {
    if (active.shadowRoot && active.shadowRoot.activeElement) { active = active.shadowRoot.activeElement; continue; }
    const sub = __penguinSubDocument(active);
    if (sub && sub.activeElement && sub.activeElement !== sub.body) { active = sub.activeElement; continue; }
    break;
  }
  return active;
}
function __penguinFieldOf(el) {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return el;
  const active = __penguinActiveElement();
  return active && active !== document.body ? active : el;
}
function __penguinFieldValue(el) {
  if (!el) return '';
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return String(el.value);
  if (el.isContentEditable) return String(el.innerText || '').replace(/ /g, ' ').replace(/\n$/, '');
  return String(el.textContent || '');
}
function __penguinSecret(el) {
  return !!el && el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'password';
}`;

/**
 * After typing: what the field holds now. The target's field when there is one, else the element
 * that has focus. `{ value, secret }`, or `{}` when there is no field.
 */
export function fieldValueScript(target: PageTarget | undefined): string {
  return `${targetLibrary()}
${LIBRARY}
${FIELD_VALUE}
const target = ${target === undefined ? "null" : targetLiteral(target)};
let field = null;
if (target) {
  const found = __penguinResolveTarget(target);
  if (!found.error) field = __penguinFieldOf(found.el);
} else {
  const active = __penguinActiveElement();
  if (active && active !== document.body && active !== document.documentElement) field = active;
}
if (!field) return {};
return { value: __penguinFieldValue(field), secret: __penguinSecret(field) };`;
}
