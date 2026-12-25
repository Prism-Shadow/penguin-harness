/**
 * Part 3 of the Harness Map, for those who build the product: one switch, one tree at a time.
 * Four trees are wired to the features; the fifth tab is the repositories. Which tree is shown and
 * what is marked in it are in the address (lib/map/address.ts), so that any link can ask for them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { Link, NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../../../ui/src/primitives/tabs";
import type { Repositories as RepositoryData } from "../../../../../docs/map/src/types";
import { readAddress, TREES, UNSERVED, writeAddress } from "../../../lib/map/address";
import type { TreeName } from "../../../lib/map/address";
import { branches, openFirst, TAB_OF, TREE_OF, wiring } from "../../../lib/map/drawn";
import type { TreeTab } from "../../../lib/map/drawn";
import { grouped, sizeOf } from "../../../lib/map/wiring";
import type { Focus } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { useMapState } from "../state";
import { Repositories } from "./repositories";
import { groupOf, WiredTree } from "./wired-tree";
import "./structure.css";

const FEATURES = "capabilities/";
const REPOSITORIES = "repositories/";

/** What a tree holds, in words: how many, the limit, and what it holds that has no feature. */
function Amount({ tab, marked, onMark }: { tab: TreeTab; marked: boolean; onMark(): void }) {
  const words = S.map.structure;
  const { count, limit, unserved, entries } = branches.find(({ id }) => id === TREE_OF[tab])!;
  // Of what is counted: the folders that have the limits.
  const code = tab === "code" ? sizeOf(entries.filter((entry) => entry.limit)) : undefined;
  return (
    <>
      <span>
        {words.amount[tab](count)}
        {limit !== undefined && (count === limit ? words.full(limit) : words.limit(limit))}
        {code !== undefined && words.lines(grouped(code))}
      </span>
      {unserved.length > 0 && (
        <button type="button" aria-pressed={marked} onClick={onMark}>
          {words.unserved[tab](unserved.length)}
        </button>
      )}
    </>
  );
}

export function Structure({
  repositories,
}: {
  /** null while it has not loaded. */
  repositories: RepositoryData | null;
}) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const words = S.map.structure;
  const root = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(openFirst);
  const [last, setLast] = useState<TreeName>("code");

  // ---- what the address asks for ---------------------------------------------------------------
  const { tree: asked, mark } = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  /** The chosen place, or the nearest that holds it and stands in a tree or among the features. */
  const holder = useMemo(() => {
    for (let at = selected; at !== null; at = nodes.get(at)?.parent ?? null)
      if (groupOf.has(at) || wiring.entries.has(at) || at.startsWith(REPOSITORIES)) return at;
    return null;
  }, [selected, nodes]);
  const place = holder === null ? undefined : wiring.treeOf.get(holder);
  // Letting go of an entry leaves its tree shown; Back and a reload go by the address alone.
  const shown = arrival === NavigationType.Pop ? "code" : last;
  const tab =
    asked ?? (place ? TAB_OF[place] : holder?.startsWith(REPOSITORIES) ? "repositories" : shown);
  if (tab !== last) setLast(tab);

  const chosen = useMemo((): Focus => {
    if (tab === "repositories") return null;
    if (mark === UNSERVED) return { unserved: TREE_OF[tab] };
    const feature = mark === null ? holder : FEATURES + mark;
    if (feature !== null && groupOf.has(feature)) return { feature };
    return holder !== null && place ? { entry: holder } : null;
  }, [tab, mark, holder, place]);
  const feature = chosen && "feature" in chosen ? chosen.feature : null;
  const unserved = chosen !== null && "unserved" in chosen;

  // ---- what the reader does --------------------------------------------------------------------
  /** The address this part went to itself: the page stays where it is then. */
  const own = useRef<string | null>(null);
  const go = useCallback(
    (tree: TreeName, next: string | null) => {
      const to = writeAddress({ tree, mark: next });
      own.current = to;
      void navigate(to);
    },
    [navigate],
  );
  const markFeature = (id: string | null) =>
    go(tab, id === null ? null : id.slice(FEATURES.length));
  /** The chosen feature stays marked from tree to tree. */
  const switchTo = (next: TreeName) =>
    go(next, next === "repositories" || !feature ? null : feature.slice(FEATURES.length));
  const onOpen = useCallback(
    (id: string, now: boolean) =>
      setOpened((before) => {
        const next = new Set(before);
        if (now) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || mark === null) return;
    event.preventDefault();
    go(tab, null);
  };
  const onClick = (event: MouseEvent) => {
    const on = event.target as Element;
    if (mark !== null && tab !== "repositories" && !on.closest("a, button, label, .st-touch"))
      go(tab, null);
  };

  // A link from elsewhere brings the tree it names into sight, and keeps it there while the parts
  // above it are still loading, until the reader moves the page.
  const start = useRef<string | null>(location.key);
  useEffect(() => {
    const here = own.current === location.pathname + location.search;
    const arrived = start.current === location.key;
    if (!arrived) start.current = null;
    const restored = arrival === NavigationType.Pop && !arrived;
    own.current = null;
    if (asked === null || here || restored) return;
    // Smooth is the site's way within a page; on arrival there is nothing to come from.
    const show = (behavior: ScrollBehavior) =>
      root.current!.scrollIntoView({ block: "start", behavior });
    show(arrived ? "instant" : "auto");
    let size = document.body.clientHeight;
    const observer = new ResizeObserver(() => {
      if (document.body.clientHeight === size) return;
      size = document.body.clientHeight;
      show("instant");
    });
    observer.observe(document.body);
    const stop = () => observer.disconnect();
    const moves = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const move of moves) window.addEventListener(move, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const move of moves) window.removeEventListener(move, stop);
    };
  }, [asked, location, arrival]);

  const title = feature === null ? "" : (nodes.get(feature)?.title[locale] ?? feature);
  // In a Chinese sentence a Latin name stands between spaces, a Chinese one does not.
  const inText = locale === "zh" ? title.replace(/^(?=[!-~])|(?<=[!-~])$/g, " ") : title;
  const made =
    feature === null || tab === "repositories" ? 0 : wiring.countOf(feature, TREE_OF[tab]);
  return (
    <div ref={root} className="st" onKeyDown={onKeyDown} onClick={onClick}>
      <Tabs value={tab} onValueChange={(next) => switchTo(next as TreeName)}>
        <TabsList aria-label={words.trees} className="st-tabs">
          {TREES.map((name) => (
            <TabsTrigger key={name} value={name} tabIndex={name === tab ? 0 : -1}>
              {words.tabs[name]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} tabIndex={-1} className="st-panel">
          <div className="st-about">
            <p>{words.about[tab]}</p>
            {tab !== "repositories" && (
              <p className="st-amount" aria-live="polite">
                {feature === null ? (
                  <Amount
                    tab={tab}
                    marked={unserved}
                    onMark={() => go(tab, unserved ? null : UNSERVED)}
                  />
                ) : (
                  <>
                    <b>{made === 0 ? words.madeNone(inText) : words.made[tab](made, inText)}</b>
                    <Link to={writeAddress({ id: feature })}>{words.read(inText).trim()}</Link>
                    <button type="button" onClick={() => go(tab, null)}>
                      {words.all}
                    </button>
                  </>
                )}
              </p>
            )}
          </div>
          {tab === "repositories" ? (
            <Repositories
              data={repositories}
              open={holder?.startsWith(REPOSITORIES) ? holder : mark && REPOSITORIES + mark}
              onOpen={(id) => go(tab, id && id.slice(REPOSITORIES.length))}
            />
          ) : (
            <WiredTree
              key={tab}
              tab={tab}
              nodes={nodes}
              locale={locale}
              chosen={chosen}
              onMark={markFeature}
              onEntry={toggle}
              opened={opened}
              onOpen={onOpen}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
