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
