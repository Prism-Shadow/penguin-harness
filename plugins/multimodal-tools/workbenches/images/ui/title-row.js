// What this page has on the top row of the app's window in place of its own header. The page says all
// of it, anew at each change, and hears what was pressed there. Where there is no such row (a dock, a
// phone, a tab of its own, an older app) nobody answers and the header stays: style.css puts it away
// only while the app marks this page with data-title-row.

/**
 * Says `row()` now and whenever something in `parts` changes or a dialog opens or closes. `press` is
 * called with the id of what was pressed, and with the choice taken from a list. Returns what says
 * the row anew after a change elsewhere.
 */
export function titleRow(parts, row, press = (id) => document.getElementById(id)?.click()) {
  let said = "";
  const say = () => {
    // The page is being taken down: it has nothing to say any more.
    if (!parts.every((part) => part.isConnected)) return;
    const disabled = document.querySelector("dialog:modal") !== null;
    const next = JSON.stringify({ ...row(), disabled });
    if (next === said) return;
    said = next;
    window.parent.postMessage(
      { type: "penguin:title-row", row: JSON.parse(next) },
      location.origin,
    );
  };
  const changes = new MutationObserver(say);
  for (const part of parts)
    changes.observe(part, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  for (const dialog of document.querySelectorAll("dialog"))
    changes.observe(dialog, { attributeFilter: ["open"] });
  window.addEventListener("message", ({ source, origin, data }) => {
    if (source !== window.parent || origin !== location.origin) return;
    if (data?.type !== "penguin:title-row-press") return;
    press(data.id, data.value);
    // Also where nothing came of it: the row may show a choice the page did not take.
    said = "";
    say();
  });
  say();
  return say;
}

/** A button of the page's as the row has it. */
export const pressable = (id, more) => {
  const button = document.getElementById(id);
  return { id, label: button.textContent.trim(), disabled: button.disabled, ...more };
};
