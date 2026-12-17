import * as React from "react"

/**
 * State that a caller may control: `value` wins while it is defined, else the component keeps its
 * own, starting at `defaultValue`. The setter updates the internal state only; call the caller's
 * `on…Change` yourself.
 */
export function useControllableState<T>(value: T | undefined, defaultValue: T) {
  const [internal, setInternal] = React.useState(defaultValue)
  const controlled = value !== undefined
  return [controlled ? (value as T) : internal, setInternal] as const
}

/**
 * `useControllableState` with the caller's `on…Change` folded in: the setter updates the internal
 * state (ignored while controlled) and then calls `onChange`.
 */
export function useControllableValue<T>(value: T | undefined, defaultValue: T, onChange?: (value: T) => void) {
  const [current, setInternal] = useControllableState(value, defaultValue)
  const latest = React.useRef(onChange)
  latest.current = onChange
  const set = React.useCallback((next: T) => {
    setInternal(next)
    latest.current?.(next)
  }, [])
  return [current, set] as const
}
