import * as React from "react"

/** A scene as it is played: a name for what happens, and how long it stands before the next thing does. */
export type Script = readonly (readonly [name: string, ms: number])[]

export const lengthOf = (script: Script) => script.reduce((sum, [, ms]) => sum + ms, 0)

/**
 * Plays a script one step after the other. Between two steps nothing runs: a step is one timer, and
 * whatever moves on it is a transition. Stopped, it keeps how much of its step is left.
 */
export function useScript(script: Script, playing: boolean, onEnd: () => void) {
  const [step, setStep] = React.useState(0)
  const left = React.useRef<number | null>(null)
  const end = React.useRef(onEnd)
  React.useEffect(() => {
    end.current = onEnd
  })
  React.useEffect(() => {
    if (!playing) return
    const ms = left.current ?? script[step][1]
    const from = performance.now()
    let over = false
    const timer = setTimeout(() => {
      over = true
      left.current = null
      if (step + 1 < script.length) setStep(step + 1)
      else end.current()
    }, ms)
    return () => {
      clearTimeout(timer)
      if (!over) left.current = Math.max(0, ms - (performance.now() - from))
    }
  }, [script, step, playing])
  const go = React.useCallback((to: number) => {
    left.current = null
    setStep(to)
  }, [])
  return [step, go] as const
}

/** Where a named step stands in its script. */
export const at = (script: Script, name: string) => script.findIndex(([n]) => n === name)
