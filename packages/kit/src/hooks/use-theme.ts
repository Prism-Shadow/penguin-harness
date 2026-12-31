import * as React from "react"

export type ColorMode = "light" | "dark"

function readMode(): ColorMode {
  if (typeof document === "undefined") return "light"
  return document.documentElement.classList.contains("dark") ? "dark" : "light"
}

/** The color mode currently applied to `<html>` (the `dark` class), kept in sync as it changes. */
export function useColorMode(): ColorMode {
  const [mode, setMode] = React.useState<ColorMode>(readMode)
  React.useEffect(() => {
    const observer = new MutationObserver(() => setMode(readMode()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])
  return mode
}
