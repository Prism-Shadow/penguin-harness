/**
 * The public repositories. The ones to contribute to are a list: what goes in, how it reaches
 * people and which Skill to develop with, each with a prompt to begin with; one at a time opens to
 * its folders. The others have a line each, behind a fold.
 */
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Repositories as Data, Text } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";

type Guide = Data["guides"][number];

const urlOf = (github: string, path: string) =>
  `https://github.com/${github}/${path.endsWith("/") || !/\.\w+$/.test(path) ? "tree" : "blob"}/main/${path}`;

function Away({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** The folders, pages and Skills worth knowing, as they lie in the repository. */
function Folders({ guide }: { guide: Guide }) {
  const { locale } = useSiteLocale();
  const words = S.map.structure.repositories;
  const lines: { path: string; note: Text; github?: string; skill?: string }[] = [
    ...guide.folders,
    ...guide.docs,
    ...guide.skills.map(({ name, ...skill }) => ({ ...skill, skill: name })),
  ];
  const longest = Math.max(...lines.map(({ path }) => path.length));
  return (
    <div className="st-folders" style={{ "--names": `${longest + 5}ch` } as CSSProperties}>
      <p>
        <Away href={`https://github.com/${guide.github}`}>{guide.github}/</Away>
      </p>
      <ul>
        {lines.map((line, index) => {
          const { path, note, github = guide.github } = line;
          return (
            <li key={`${github} ${path}`} className="st-row">
              <span className="st-branches">
                <i data-branch={index === lines.length - 1 ? "last" : "to"} />
              </span>
              <span className="st-text">
                <span className="st-name">
                  <Away href={urlOf(github, path)}>{path}</Away>
                </span>
                <span className="st-note">
                  # {line.skill && <b>Skill </b>}
                  {note[locale]}
                  {github !== guide.github && ` · ${words.elsewhere(github.split("/")[1]!)}`}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Repositories({
  data,
  open,
  onOpen,
}: {
  /** null while it has not loaded. */
  data: Data | null;
  open: string | null;
  onOpen(id: string | null): void;
}) {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const words = S.map.structure.repositories;
  const guides = data?.guides ?? [];
  const others = (data?.groups ?? [])
    .flatMap(({ repositories }) => repositories)
    .filter((id) => !guides.some((guide) => guide.id === id));
  const [unfolded, setUnfolded] = useState(false);
  if (!data) return <div className="st-repos" aria-busy="true" />;
  return (
    <div className="st-repos">
      <div className="st-repo-line st-repo-head" aria-hidden="true">
        <span>{words.name}</span>
        <span>{words.accepts}</span>
        <span>{words.reaches}</span>
        <span>{words.skill}</span>
      </div>
      <ul>
        {guides.map((guide) => {
          const isOpen = guide.id === open;
          const name = guide.github.split("/")[1]!;
          const skill = guide.skills[0];
          return (
            <li key={guide.id} data-open={isOpen ? "" : undefined}>
              <div className="st-repo-line">
                <div>
                  <button
                    type="button"
                    className="st-repo-name"
                    aria-expanded={isOpen}
                    onClick={() => onOpen(isOpen ? null : guide.id)}
                  >
                    <MapIcon name="chevronRight" />
                    <span>{name}</span>
                  </button>
                  <p>{nodes.get(guide.id)?.line[locale]}</p>
                </div>
                <p>
                  <span className="st-label">{words.accepts}</span>
                  {guide.accepts[locale]}
                </p>
                <p>
                  <span className="st-label">{words.reaches}</span>
                  {guide.reaches[locale]}
                </p>
                <p>
                  <span className="st-label">{words.skill}</span>
                  {skill && (
                    <Away href={urlOf(skill.github ?? guide.github, skill.path)}>{skill.name}</Away>
                  )}
                  {guide.skills.length > 1 && <> {words.more(guide.skills.length)}</>}
                </p>
                <CopyButton
                  className="st-copy"
                  icon={<MapIcon name="copy" />}
                  label={words.copy}
                  text={guide.prompt[locale]}
                />
              </div>
              {isOpen && <Folders guide={guide} />}
            </li>
          );
        })}
      </ul>
      <details
        className="st-others"
        open={unfolded || others.includes(open ?? "")}
        onToggle={({ currentTarget }) => setUnfolded(currentTarget.open)}
      >
        <summary>
          <MapIcon name="chevronRight" />
          {words.others(others.length)}
        </summary>
        <ul>
          {others.map((id) => {
            const node = nodes.get(id);
            const title = node?.title[locale] ?? id;
            return (
              <li key={id} data-chosen={id === open ? "" : undefined}>
                <Away href={`https://github.com/Prism-Shadow/${title}`}>{title}</Away>
                <span>{node?.line[locale]}</span>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
