/**
 * The map as a list: the same places in the same order, nested. It is what a phone opens with and
 * what a screen reader can walk; the canvas is one switch away.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AppTileIcon, Fold } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { REGION_IDS } from "../../../../docs/map/src/types";
import type { NodeSummary } from "../../../../docs/map/src/types";
import type { NodeIndex } from "../../lib/map/thread";
import { S } from "../../lib/strings";
import { artOf } from "./map-art";
import { MapIcon } from "./map-icon";
import { PlaceLink } from "./place-link";

function parentsOf(nodes: NodeIndex, id: string | null): string[] {
  const chain: string[] = [];
  for (let at = id; at !== null; at = nodes.get(at)?.parent ?? null) chain.push(at);
  return chain;
}

export function Outline({
  nodes,
  locale,
  selected,
  planned,
}: {
  nodes: NodeIndex;
  locale: SiteLocale;
  selected: string | null;
  planned: boolean;
}) {
  const children = useMemo(() => {
    const byParent = new Map<string, NodeSummary[]>();
    for (const node of nodes.values()) {
      if (node.parent === null || (node.status === "planned" && !planned)) continue;
      byParent.set(node.parent, [...(byParent.get(node.parent) ?? []), node]);
    }
    return byParent;
  }, [nodes, planned]);
  // The capabilities stand open, as they do on the map; the way to the chosen place opens too.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(["capabilities", ...parentsOf(nodes, selected)]),
  );
  useEffect(() => {
    if (selected === null) return;
    setOpen(
      (shown) => new Set([...shown, ...parentsOf(nodes, nodes.get(selected)?.parent ?? null)]),
    );
  }, [selected, nodes]);

  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected === null) return;
    // Once its parents have unfolded, clear of the panel that covers the foot of a phone.
    const timer = setTimeout(() => {
      list.current?.querySelector("[data-selected]")?.scrollIntoView({ block: "nearest" });
    }, 260);
    return () => clearTimeout(timer);
  }, [selected]);

  const toggle = (id: string) =>
    setOpen((shown) => {
      const next = new Set(shown);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const row = (node: NodeSummary, depth: number) => {
    const inside = children.get(node.id) ?? [];
    const group = node.kind === "group" && node.parent === "capabilities";
    const isOpen = group || open.has(node.id);
    const art = node.kind === "capability" ? artOf(node.id, node.source) : undefined;
    return (
      <li key={node.id} data-depth={depth} data-group={group ? "" : undefined}>
        <div className="map-row" data-selected={selected === node.id ? "" : undefined}>
          {inside.length > 0 && !group ? (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={S.map.outline.toggle(node.title[locale])}
              onClick={() => toggle(node.id)}
            >
              <MapIcon name="chevronRight" />
            </button>
          ) : (
            <span className="map-row-space" />
          )}
          {art && <AppTileIcon art={art} size={24} />}
          <span className="map-row-text">
            <PlaceLink id={node.id}>{node.title[locale]}</PlaceLink>
            {node.status !== "shipped" && (
              <span className="map-status">{S.map.status[node.status]}</span>
            )}
            <span>{node.line[locale]}</span>
          </span>
          {node.stat && (
            <span className="map-row-stat">
              <b>{node.stat.value[locale]}</b> {node.stat.label[locale]}
            </span>
          )}
        </div>
        {inside.length > 0 && (
          <Fold open={isOpen}>
            <ul>{inside.map((child) => row(child, depth + 1))}</ul>
          </Fold>
        )}
      </li>
    );
  };

  return (
    <nav ref={list} className="map-outline" aria-label={S.map.outline.label}>
      <ul>
        {REGION_IDS.flatMap((id) => {
          const region = nodes.get(id);
          return region ? [row(region, 0)] : [];
        })}
      </ul>
    </nav>
  );
}
