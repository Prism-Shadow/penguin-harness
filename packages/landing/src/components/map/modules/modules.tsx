/**
 * Modules and hot update, one switch with two views: how a module plugs in, and how the version is
 * exchanged while the product runs. The view and what is chosen in it are in the address
 * (lib/map/address.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import { MODULE_VIEWS, readAddress, writeAddress } from "../../../lib/map/address";
import type { ModuleView } from "../../../lib/map/address";
import { untilMoved } from "../../../lib/map/in-sight";
import { S } from "../../../lib/strings";
import { Switch } from "../switch";
import { HotUpdate } from "./hot-update";
import { PlugIn } from "./plug-in";
import "./modules.css";

interface View {
  view: ModuleView;
  mark: string | null;
}
const FIRST: View = { view: MODULE_VIEWS[0], mark: null };

export function Modules() {
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const words = S.map.modules;
  const root = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(FIRST);
  const address = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  const { modules: asked, mark } = address;
  // An address that says nothing of this part leaves it as it is; Back to the bare page is the first.
  const bare = Object.values(address).every((one) => one === null);
  const shown = asked
    ? { view: asked, mark }
    : bare && arrival === NavigationType.Pop
      ? FIRST
      : last;
  if (shown.view !== last.view || shown.mark !== last.mark) setLast(shown);

  /** The address this part went to itself: the page stays where it is then. */
  const own = useRef<string | null>(null);
  const go = (next: View) => {
    const to = writeAddress({ modules: next.view, mark: next.mark });
    own.current = to;
    void navigate(to);
  };

  // A link from elsewhere brings the part into sight, and keeps it there while the page loads.
  const start = useRef<string | null>(location.key);
  useEffect(() => {
    const here = own.current === location.pathname + location.search;
    const arrived = start.current === location.key;
    if (!arrived) start.current = null;
    own.current = null;
    if (asked === null || here || (arrival === NavigationType.Pop && !arrived)) return;
    const part = root.current!.closest("section") ?? root.current!;
    return untilMoved(document.body, () =>
      part.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  }, [asked, location, arrival]);

  const View = shown.view === "update" ? HotUpdate : PlugIn;
  return (
    <div ref={root} className="mo">
      <Switch
        label={words.views}
        options={MODULE_VIEWS.map((id) => ({ id, title: words.view[id] }))}
        value={shown.view}
        onChange={(view) => go({ view, mark: null })}
        className="map-card"
      >
        <View mark={shown.mark} onMark={(next) => go({ view: shown.view, mark: next })} />
      </Switch>
    </div>
  );
}
