import * as React from "react"

// Only the kit's own parts use these, so the notes stay out of the declarations an app and an Agent read.

// What a part shows: the caller's `value`, else its `own`. A form that starts empty often passes
// `undefined` for none, so once a value was given, `undefined` means empty again (`start`) and not
// what the part had kept for itself.
export function useShown<T>(value: T | undefined, own: T, start: T): T {
  const given = React.useRef(false)
  if (value !== undefined) given.current = true
  if (value !== undefined) return value
  return given.current ? start : own
}

// State that a caller may control: `value` wins while it is defined, else the component keeps its
// own, starting at `defaultValue`. The setter updates the internal state only; call the caller's
// `on…Change` yourself.
export function useControllableState<T>(value: T | undefined, defaultValue: T) {
  const [internal, setInternal] = React.useState(defaultValue)
  return [useShown(value, internal, defaultValue), setInternal] as const
}

// The props of a Base UI part, so that it follows a value that is `undefined` at times. Base UI
// decides on the first render whether it follows the caller, and `undefined` means never: the part
// would go on showing the person's last change while the form holds another record. While the caller
// has not given a value yet, the person's change stays, as without the prop.
// `empty` is what the part shows for none.
export function useFollowed<P extends object>(props: P, name: "value" | "checked" | "pressed", empty: unknown): P {
  const given = props as Record<string, any>
  const Name = name[0]!.toUpperCase() + name.slice(1)
  const [first] = React.useState(given[`default${Name}`] ?? empty)
  const [own, setOwn] = React.useState(first)
  const shown = useShown(given[name], own, first)
  if (!(name in given)) return props
  return {
    ...props,
    [name]: shown,
    [`default${Name}`]: undefined,
    [`on${Name}Change`]: (next: unknown, details?: { isCanceled?: boolean }) => {
      given[`on${Name}Change`]?.(next, details)
      // Given a value, the caller draws the change: no second render for a copy nobody reads.
      if (given[name] === undefined && !details?.isCanceled) setOwn(next)
    },
  }
}

// `useControllableState` with the caller's `on…Change` folded in: the setter updates the internal
// state (ignored while controlled) and then calls `onChange`.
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
