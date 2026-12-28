/**
 * The world map: the product, its code and its repositories, one picture at a time. An address of a
 * repository or of a component marked in the code shows the picture it is in; any other place
 * leaves the picture as it is, so that nothing above what is being read changes its height.
 */
import { useMemo, useState } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import type { Repositories as Data } from "../../../../../docs/map/src/types";
import { readAddress, VIEWS, writeAddress } from "../../../lib/map/address";
import type { ViewName } from "../../../lib/map/address";
import { S } from "../../../lib/strings";
import { ArchitectureDiagram } from "../architecture/architecture";
import { Features } from "../features/features";
import { Repositories } from "../repositories/repositories";
import { Switch } from "../switch";

export function WorldMap({
  repositories,
  prompt,
}: {
  /** null while it has not loaded. */
  repositories: Data | null;
  /** The setup prompt in the page's language; null as well. */
  prompt: string | null;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const address = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  const bare = Object.values(address).every((one) => one === null);
  const [last, setLast] = useState<ViewName>("features");
  const shown = address.view ?? (bare && arrival === NavigationType.Pop ? "features" : last);
  if (shown !== last) setLast(shown);
  return (
    <Switch<ViewName>
      label={S.map.world.views}
      groups={[VIEWS.map((id) => ({ id, title: S.map.world.tabs[id] }))]}
      value={shown}
      onChange={(view) => void navigate(writeAddress({ view }), { state: { still: true } })}
    >
      <div id={shown}>
        {shown === "features" && <Features />}
        {shown === "architecture" && <ArchitectureDiagram />}
        {shown === "repositories" && <Repositories data={repositories} prompt={prompt} />}
      </div>
    </Switch>
  );
}
