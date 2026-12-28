/**
 * Everything that is a list, behind one switch: the features and what each is made of, the trees
 * wired to them, and the tables of what to know. Which one is shown and what is marked or open in
 * it are in the address (lib/map/address.ts), so that any link can ask for them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Link, NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import {
  CLOSED,
  isTree,
  readAddress,
  TABLES,
  TREES,
  UNSERVED,
  writeAddress,
} from "../../../lib/map/address";
import type { ListName, TableName } from "../../../lib/map/address";
import { branches, openFirst, TAB_OF, TREE_OF, wiring } from "../../../lib/map/drawn";
import type { TreeTab } from "../../../lib/map/drawn";
import { untilMoved } from "../../../lib/map/in-sight";
import { tableOf } from "../../../lib/map/tables";
import { grouped, sizeOf } from "../../../lib/map/wiring";
import type { Focus } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { useMapState } from "../state";
import { Switch } from "../switch";
import { ByFeature } from "./by-feature";
import { Numbers } from "./numbers";
import { Defaults, Docs, Versions } from "./tables";
import { groupOf, WiredTree } from "./wired-tree";
import "../designs/designs.css";
import "./lists.css";

const FEATURES = "capabilities/";
const TABLE: Readonly<Record<TableName, () => ReactNode>> = {
  defaults: Defaults,
  versions: Versions,
  docs: Docs,
};

/** What a tree holds, in words: how many, the limit, and what it holds that has no feature. */
function Amount({ tab, marked, onMark }: { tab: TreeTab; marked: boolean; onMark(): void }) {
  const words = S.map.lists;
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

export function Lists() {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const words = S.map.lists;
  const root = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(openFirst);
  const [last, setLast] = useState<ListName>("features");
  const [lastRow, setLastRow] = useState<string | null>(null);

  // ---- what the address asks for ---------------------------------------------------------------
  const { tree: asked, mark } = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  /** The chosen place, or the nearest that holds it and stands in a tree or among the features. */
  const holder = useMemo(() => {
    for (let at = selected; at !== null; at = nodes.get(at)?.parent ?? null)
      if (groupOf.has(at) || wiring.entries.has(at)) return at;
    return null;
  }, [selected, nodes]);
  const place = holder === null ? undefined : wiring.treeOf.get(holder);
  const table = tableOf(selected);
  // Letting go of an entry leaves its tree shown; Back and a reload go by the address alone.
  const shown = arrival === NavigationType.Pop ? "features" : last;
  // What the table names is read about beside it: the table stays.
  const beside = location.state?.still === true && shown === "features";
  const tab = asked ?? (beside ? "features" : (table ?? (place ? TAB_OF[place] : shown)));
  /** The tree that is shown, wired to the features. */
  const tree = isTree(tab) && tab !== "features" ? tab : null;
  if (tab !== last) setLast(tab);
  /** The open feature: the one asked for, else the one it had. */
  const named = mark === null ? holder : FEATURES + mark;
  const row =
    tab !== "features" || named === null || !(groupOf.has(named) || mark === CLOSED)
      ? lastRow
      : mark === CLOSED
        ? null
        : named;
  if (row !== lastRow) setLastRow(row);

  const chosen = useMemo((): Focus => {
    if (tree === null) return null;
    if (mark === UNSERVED) return { unserved: TREE_OF[tree] };
    const feature = mark === null ? holder : FEATURES + mark;
    if (feature !== null && groupOf.has(feature)) return { feature };
    return holder !== null && place ? { entry: holder } : null;
  }, [tree, mark, holder, place]);
  const feature = chosen && "feature" in chosen ? chosen.feature : null;
  const unserved = chosen !== null && "unserved" in chosen;

  // ---- what the reader does --------------------------------------------------------------------
  /** The address this part went to itself: the page stays where it is then. */
  const own = useRef<string | null>(null);
  const go = useCallback(
    (list: ListName, next: string | null) => {
      const to = writeAddress({ tree: list, mark: next });
      own.current = to;
      void navigate(to);
    },
    [navigate],
  );
  const markFeature = (id: string | null) =>
    go(tab, id === null ? null : id.slice(FEATURES.length));
  /** The page grows no shorter than what is in sight, so that a short list moves nothing. */
  const hold = () => {
    const { height } = root.current!.getBoundingClientRect();
    const below = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
    root.current!.style.minHeight = `${Math.max(0, height - below)}px`;
  };
  /** The chosen feature stays chosen from tree to tree. */
  const switchTo = (next: ListName) => {
    hold();
    const kept = tab === "features" && mark !== null ? row : feature;
    go(next, kept ? kept.slice(FEATURES.length) : null);
  };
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
    if (event.key !== "Escape" || mark === null || tree === null) return;
    event.preventDefault();
    go(tab, null);
  };
  const onClick = (event: MouseEvent) => {
    const on = event.target as Element;
    if (mark !== null && tree !== null && !on.closest("a, button, label, .st-touch")) go(tab, null);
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
    if (asked === null || here || restored || location.state?.still) return;
    // Smooth is the site's way within a page; on arrival there is nothing to come from.
    const show = (behavior: ScrollBehavior) =>
      (
        (asked === "features" && mark !== null && root.current!.querySelector("[data-open]")) ||
        root.current!
      ).scrollIntoView({ block: "start", behavior });
    show(arrived ? "instant" : "auto");
    let size = document.body.clientHeight;
    return untilMoved(document.body, () => {
      if (document.body.clientHeight === size) return;
      size = document.body.clientHeight;
      show("instant");
    });
  }, [asked, mark, location, arrival]);

  const title = feature === null ? "" : (nodes.get(feature)?.title[locale] ?? feature);
  // In a Chinese sentence a Latin name stands between spaces, a Chinese one does not.
  const inText = locale === "zh" ? title.replace(/^(?=[!-~])|(?<=[!-~])$/g, " ") : title;
  const made = feature === null || tree === null ? 0 : wiring.countOf(feature, TREE_OF[tree]);
  const Table = isTree(tab) ? null : TABLE[tab];
  return (
    <>
      <Numbers onChoose={hold} />
      <div ref={root} className="st" onKeyDown={onKeyDown} onClick={onClick}>
        <Switch<ListName>
          label={words.views}
          groups={[TREES, TABLES].map((group) =>
            group.map((id) => ({ id, title: words.tabs[id] })),
          )}
          value={tab}
          onChange={switchTo}
          className="map-card"
        >
          {tree !== null && (
            <>
              <p className="st-amount" aria-live="polite">
                {feature === null ? (
                  <Amount
                    tab={tree}
                    marked={unserved}
                    onMark={() => go(tree, unserved ? null : UNSERVED)}
                  />
                ) : (
                  <>
                    <b>{made === 0 ? words.madeNone(inText) : words.made[tree](made, inText)}</b>
                    <Link to={writeAddress({ id: feature })}>{words.read(inText).trim()}</Link>
                    <button type="button" onClick={() => go(tree, null)}>
                      {words.all}
                    </button>
                  </>
                )}
              </p>
              <WiredTree
                key={tree}
                tab={tree}
                nodes={nodes}
                locale={locale}
                chosen={chosen}
                onMark={markFeature}
                onEntry={toggle}
                opened={opened}
                onOpen={onOpen}
              />
            </>
          )}
          {tab === "features" && (
            <ByFeature
              nodes={nodes}
              locale={locale}
              open={row}
              onOpen={(id) => go(tab, id === null ? CLOSED : id.slice(FEATURES.length))}
              opened={opened}
              onGroup={onOpen}
            />
          )}
          {Table && <Table />}
        </Switch>
      </div>
    </>
  );
}
