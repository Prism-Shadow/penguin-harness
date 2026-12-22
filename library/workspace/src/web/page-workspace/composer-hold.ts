/**
 * The composer through the first send. New chat's page gives way to the conversation it created,
 * and the two draw their composer in the same place; but the arriving page comes up from a lower
 * strength, and its composer with it, just where the person is looking. A picture of New chat's
 * composer stands there, at full strength, over both pages, and goes in the frame that the
 * conversation's own is ready to be seen.
 */
import { layer } from "@prismshadow/penguin-ui";
import { fadeOut } from "@prismshadow/penguin-kit";

/** The chat page's foot (ComposerFooter), by either of the names it is drawn under. */
const FOOT = ":is([data-slot=composer-footer], [data-slot=prompt-input-dock])";

/** For the page area: the arriving composer is not drawn under the picture that stands for it. */
export const HOLDING =
  "[&[data-composer-held]_[data-pane]_:is([data-slot=composer-footer],[data-slot=prompt-input-dock])]:opacity-0";

/** Skeletons, where a conversation's messages come from, the room left for what comes next. */
const LOADING =
  "[data-pane]:not([data-pane=right]) :is([data-slot=skeleton], [data-slot=history-loading], [data-slot=page-loading]):not([data-dock-content] *)";

/** A page that is neither loading nor drawing a composer for this long has none (it failed). */
const NONE_MS = 2000;

/** Whether the conversation in `area` is still loading. What its dock loads is not waited for. */
export function isLoading(area: HTMLElement): boolean {
  return [...area.querySelectorAll(LOADING)].some((part) => part.checkVisibility());
}

/** The composer on screen in `area`, once it can take over: drawn, its page done fading in. */
function arrived(area: HTMLElement): boolean {
  const foot = area.querySelector<HTMLElement>(`[data-pane] ${FOOT}`);
  if (!foot?.checkVisibility()) return false;
  return !foot.closest("[data-pane]")?.getAnimations().length;
}

/**
 * Holds the composer of the draft page `draftId` in place in `area` until the page on screen has
 * drawn its own. Call it in the commit that makes the change; the returned function lets go early
 * (another page took over), and the picture fades out.
 */
export function holdComposer(area: HTMLElement, draftId: string): () => void {
  const page = [...area.querySelectorAll<HTMLElement>("[data-workspace-page]")].find(
    (slot) => slot.dataset.workspacePage === draftId,
  );
  const foot = page?.querySelector<HTMLElement>(FOOT);
  if (!foot) return () => {};
  const still = foot.cloneNode(true) as HTMLElement;
  // What a copy leaves behind: the text typed since the box was first drawn.
  const boxes = still.querySelectorAll("textarea");
  foot.querySelectorAll("textarea").forEach((box, i) => (boxes[i]!.value = box.value));
  for (const el of [still, ...still.querySelectorAll("[id]")]) el.removeAttribute("id");
  still.inert = true;
  still.setAttribute("aria-hidden", "true");
  still.className += " [&_*]:transition-none!";
  const [box, origin] = [foot.getBoundingClientRect(), area.getBoundingClientRect()];
  Object.assign(still.style, {
    position: "absolute",
    left: `${box.left - origin.left}px`,
    top: `${box.top - origin.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    // The foot's own (it reaches up under the messages) would move the picture off that place.
    margin: "0",
    zIndex: String(layer("raised")),
    pointerEvents: "none",
  });
  area.append(still);
  area.dataset.composerHeld = "";

  let frame = 0;
  let held = true;
  const release = (handedOver: boolean) => {
    if (!held) return;
    held = false;
    cancelAnimationFrame(frame);
    delete area.dataset.composerHeld;
    const fading = handedOver ? undefined : fadeOut(still, "effects-through");
    if (!fading) return still.remove();
    void fading.finished.finally(() => still.remove());
  };
  let loading = performance.now();
  const check = () => {
    if (isLoading(area)) loading = performance.now();
    if (arrived(area)) release(true);
    else if (performance.now() - loading > NONE_MS) release(false);
    else frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => release(false);
}
