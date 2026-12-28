/**
 * The page side of typing that the trusted input itself cannot do. The input is CDP (`Input.*`),
 * which the page cannot tell from a person's; finding and focusing the field is
 * page-scripts/actionability.ts. JavaScript SOURCE STRINGS, for the reason simplify.ts gives.
 */

/**
 * After text inserted at once (CDP insertText, which fires one input event and no key events):
 * input and change on the focused element, for controlled components that only take a value
 * from events (the SOP's note on CDP insertText). Text typed key by key needs none.
 */
export const DISPATCH_INPUT_EVENTS_SCRIPT = String.raw`const el = document.activeElement;
if (!el || el === document.body || el === document.documentElement) return false;
el.dispatchEvent(new Event('input', { bubbles: true }));
el.dispatchEvent(new Event('change', { bubbles: true }));
return true;`;
