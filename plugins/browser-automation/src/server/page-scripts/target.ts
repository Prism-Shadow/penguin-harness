/**
 * The page side of target resolution: finding the element an action names. Every action that
 * takes a target (click, type, wait) runs `__penguinResolveTarget` in the page, so a selector
 * means the same thing everywhere:
 *
 * - A CSS selector with an index: the matches in the top document first, in document order, then
 *   the matches inside open shadow roots and same-origin frames, in the order a walk of the tree
 *   meets them. A page without shadow roots or frames gets exactly `querySelectorAll(sel)[index]`.
 * - An element ref (`@12`): looked up by `__penguinResolveRef`, which the scan's ref registry
 *   defines; until it does, a ref resolves to the `ref_unsupported` error.
 * - A viewport point: the element under it, through same-origin frames and open shadow roots.
 *
 * A resolution answers `{ el, doc }` or `{ error, message }`, never throws, so the server can tell
 * a missing element from a broken script. Coordinates are top-level viewport CSS pixels, the ones
 * CDP's mouse events take: an element in a frame is offset by the frames around it.
 *
 * JavaScript SOURCE STRINGS, for the reason simplify.ts gives; values travel as JSON.
 */

/** The text an element is reported by: what a person would read on it, short. */
export const LABEL_OF = String.raw`function __penguinLabelOf(el) {
  if (!el || el.nodeType !== 1) return '';
  const text = el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || '';
  return String(text).replace(/\s+/g, ' ').trim().slice(0, 80);
}`;

/** `tag#id.class.class "text"`: an element as an error names it (the cover over a target). */
const DESCRIBE = String.raw`function __penguinDescribe(el) {
  if (!el || el.nodeType !== 1) return 'nothing';
  const tag = el.tagName.toLowerCase();
  const id = el.id ? '#' + el.id : '';
  const classes = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
  const text = __penguinLabelOf(el).slice(0, 40);
  return tag + id + (classes.length ? '.' + classes.join('.') : '') + (text ? ' "' + text + '"' : '');
}`;

/**
 * The element refs' lookup: `{ el }`, or `{ error, message }`. The scan's ref registry replaces
 * this definition (refs.ts); this one answers that refs are not available yet.
 */
export const REF_RESOLVER_PLACEHOLDER = String.raw`function __penguinResolveRef(ref) {
  return { error: 'ref_unsupported', message: 'Element refs (@' + ref + ') are not available in this version; use a CSS selector or --at x,y.' };
}`;

const RESOLVE = String.raw`function __penguinSubDocument(el) {
  if (el.tagName !== 'IFRAME' && el.tagName !== 'FRAME') return null;
  try {
    const doc = el.contentDocument;
    return doc && doc.documentElement ? doc : null;
  } catch (e) {
    return null;
  }
}
function __penguinScopes(doc) {
  const out = [];
  const visit = (root) => {
    out.push(root);
    const walker = (root.ownerDocument || root).createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.shadowRoot) visit(node.shadowRoot);
      const sub = __penguinSubDocument(node);
      if (sub) visit(sub);
    }
  };
  visit(doc);
  return out;
}
function __penguinQueryDeep(selector, index) {
  const top = document.querySelectorAll(selector);
  if (index < top.length) return { el: top[index], count: top.length };
  const found = [];
  for (const scope of __penguinScopes(document)) {
    for (const el of scope.querySelectorAll(selector)) {
      found.push(el);
      if (found.length > index) return { el: found[index], count: found.length };
    }
  }
  return { el: null, count: found.length };
}
function __penguinFrameOffset(doc) {
  let x = 0, y = 0;
  let win = doc.defaultView;
  while (win && win.frameElement) {
    const frame = win.frameElement;
    const rect = frame.getBoundingClientRect();
    const style = frame.ownerDocument.defaultView.getComputedStyle(frame);
    x += rect.left + frame.clientLeft + (parseFloat(style.paddingLeft) || 0);
    y += rect.top + frame.clientTop + (parseFloat(style.paddingTop) || 0);
    win = frame.ownerDocument.defaultView;
  }
  return { x, y };
}
function __penguinDeepHit(x, y) {
  let doc = document, ox = 0, oy = 0, hit = null;
  for (let depth = 0; depth < 16; depth++) {
    let el = doc.elementFromPoint(x - ox, y - oy);
    while (el && el.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x - ox, y - oy);
      if (!inner || inner === el) break;
      el = inner;
    }
    if (!el) return hit;
    hit = el;
    const sub = __penguinSubDocument(el);
    if (!sub) return hit;
    const rect = el.getBoundingClientRect();
    const style = doc.defaultView.getComputedStyle(el);
    ox += rect.left + el.clientLeft + (parseFloat(style.paddingLeft) || 0);
    oy += rect.top + el.clientTop + (parseFloat(style.paddingTop) || 0);
    doc = sub;
  }
  return hit;
}
function __penguinResolveTarget(target) {
  if (target.ref !== undefined) {
    const found = __penguinResolveRef(String(target.ref));
    if (found.error) return found;
    return { el: found.el, doc: found.el.ownerDocument };
  }
  if (target.x !== undefined) {
    const el = __penguinDeepHit(target.x, target.y);
    if (!el) return { error: 'target_missing', message: 'Nothing is at ' + target.x + ',' + target.y + ' in the viewport.' };
    return { el, doc: el.ownerDocument };
  }
  const sel = String(target.selector);
  const index = target.index || 0;
  let found;
  try {
    found = __penguinQueryDeep(sel, index);
  } catch (e) {
    return { error: 'invalid_selector', message: sel + ' is not a valid CSS selector.' };
  }
  if (!found.el) {
    return found.count === 0
      ? { error: 'target_missing', message: 'No element matches ' + sel + '.' }
      : { error: 'target_missing', message: found.count + ' elements match ' + sel + '; there is no index ' + index + '.' };
  }
  return { el: found.el, doc: found.el.ownerDocument };
}`;

/**
 * The resolution library: `__penguinResolveTarget(target)`, `__penguinDeepHit(x, y)`,
 * `__penguinFrameOffset(doc)`, `__penguinLabelOf(el)`, `__penguinDescribe(el)`. `refResolver`
 * is the source of `__penguinResolveRef`; the placeholder by default.
 */
export function targetLibrary(refResolver: string = REF_RESOLVER_PLACEHOLDER): string {
  return [LABEL_OF, DESCRIBE, refResolver, RESOLVE].join("\n");
}

/** The JSON form of a target the page scripts take. */
export type PageTarget =
  { selector: string; index?: number } | { ref: string } | { x: number; y: number };

/** A target as a JavaScript literal for a page script. */
export function targetLiteral(target: PageTarget): string {
  return JSON.stringify(target);
}
