/** How big it all is. A number shows the list beneath that breaks it down, and the page stays. */
import { Link } from "react-router";
import { COMPONENTS, writeAddress } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import { branches, features } from "../../../lib/map/drawn";
import { grouped } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";

const countOf = (tree: "cli" | "repo" | "skills") =>
  branches.find(({ id }) => id === tree)?.count ?? 0;
const NUMBERS = [
  { name: "features", tree: COMPONENTS, value: features.length },
  { name: "lines", tree: "code", value: world.lines.all },
  { name: "packages", tree: "code", value: countOf("repo") },
  { name: "commands", tree: "cli", value: countOf("cli") },
  { name: "skills", tree: "skills", value: countOf("skills") },
] as const;

export function Numbers({ onChoose }: { onChoose(): void }) {
  return (
    <ul className="ls-numbers">
      {NUMBERS.map(({ name, tree, value }) => (
        <li key={name}>
          <Link
            to={writeAddress({ tree })}
            state={tree === COMPONENTS ? undefined : { still: true }}
            onClick={onChoose}
          >
            <strong>{grouped(value)}</strong>
            <span>{S.map.lists.numbers[name]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
