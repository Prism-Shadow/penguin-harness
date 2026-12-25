/**
 * The room a page's own scroll bar takes, on a computer whose scroll bars take room.
 *
 * Under a dialog a page doesn't scroll, and the parts would keep the bar's room free so that nothing
 * moves. But a veil can't reach into that room: a strip as bright as the page would stay beside the
 * dimmed page. So page.css gives the room up while a veil is there, and keeps the page's width by
 * what is noted here.
 */
export function notePageBar(page: Document = document): () => void {
  const { documentElement: root } = page
  if (typeof ResizeObserver === "undefined") return () => {}
  const width = new ResizeObserver(() => {
    // Under a veil the bar is gone and the page as wide as before: what was noted holds.
    if (getComputedStyle(root).overflowY === "hidden") return
    const bar = window.innerWidth - root.clientWidth
    root.toggleAttribute("data-page-bar", bar > 0)
    root.style.setProperty("--page-bar", `${bar}px`)
  })
  width.observe(root)
  return () => width.disconnect()
}
