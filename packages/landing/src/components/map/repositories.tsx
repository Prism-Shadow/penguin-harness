/**
 * The public repositories: all of them by purpose, and for the core ones what goes in, which Skill
 * to develop with and how a change reaches its users, each with a prompt to begin with.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Repositories as Data } from "../../../../docs/map/src/types";
import { S } from "../../lib/strings";
import { CopyButton } from "./copy-button";
import { Listing } from "./listing";
import type { ListingItem } from "./listing";
import { useMapState } from "./state";

const github = (repository: string, path: string) =>
  `https://github.com/${repository}/${path.endsWith("/") || !/\.\w+$/.test(path) ? "tree" : "blob"}/main/${path}`;

export function Repositories({ data }: { data: Data }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const words = S.map.repos;
  const name = (id: string, className = "ls-name") => (
    <button
      type="button"
      className={className}
      aria-pressed={selected === id}
      onClick={() => toggle(id)}
    >
      {nodes.get(id)?.title[locale] ?? id.split("/").pop()}
    </button>
  );
  const away = (href: string, text: string) => (
    <a className="ls-name" href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
  return (
    <div className="repos">
      <section aria-label={words.all}>
        <p className="ls-root">Prism-Shadow/</p>
        <Listing
          items={data.groups.map((group) => ({
            key: group.id,
            body: <b>{group.title[locale]}</b>,
            children: group.repositories.map((id) => ({
              key: id,
              body: (
                <>
                  {name(id)}
                  <span className="ls-note">
                    {nodes.get(id)?.line[locale].replace(/[。.]$/, "")}
                  </span>
                </>
              ),
            })),
          }))}
        />
      </section>
      <div className="repos-core">
        {data.guides.map((guide) => {
          const line = (key: string, link: ReturnType<typeof away>, note: string): ListingItem => ({
            key,
            body: (
              <>
                {link}
                <span className="ls-note">{note}</span>
              </>
            ),
          });
          const repository = guide.github.split("/")[1]!;
          return (
            <section key={guide.id} aria-label={repository}>
              <h3>
                {name(guide.id, "ls-root")}
                <CopyButton className="ls-copy" label={words.copy} text={guide.prompt[locale]} />
              </h3>
              <p>{guide.accepts[locale]}</p>
              <Listing
                items={[
                  ...guide.folders.map(({ path, note }) =>
                    line(path, away(github(guide.github, path), path), note[locale]),
                  ),
                  ...guide.docs.map(({ path, note, github: other }) =>
                    line(
                      `doc ${path}`,
                      away(github(other ?? guide.github, path), path.split("/").pop()!),
                      note[locale],
                    ),
                  ),
                  ...guide.skills.map(({ name: skill, path, note, github: other }) =>
                    line(
                      `skill ${path}`,
                      <>
                        <span className="ls-kind">Skill </span>
                        {away(github(other ?? guide.github, path), skill)}
                      </>,
                      note[locale],
                    ),
                  ),
                  { key: "reaches", arrow: true, body: guide.reaches[locale] },
                ]}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
