import { useMemo, useRef } from "react";

/**
 * `handlers` behind functions that stay the same and call the latest ones, so that a memoized part
 * isn't drawn again for them. One that is left out is left out here too.
 */
export function useStable<T extends object>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  const given = Object.entries(handlers)
    .flatMap(([name, handler]) => (handler === undefined ? [] : name))
    .join();
  return useMemo(() => {
    const call = (name: string) => (name === "" ? [] : [[name, forward(latest, name)]]);
    return Object.fromEntries(given.split(",").flatMap(call)) as T;
  }, [given]);
}

const forward =
  (latest: { current: object }, name: string) =>
  (...args: unknown[]): unknown =>
    (latest.current as Record<string, (...args: unknown[]) => unknown>)[name]!(...args);
