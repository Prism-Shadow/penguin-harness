import * as React from "react"
import { Truncate } from "../components/truncate"

/** Text with a `/` or `\` in it reads as a path: cut in the middle so its last segment shows. */
const PATH = /[/\\]/

/**
 * A header title's children, with any text that looks like a path set in a middle-cut `Truncate`
 * (DESIGN §Long content: a path loses its directories, never its file name). Adjacent text pieces
 * (`{dir}/{name}`) count as one string. Other children (an icon, an element) are kept as they are.
 * `path` says whether one was found, so the title can lay out as a row instead of one cut line.
 */
export function usePathTitle(children: React.ReactNode) {
  return React.useMemo(() => {
    const out: React.ReactNode[] = []
    let text: string | null = null
    let path = false
    const flush = () => {
      if (text === null) return
      if (PATH.test(text)) {
        path = true
        out.push(
          <Truncate key={`path-${out.length}`} position="middle" className="min-w-0">
            {text}
          </Truncate>
        )
      } else out.push(text)
      text = null
    }
    React.Children.forEach(children, (child) => {
      if (typeof child === "string" || typeof child === "number") {
        text = (text ?? "") + String(child)
        return
      }
      flush()
      if (child !== null && child !== undefined && typeof child !== "boolean")
        out.push(React.isValidElement(child) && child.key == null ? React.cloneElement(child, { key: `child-${out.length}` }) : child)
    })
    flush()
    return { children: path ? out : children, path }
  }, [children])
}

/** Classes for a title that holds a middle-cut path: a row, with its icon kept whole. */
export const pathTitleRow = "flex items-center *:[svg]:shrink-0"
