/**
 * Copies a text that is still on its way, and says whether it got there. Safari lets a page write only
 * within the press, and a text awaited first comes after it: so the clipboard is handed the promise at
 * once. A browser that takes no promise gets the text when it is there, by `write`.
 */
export async function copyText(text: Promise<string>, write: (text: string) => Promise<boolean>): Promise<boolean> {
  try {
    const blob = text.then((t) => new Blob([t], { type: "text/plain" }))
    // Also where the clipboard refuses before it reads: a text that fails to load is no error of its own.
    blob.catch(() => undefined)
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])
    return true
  } catch {
    return text.then(write).catch(() => false)
  }
}
