/**
 * Calls `save` when the page may be gone in a moment: its window or tab closes, the app quits, or
 * the page goes out of sight, after which one that is killed says nothing more. Returns the
 * function that ends it.
 *
 * For what is written with a delay. `save` comes twice for one leave, and also for a page that only
 * went behind another tab, so it must do nothing when nothing waits to be written.
 */
export function onPageLeave(save: () => void): () => void {
  const onVisibility = () => {
    if (document.visibilityState === "hidden") save();
  };
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    window.removeEventListener("pagehide", save);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
