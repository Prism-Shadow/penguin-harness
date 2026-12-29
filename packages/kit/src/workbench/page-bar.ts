/**
 * The room of a page's own scroll bar, on a computer whose scroll bars take room. Under a dialog the
 * parts keep it free so that nothing moves, but a veil can't reach into it: page.css gives the room up
 * while a veil is there, and keeps the page's width by what is noted here.
 */
export function notePageBar(page: Document = document): () => void {
  const { documentElement: root } = page
  if (typeof ResizeObserver === "undefined") return () => {}
  // What the parts write on the root while they keep the room.
  const isKept = () => root.style.scrollbarGutter.startsWith("stable")
  // Seen only once they are done: they measure the page with and without its bar first.
  const lock = new MutationObserver(() => root.toggleAttribute("data-bar-room-kept", isKept()))
  lock.observe(root, { attributeFilter: ["style"] })
  const width = new ResizeObserver(() => {
    if (!isKept()) root.style.setProperty("--page-bar", `${window.innerWidth - root.clientWidth}px`)
  })
  width.observe(root)
  return () => {
    lock.disconnect()
    width.disconnect()
  }
}
