/**
 * The public repositories as one block diagram: a block to a purpose at the left, the product at
 * the right, and an arrow wherever something goes from one repository into another. One is always
 * chosen: its arrows take their colour, and what one needs to work in it stands in the panel
 * beneath. The address of the choice is the repository's own place (lib/map/address.ts).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import type { Repositories as Data } from "../../../../../docs/map/src/types";
import { readAddress, REPOSITORIES, writeAddress } from "../../../lib/map/address";
import { untilMoved } from "../../../lib/map/in-sight";
import { S } from "../../../lib/strings";
import { useMapState } from "../state";
import { RepositoryPanel } from "./repository-panel";
import "./repositories.css";

type Words = typeof S.map.repositories;

const PRODUCT = "penguin-harness";
const INDEX = "penguin-harness-plugins";
const WORKBENCH = "penguin-harness-rsi-platform";
const BENCHMARKS = "penguin-harness-benchmark";
const MODELS = "model-message-stream-protocol";
/** The plugins of these are in the plugin index; the first is drawn larger. */
const LISTED = [
  "penguin-harness-apps",
  "penguin-harness-languages",
  "penguin-harness-pet",
  "penguin-harness-llm-dev",
];
/** What stands in a block without an arrow, by the id of its group in the data. */
const ALONE: Readonly<Record<string, readonly string[]>> = {
  extensions: ["penguin-harness-im-connector", "travel-agent"],
  evaluation: ["penguin-harness-autobench", "penguin-harness-leaderboard", "awesome-rsi"],
};
const DRAWN = [
  PRODUCT,
  INDEX,
  WORKBENCH,
  BENCHMARKS,
  MODELS,
  ...LISTED,
  ...Object.values(ALONE).flat(),
  "penguin-remote-client",
  "GDPevo",
  "universal-evolution-protocol",
  "penguin-harness-community",
  "artspec",
];

const idOf = (name: string) => `${REPOSITORIES}/${name.toLowerCase()}`;
const drawnIds = new Set(DRAWN.map(idOf));
const FIRST = idOf(PRODUCT);

const Choice = createContext<{ chosen: string; choose(id: string): void } | null>(null);

const colour = (index: number) => ({ "--g": `var(--wt-g${index})` }) as CSSProperties;

/** A repository: what it is in plain words, and its name on GitHub. */
function Repository({ name, size }: { name: string; size?: "large" | "product" }) {
  const { chosen, choose } = useContext(Choice)!;
  const plain = S.map.repositories.names[name];
  const id = idOf(name);
  return (
    <button
      type="button"
      className="rp-repo"
      data-size={size}
      data-repository={id}
      aria-pressed={id === chosen}
      onClick={() => choose(id)}
    >
      <strong>{plain ?? name}</strong>
      {plain !== undefined && <span>{name}</span>}
    </button>
  );
}

/** An arrow with a word on it. It is lit while a repository at one of its ends is chosen. */
function Arrow({
  from,
  to,
  word,
  up,
}: {
  from: string | readonly string[];
  to: string;
  word: keyof Words["arrows"];
  up?: boolean;
}) {
  const { chosen } = useContext(Choice)!;
  const lit = [from, to].flat().some((name) => idOf(name) === chosen);
  return (
    <span className="rp-arrow" data-lit={lit ? "" : undefined} data-up={up ? "" : undefined}>
      <span>{S.map.repositories.arrows[word]}</span>
    </span>
  );
}

/** Out of a block into the product, to the part of it that takes this in. */
function Into({
  from,
  word,
  row,
}: {
  from: string;
  word: keyof Words["arrows"] & keyof Words["ports"];
  row: 0 | 1 | 2;
}) {
  const { name, note } = S.map.repositories.ports[word];
  return (
    <p className="rp-into" data-row={row} style={colour([2, 3, 1][row]!)}>
      <Arrow from={from} to={PRODUCT} word={word} />
      <span className="rp-port">
        <strong>{name}</strong>
        <span>{note}</span>
      </span>
    </p>
  );
}

function Block({
  name,
  style,
  children,
}: {
  name: keyof Words["blocks"];
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <section className="rp-block" data-block={name} aria-labelledby={`rp-${name}`} style={style}>
      <h3 id={`rp-${name}`}>{S.map.repositories.blocks[name]}</h3>
      {children}
    </section>
  );
}

function Alone({ names }: { names: readonly string[] }) {
  return (
    <div className="rp-alone">
      {names.map((name) => (
        <Repository key={name} name={name} />
      ))}
    </div>
  );
}

function Diagram({ data }: { data: Data | null }) {
  const { nodes } = useMapState();
  /** With whatever the data has that the drawing does not know yet. */
  const alone = (group: string) => [
    ...(ALONE[group] ?? []),
    ...(data?.groups.find(({ id }) => id === group)?.repositories ?? [])
      .filter((id) => !drawnIds.has(id))
      .map((id) => nodes.get(id)?.title.en ?? id.slice(REPOSITORIES.length + 1)),
  ];
  return (
    <div className="rp">
      <Block name="extensions" style={colour(2)}>
        <div className="rp-listed">
          {LISTED.map((name, index) => (
            <Repository key={name} name={name} size={index === 0 ? "large" : undefined} />
          ))}
        </div>
        <Arrow from={LISTED} to={INDEX} word="list" />
        <Repository name={INDEX} size="large" />
        <Alone names={alone("extensions")} />
      </Block>
      <Into row={0} from={INDEX} word="install" />
      <Block name="evaluation" style={colour(3)}>
        <div className="rp-chain">
          <Repository name="GDPevo" />
          <Arrow from="GDPevo" to={BENCHMARKS} word="pick" />
          <Repository name={BENCHMARKS} size="large" />
        </div>
        <Arrow from={BENCHMARKS} to={WORKBENCH} word="import" />
        <div className="rp-exit">
          <Arrow from={WORKBENCH} to={INDEX} word="methods" up />
          <Repository name={WORKBENCH} size="large" />
        </div>
        <Alone names={alone("evaluation")} />
      </Block>
      <Into row={1} from={WORKBENCH} word="builtIn" />
      <Block name="protocols" style={colour(1)}>
        <Repository name="universal-evolution-protocol" />
        <Repository name={MODELS} size="large" />
      </Block>
      <Into row={2} from={MODELS} word="library" />
      <Block name="community">
        <Repository name="artspec" />
        <Arrow from="artspec" to="penguin-harness-community" word="check" />
        <Repository name="penguin-harness-community" size="large" />
      </Block>
      <Block name="product" style={colour(0)}>
        <Repository name={PRODUCT} size="product" />
        <Arrow from="penguin-remote-client" to={PRODUCT} word="reach" up />
        <Repository name="penguin-remote-client" />
      </Block>
    </div>
  );
}

/** What stays in sight of the panel when a repository is chosen: its name and its button. */
const HEAD = 176;

export function Repositories({
  data,
}: {
  /** null while it has not loaded. */
  data: Data | null;
}) {
  const { nodes } = useMapState();
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // ---- what the address asks for ---------------------------------------------------------------
  const address = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  const here = address.id?.split("/")[0] === REPOSITORIES;
  const bare = [address.id, address.at, address.tree, address.run].every((one) => one === null);
  const [last, setLast] = useState(FIRST);
  // Another part's address says nothing about the choice here: it stays. Back to the bare page is
  // the first.
  const asked =
    here && (nodes.get(address.id!)?.kind === "repository" || drawnIds.has(address.id!));
  const chosen = asked ? address.id! : bare && arrival === NavigationType.Pop ? FIRST : last;
  if (chosen !== last) setLast(chosen);

  // A link from elsewhere brings the part into sight, and keeps it there while the parts above it
  // are still loading, until the reader moves the page.
  const start = useRef<string | null>(location.key);
  useEffect(() => {
    const arrived = start.current === location.key;
    if (!arrived) start.current = null;
    if (!here || location.state?.still || (arrival === NavigationType.Pop && !arrived)) return;
    const part = root.current!.closest("section") ?? root.current!;
    part.scrollIntoView({ block: "start", behavior: arrived ? "instant" : "auto" });
    let size = document.body.clientHeight;
    return untilMoved(document.body, () => {
      if (document.body.clientHeight === size) return;
      size = document.body.clientHeight;
      part.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }, [here, location, arrival]);

  // ---- what the reader does --------------------------------------------------------------------
  const choose = useCallback(
    (id: string) => {
      if (id !== address.id) void navigate(writeAddress({ id }), { state: { still: true } });
      const hidden = panel.current!.getBoundingClientRect().top + HEAD - window.innerHeight;
      if (hidden > 0) window.scrollBy({ top: hidden, behavior: "smooth" });
    },
    [address.id, navigate],
  );
  const choice = useMemo(() => ({ chosen, choose }), [chosen, choose]);

  return (
    <div ref={root}>
      <Choice.Provider value={choice}>
        <Diagram data={data} />
      </Choice.Provider>
      <div ref={panel}>
        <RepositoryPanel data={data} chosen={chosen} />
      </div>
    </div>
  );
}
