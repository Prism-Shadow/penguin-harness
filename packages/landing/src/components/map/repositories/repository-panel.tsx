/**
 * What one needs to work in the chosen repository: what it takes, how that reaches people, its
 * Skills and folders, and as the main action the prompt to begin with. One without a guide has its
 * line and its link.
 */
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Repositories as Data, Text } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";

type Guide = Data["guides"][number];

const urlOf = (github: string, path: string) =>
  `https://github.com/${github}/${path.endsWith("/") || !/\.\w+$/.test(path) ? "tree" : "blob"}/main/${path}`;

function Away({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function Guidance({ guide }: { guide: Guide }) {
  const { locale } = useSiteLocale();
  const words = S.map.repositories;
  /** The note, and where it lies when that is another repository. */
  const said = (note: Text, github: string | undefined) =>
    github === undefined || github === guide.github
      ? note[locale]
      : `${note[locale]}${S.map.comma}${words.elsewhere(github.split("/")[1]!)}`;
  const docs = guide.docs.map((doc) => ({
    ...doc,
    // A page in two languages is named by its Chinese file; the other is beside it.
    path: locale === "zh" ? doc.path : doc.path.replace(/\.zh\.md$/, ".md"),
  }));
  const places: { path: string; note: Text; github?: string }[] = [...guide.folders, ...docs];
  return (
    <div className="rp-guide">
      <dl>
        <dt>{words.accepts}</dt>
        <dd>{guide.accepts[locale]}</dd>
        <dt>{words.reaches}</dt>
        <dd>{guide.reaches[locale]}</dd>
      </dl>
      <div className="rp-skills">
        <h4>{words.skills}</h4>
        <ul>
          {guide.skills.map(({ name, path, note, github }) => (
            <li key={name}>
              <Away href={urlOf(github ?? guide.github, path)}>{name}</Away>
              <span>{said(note, github)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="rp-tree">
        <h4>{words.folders}</h4>
        <ul>
          {places.map(({ path, note, github }) => (
            <li key={path}>
              <Away href={urlOf(github ?? guide.github, path)}>{path}</Away>
              <span>{said(note, github)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Details({ id, guide, shown }: { id: string; guide?: Guide; shown: boolean }) {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const words = S.map.repositories;
  const node = nodes.get(id);
  const name = node?.title[locale] ?? id;
  const href = `https://github.com/${guide?.github ?? `Prism-Shadow/${name}`}`;
  return (
    // The others keep their room, so nothing below moves from choice to choice.
    <section
      className="map-card rp-details"
      aria-labelledby={shown ? "rp-chosen" : undefined}
      data-short={guide ? undefined : ""}
      aria-hidden={!shown}
      inert={!shown}
    >
      <header>
        <div>
          <h3 id={shown ? "rp-chosen" : undefined}>
            <Away href={href}>
              {name}
              <MapIcon name="externalLink" />
            </Away>
          </h3>
          <p>{node?.line[locale].replace(/[。.]$/, "")}</p>
        </div>
        {guide ? (
          <CopyButton className="rp-action" label={words.copy} text={guide.prompt[locale]} />
        ) : (
          <Away className="rp-action" href={href}>
            <MapIcon name="externalLink" />
            {words.github}
          </Away>
        )}
      </header>
      {guide && <Guidance guide={guide} />}
    </section>
  );
}

export function RepositoryPanel({
  data,
  chosen,
}: {
  /** null while it has not loaded. */
  data: Data | null;
  chosen: string;
}) {
  if (!data) return <div className="rp-panel" aria-busy="true" />;
  const guided = data.guides.some(({ id }) => id === chosen);
  return (
    <div className="rp-panel">
      {data.guides.map((guide) => (
        <Details key={guide.id} id={guide.id} guide={guide} shown={guide.id === chosen} />
      ))}
      {!guided && <Details key={chosen} id={chosen} shown />}
    </div>
  );
}
