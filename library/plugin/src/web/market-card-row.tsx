/** A row of the market that draws again only when what it shows has changed. */
import { memo, type RefObject } from "react";
import { PluginCard } from "./plugin-card";
import type { PluginCardProps } from "./plugin-card-props";

type Fields = Record<string, unknown>;

const isPlain = (value: unknown): value is Fields =>
  Array.isArray(value) ||
  (typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype);

/** The same data down to `depth`. Functions count as equal: a row calls the newest ones. */
function sameData(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b) || (typeof a === "function" && typeof b === "function")) return true;
  if (depth === 0 || !isPlain(a) || !isPlain(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && sameData(a[key], b[key], depth - 1))
  );
}

/** `props` with each function, a bundle's too, replaced by one that calls the newest of its name. */
function callingLatest(props: object, latest: () => object): Fields {
  return Object.fromEntries(
    Object.entries(props).map(([key, value]) => {
      const newest = () => (latest() as Fields)[key];
      if (typeof value === "function")
        return [
          key,
          (...args: unknown[]) =>
            (newest() as ((...a: unknown[]) => unknown) | undefined)?.(...args),
        ];
      if (isPlain(value) && Object.values(value).some((field) => typeof field === "function"))
        return [key, callingLatest(value, () => (newest() ?? value) as object)];
      return [key, value];
    }),
  );
}

export const MarketRow = memo(
  function MarketRow({
    slot,
    props,
    latest,
  }: {
    slot: string;
    props: PluginCardProps;
    /** The props of every row's last pass, by slot, also where this row did not draw. */
    latest: RefObject<Map<string, PluginCardProps>>;
  }) {
    const newest = () => latest.current.get(slot) ?? props;
    return <PluginCard {...(callingLatest(props, newest) as unknown as PluginCardProps)} />;
  },
  // Down to a target's machine: props, the list, the target, the machine.
  (a, b) => a.slot === b.slot && sameData(a.props, b.props, 4),
);
