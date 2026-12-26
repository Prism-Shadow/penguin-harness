/** Runs `then` once the element is off the screen: at once when it is. Returns how to give up. */
export function whenOffScreen(el: Element | null, then: () => void): () => void {
  if (el === null || typeof IntersectionObserver === "undefined") {
    then();
    return () => {};
  }
  const observer = new IntersectionObserver((entries) => {
    if (entries.at(-1)!.isIntersecting) return;
    observer.disconnect();
    then();
  });
  observer.observe(el);
  return () => observer.disconnect();
}
