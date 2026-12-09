/**
 * How much of the page a scan reads, and what it keeps that GenericAgent's copy drops:
 *
 * - The viewport (the default): the simplified copy keeps the elements whose box meets the
 *   viewport; a subtree wholly above or below it goes, and the interactive elements in it are
 *   counted, so the reader learns there is more and where (`offscreen: { above, below }`). An
 *   element of no size (a `display: contents` wrapper, a closed menu) is judged by its children.
 *   Horizontally the copy is not cut: off-canvas navigation and carousels stay.
 * - A subtree (`scan --within`): the copy starts at that element instead of `body`, whole; an
 *   element that is not rendered itself (a closed menu) is copied with everything in it.
 * - Closed menus and dialogs: GenericAgent's copy drops whatever is not visible, so a menu that
 *   opens on click was simply absent. A scan keeps each one — a `dialog`, a `[popover]`, a menu,
 *   listbox or dialog role, or a dropdown-like class holding controls — as a single element marked
 *   `hidden` whose text names it and its first items (`<ul role="menu" hidden>Profile | Settings |
 *   Sign out</ul>`), at most `OPENABLE_LIMIT` of them. Opened, it reads like the rest of the page.
 *
 * JavaScript SOURCE STRINGS, for the reason simplify.ts gives. They need the target library
 * (`__penguinFrameOffset`, `__penguinLabelOf`) and the refs library (`__penguinInteractive`).
 */

/** The most closed menus and dialogs one scan keeps. */
const OPENABLE_LIMIT = 40;

export const SCAN_SCOPE_LIBRARY = String.raw`const __PENGUIN_OPENABLE_ROLES = new Set(['menu', 'menubar', 'listbox', 'dialog', 'alertdialog']);
const __PENGUIN_OPENABLE_CLASS = /(^|[\s_-])(dropdown|submenu|menu|popover|popup|modal|dialog|flyout|drawer)($|[\s_-])/i;
const __PENGUIN_ITEMS = 'a[href], button, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="tab"], option, input:not([type="hidden"]), select, textarea';
function __penguinRendered(el) {
  if (el.getClientRects().length === 0) return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return style.visibility !== 'hidden' && parseFloat(style.opacity) > 0;
}
function __penguinOpenable(el) {
  if (el.nodeType !== 1) return false;
  if (el.tagName === 'DIALOG' || el.hasAttribute('popover')) return true;
  const role = el.getAttribute('role');
  if (role && __PENGUIN_OPENABLE_ROLES.has(role.trim().split(/\s+/)[0].toLowerCase())) return true;
  const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '');
  return __PENGUIN_OPENABLE_CLASS.test(cls) && el.querySelector(__PENGUIN_ITEMS) !== null;
}
// What a closed menu or dialog says about itself: its name, then its first items.
function __penguinOpenableText(el) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const heading = el.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"], legend');
  const name = clean(el.getAttribute('aria-label') || el.getAttribute('title') || (heading && heading.textContent));
  const items = [];
  let total = 0;
  for (const item of el.querySelectorAll(__PENGUIN_ITEMS)) {
    const label = clean(item.textContent || item.getAttribute('aria-label') || item.getAttribute('placeholder') || item.getAttribute('name') || item.getAttribute('value')).slice(0, 40);
    if (!label) continue;
    total++;
    if (items.length < 8) items.push(label);
  }
  let list = items.join(' | ');
  if (total > items.length) list += ' | +' + (total - items.length) + ' more';
  const text = name && list ? name + ': ' + list : (name || list || clean(el.textContent).slice(0, 80));
  return text.length > 200 ? text.slice(0, 199) + '…' : text;
}
// optHTML's openable hook: the copy of a closed menu or dialog, or null to copy the node as usual.
function __penguinOpenableCopy(source, inert, state) {
  if (state.left <= 0 || !__penguinOpenable(source) || __penguinRendered(source)) return null;
  const text = __penguinOpenableText(source);
  if (!text) return null;
  state.left--;
  const copy = inert.importNode(source, false);
  copy.setAttribute('hidden', '');
  copy.textContent = text;
  state.copies.add(copy);
  return copy;
}
function __penguinOpenableState() {
  return { left: ${OPENABLE_LIMIT}, copies: new WeakSet() };
}
// The viewport cut: removes the copy's subtrees wholly above or below the viewport, counting the
// interactive elements they held into view.above and view.below.
function __penguinCropToViewport(root, sourceOf, rectOf, view) {
  const height = window.innerHeight;
  const offsets = new Map();
  const offsetOf = (doc) => {
    let offset = offsets.get(doc);
    if (!offset) { offset = doc === document ? { x: 0, y: 0 } : __penguinFrameOffset(doc); offsets.set(doc, offset); }
    return offset;
  };
  const interactive = (clone) => {
    let n = 0;
    for (const el of [clone, ...clone.querySelectorAll('*')]) {
      const source = sourceOf.get(el);
      if (source && __penguinInteractive(source)) n++;
    }
    return n;
  };
  // A cut element takes the blank text before it along, so no run of empty lines is left.
  const cut = (child) => {
    const prev = child.previousSibling;
    if (prev && prev.nodeType === 3 && !prev.data.trim()) prev.remove();
    child.remove();
  };
  const visit = (node) => {
    for (const child of Array.from(node.children)) {
      const source = sourceOf.get(child);
      const rect = source && rectOf.get(child);
      if (!rect || (rect.width === 0 && rect.height === 0)) { visit(child); continue; }
      const dy = offsetOf(source.ownerDocument).y;
      if (rect.bottom + dy <= 0) { view.above += interactive(child); cut(child); }
      else if (rect.top + dy >= height) { view.below += interactive(child); cut(child); }
      else visit(child);
    }
  };
  visit(root);
}`;
