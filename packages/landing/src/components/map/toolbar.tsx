/** The strip over the map: where the reader is, and what the map can show besides. */
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { Journey, NodeSummary } from "../../../../docs/map/src/types";
import { useClickOutside } from "../../lib/map/click-outside";
import { writeAddress } from "../../lib/map/address";
import { S } from "../../lib/strings";
import { MapIcon } from "./map-icon";

function Breadcrumb({
  path,
  locale,
  about,
  onAbout,
}: {
  path: readonly NodeSummary[];
  locale: SiteLocale;
  about: { open: boolean } | null;
  onAbout: () => void;
}) {
  return (
    <nav aria-label={S.map.breadcrumb} className="map-crumbs">
      <ol>
        <li>
          {path.length === 0 ? (
            <h1>{S.map.title}</h1>
          ) : (
            <Link to={writeAddress({})}>{S.map.title}</Link>
          )}
        </li>
        {path.map((node, index) => (
          <li key={node.id}>
            <MapIcon name="chevronRight" />
            {index === path.length - 1 ? (
              <span aria-current="location">{node.title[locale]}</span>
            ) : (
              <Link to={writeAddress({ id: node.id })}>{node.title[locale]}</Link>
            )}
          </li>
        ))}
      </ol>
      {path.length === 0 && <p>{S.map.lead}</p>}
      {about && (
        <button
          type="button"
          className="map-about-button"
          aria-pressed={about.open}
          aria-label={S.map.aboutPlace}
          title={S.map.aboutPlace}
          onClick={onAbout}
        >
          <MapIcon name="info" />
        </button>
      )}
    </nav>
  );
}

/** A button and the small sheet it opens; Escape, a choice or a press elsewhere closes it. */
function Menu({
  label,
  icon,
  children,
}: {
  label: string;
  icon: "play" | "slidersHorizontal";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useClickOutside(box, open, close);
  return (
    <div
      ref={box}
      className="map-menu"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        close();
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        className="map-tool"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
      >
        <MapIcon name={icon} />
        <span>{label}</span>
      </button>
      {open && <div className="map-menu-sheet anim-fade">{children(close)}</div>}
    </div>
  );
}

function Switch({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="map-switch">
      <span>
        {label}
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

export function Toolbar({
  path,
  locale,
  journeys,
  planned,
  size,
  view,
  shortcut,
  onExample,
  onPlanned,
  onSize,
  onView,
  onSearch,
  about,
  onAbout,
}: {
  path: readonly NodeSummary[];
  locale: SiteLocale;
  journeys: readonly Journey[];
  planned: boolean;
  size: boolean;
  view: "map" | "outline";
  shortcut: string;
  onExample: (id: string) => void;
  onPlanned: (on: boolean) => void;
  onSize: (on: boolean) => void;
  onView: (view: "map" | "outline") => void;
  onSearch: () => void;
  /** For a region or a group the reader is in: whether its panel is open. */
  about: { open: boolean } | null;
  onAbout: () => void;
}) {
  return (
    <div className="map-toolbar">
      <Breadcrumb path={path} locale={locale} about={about} onAbout={onAbout} />
      <div className="map-tools">
        <button
          type="button"
          className="map-search"
          aria-label={S.map.search.label}
          onClick={onSearch}
        >
          <MapIcon name="search" />
          <span>{S.map.search.button}</span>
          <kbd>{shortcut}</kbd>
        </button>
        {journeys.length > 0 && (
          <Menu label={S.map.example.menu} icon="play">
            {(close) => (
              <ul className="map-choices">
                {journeys.map((journey) => (
                  <li key={journey.id}>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        onExample(journey.id);
                      }}
                    >
                      {journey.title[locale]}
                      <small>{journey.line[locale]}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Menu>
        )}
        <Menu label={S.map.show.menu} icon="slidersHorizontal">
          {() => (
            <>
              <Switch
                label={S.map.show.size}
                hint={S.map.show.sizeHint}
                on={size}
                onChange={onSize}
              />
              <Switch
                label={S.map.show.planned}
                hint={S.map.show.plannedHint}
                on={planned}
                onChange={onPlanned}
              />
            </>
          )}
        </Menu>
        <button
          type="button"
          className="map-tool"
          aria-label={view === "map" ? S.map.outline.show : S.map.outline.hide}
          onClick={() => onView(view === "map" ? "outline" : "map")}
        >
          <MapIcon name={view === "map" ? "layoutList" : "squareStack"} />
          <span>{view === "map" ? S.map.outline.show : S.map.outline.hide}</span>
        </button>
      </div>
    </div>
  );
}
