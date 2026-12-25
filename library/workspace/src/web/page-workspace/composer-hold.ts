/**
 * The composer through the first send. New chat's page gives way to the conversation it created,
 * and the two draw their composer in the same place; but the arriving page comes up from a lower
 * strength, and its composer with it, just where the person is looking. A picture of New chat's
 * composer stands there, at full strength, over both pages, and goes in the frame that the
 * conversation's own is ready to be seen.
 */
import { layer } from "@prismshadow/penguin-kit/themes";
import { fadeOut } from "@prismshadow/penguin-kit";

/** The chat page's foot (ComposerFooter), by either of the names it is drawn under. */
const FOOT = ":is([data-slot=composer-footer], [data-slot=prompt-input-dock])";

/**
 * For the page area: the arriving composer is not drawn under the picture that stands for it. The
 * page is named by a mark it always has: `data-pane` changes with every change of page, and the
 * browser then styles everything in the page again that has a `data-slot`, whatever its value.
 */
export const HOLDING =
  // ui-allow hand-reach: set by hand for a few frames, over whichever page arrives
  "[&[data-composer-held]_[data-workspace-page]_:is([data-slot=composer-footer],[data-slot=prompt-input-dock])]:opacity-0";

/**
 * What stands where a conversation's messages will be: skeletons, or where they come from, while
 * they have to be fetched; an empty room while they are in memory and only have to be drawn.
 */
const FETCHING = ["skeleton", "history-loading"];
const DRAWING = ["page-loading"];

/** A page that is neither loading nor drawing a composer for this long has none (it failed). */
const NONE_MS = 2000;

/** Whether the conversation in `area` shows one of `parts`. What its dock loads is not counted. */
function shows(area: HTMLElement, parts: readonly string[]): boolean {
  const slots = parts.map((part) => `[data-slot=${part}]`).join();
  return [
    ...area.querySelectorAll(
      `[data-pane]:not([data-pane=right]) :is(${slots}):not([data-dock-content] *)`,
    ),
  ].some((part) => part.checkVisibility());
}

/** Whether the conversation in `area` has its messages in memory and is about to draw them. */
export const isDrawing = (area: HTMLElement): boolean => shows(area, DRAWING);

/** Whether the conversation in `area` is still loading. */
const isLoading = (area: HTMLElement): boolean => shows(area, [...FETCHING, ...DRAWING]);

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
  // ui-allow hand-reach, hand-forced: a copy of the page for a few frames: nothing in it may move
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
