/**
 * Element refs: the short handles (`@12`) a scan gives each interactive or landmark element, so
 * click, type and wait can name an element without a selector.
 *
 * - The registry lives in the tab's isolated world (`globalThis.__penguinWorld.refs`, see
 *   driver.ts's evaluateLibrary): a WeakMap from element to ref and a map from ref to a WeakRef of
 *   the element. Nothing is written into the page, and the page cannot see either map.
 * - A ref is stable for as long as its element lives: a later scan that meets the same node gives
 *   it the same ref, however the page re-rendered around it. A ref is never given to another
 *   node — numbers only go up, and the server hands each scan the highest ref it has issued so far
 *   (`floor`), so a document that replaced the last one (whose world, and registry, went with it)
 *   continues above the old numbers instead of reusing them.
 * - A ref whose element was removed, or that came from another document, answers `ref_stale`:
 *   the agent scans again.
 *
 * JavaScript SOURCE STRINGS, for the reason simplify.ts gives; values travel as JSON.
 */

/**
 * `__penguinResolveRef(ref)`: the element a ref names, `{ el }`, or `{ error: 'ref_stale',
 * message }`. It is the ref lookup of the target library (target.ts), so every command that takes
 * a target takes a ref. An element counts as gone once it left its document, or its document left
 * the page (a frame that navigated or was removed).
 */
export const REF_RESOLVER = String.raw`function __penguinResolveRef(ref) {
  const world = globalThis.__penguinWorld;
  const registry = world && world.refs;
  const weak = registry && registry.byRef.get(Number(ref));
  const el = weak && weak.deref();
  if (!el || !el.isConnected || !el.ownerDocument || !el.ownerDocument.defaultView) {
    return { error: 'ref_stale', message: '@' + ref + ' no longer names an element on this page: it was removed, or the page navigated since the scan. Scan again for current refs.' };
  }
  return { el };
}`;

/**
 * Which elements get a ref, and the registry that gives it:
 *
 * - `__penguinInteractive(el)`: what a person clicks or types into — links, buttons, form fields,
 *   `summary`, editable regions, the ARIA widget roles, a positive `tabindex` or an `onclick`
 *   attribute, and the outermost element of a `cursor: pointer` region that sits inside no other
 *   control (the click handlers frameworks attach cannot be seen from here; the cursor can).
 * - `__penguinLandmark(el)`: what a scan can be narrowed to (`scan --within @N`) — the page's
 *   regions (a `header` or `footer` only when it is the page's, not an article's), forms,
 *   dialogs, menus and lists of options, tables and frames.
 * - `__penguinRefRegistry(floor)`: the registry, made on first use, its next number raised above
 *   `floor`; `__penguinRefFor(registry, el)`: the element's ref, given now if it has none.
 */
export const REF_LIBRARY = String.raw`const __PENGUIN_WIDGET_ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab',
  'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'combobox', 'textbox', 'searchbox',
  'slider', 'spinbutton', 'treeitem', 'gridcell']);
const __PENGUIN_LANDMARK_ROLES = new Set(['banner', 'navigation', 'main', 'search', 'contentinfo',
  'complementary', 'region', 'form', 'dialog', 'alertdialog', 'menu', 'menubar', 'listbox',
  'tablist', 'tabpanel', 'toolbar', 'tree', 'grid', 'table']);
const __PENGUIN_LANDMARK_TAGS = new Set(['NAV', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'FORM', 'DIALOG',
  'TABLE', 'IFRAME', 'FRAME']);
const __PENGUIN_CONTROL = 'a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';
function __penguinRoleOf(el) {
  const role = el.getAttribute('role');
  return role ? role.trim().split(/\s+/)[0].toLowerCase() : '';
}
function __penguinInteractive(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  if (tag === 'A' || tag === 'AREA') return el.hasAttribute('href');
  if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY') return true;
  if (tag === 'INPUT') return (el.getAttribute('type') || '').toLowerCase() !== 'hidden';
  if (__PENGUIN_WIDGET_ROLES.has(__penguinRoleOf(el))) return true;
  if (el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable)) return true;
  if (el.hasAttribute('onclick')) return true;
  const tabindex = el.getAttribute('tabindex');
  if (tabindex !== null && Number(tabindex) >= 0 && tag !== 'BODY' && tag !== 'HTML') return true;
  const view = el.ownerDocument && el.ownerDocument.defaultView;
  if (!view) return false;
  if (view.getComputedStyle(el).cursor !== 'pointer') return false;
  const parent = el.parentElement;
  if (parent && view.getComputedStyle(parent).cursor === 'pointer') return false;
  return !(parent && parent.closest(__PENGUIN_CONTROL));
}
function __penguinLandmark(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.tagName === 'HEADER' || el.tagName === 'FOOTER') {
    // An article's or a section's own header is not one of the page's regions.
    return !(el.parentElement && el.parentElement.closest('article, aside, main, nav, section'));
  }
  return __PENGUIN_LANDMARK_TAGS.has(el.tagName) || __PENGUIN_LANDMARK_ROLES.has(__penguinRoleOf(el)) || el.hasAttribute('popover');
}
function __penguinRefRegistry(floor) {
  const world = (globalThis.__penguinWorld ??= {});
  if (!world.refs) world.refs = { byNode: new WeakMap(), byRef: new Map(), next: 1 };
  const registry = world.refs;
  if (registry.next <= floor) registry.next = floor + 1;
  // Refs of elements the page has dropped and the collector took cannot come back: forget them.
  for (const [ref, weak] of registry.byRef) if (!weak.deref()) registry.byRef.delete(ref);
  return registry;
}
function __penguinRefFor(registry, el) {
  let ref = registry.byNode.get(el);
  if (ref === undefined) {
    ref = registry.next++;
    registry.byNode.set(el, ref);
  }
  if (!registry.byRef.has(ref)) registry.byRef.set(ref, new WeakRef(el));
  return ref;
}`;

/**
 * `__penguinMarkRefs(root, sourceOf, registry, textOnly, alsoRef)`: gives a ref to every element of
 * the simplified copy whose page element is interactive or a landmark, or that is in `alsoRef`
 * (the closed menus and dialogs the scan keeps, so `wait @N` can wait for one to open), and
 * writes it into the copy as
 * `[@N]` — as the element's first text (`<button>[@12]Search</button>`), or just before an element
 * that holds no text of its own (`[@13]<input …>`). In the text form a form field's ref goes into
 * the field's own marker instead (see optHTML's text branch), so the copy's elements carry their
 * refs on `refOf` for it. Answers `refOf`, the copy's element → its ref.
 */
export const MARK_REFS = String.raw`const __PENGUIN_REF_BEFORE = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IMG', 'IFRAME', 'FRAME', 'BR', 'HR']);
function __penguinMarkRefs(root, sourceOf, registry, textOnly, alsoRef) {
  const refOf = new WeakMap();
  const doc = root.ownerDocument;
  for (const clone of [root, ...root.querySelectorAll('*')]) {
    const source = sourceOf.get(clone);
    if (!source) continue;
    if (!(alsoRef && alsoRef.has(clone)) && !__penguinInteractive(source) && !__penguinLandmark(source)) continue;
    const ref = __penguinRefFor(registry, source);
    refOf.set(clone, ref);
    if (textOnly && (clone.tagName === 'INPUT' || clone.tagName === 'TEXTAREA' || clone.tagName === 'SELECT')) continue;
    const marker = doc.createTextNode('[@' + ref + ']');
    if (__PENGUIN_REF_BEFORE.has(clone.tagName) && clone.parentNode) clone.parentNode.insertBefore(marker, clone);
    else clone.insertBefore(marker, clone.firstChild);
  }
  return refOf;
}`;
