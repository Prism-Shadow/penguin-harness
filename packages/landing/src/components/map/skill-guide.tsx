/** Which Skill for what: three trees by who reads the Skills, similar ones told apart. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { SkillGuide as Guide } from "../../../../docs/map/src/types";
import { Listing } from "./listing";
import { useMapState } from "./state";

export function SkillGuide({ guide }: { guide: readonly Guide[] }) {
  const { locale } = useSiteLocale();
  const { selected, toggle } = useMapState();
  return (
    <div className="guide">
      {guide.map(({ reader, line, skills }) => (
        <section key={reader.en} aria-label={reader[locale]}>
          <h3>{reader[locale]}</h3>
          <p>{line[locale]}</p>
          <Listing
            items={skills.map(({ id, name, href, use, unlike }) => ({
              key: name,
              body: (
                <>
                  {id ? (
                    <button
                      type="button"
                      className="ls-name"
                      aria-pressed={selected === id}
                      onClick={() => toggle(id)}
                    >
                      {name}
                    </button>
                  ) : (
                    <a className="ls-name" href={href} target="_blank" rel="noreferrer">
                      {name}
                    </a>
                  )}
                  <span className="ls-note">{use[locale].replace(/[。.]$/, "")}</span>
                  {unlike?.map(({ name: other, how }) => (
                    <p key={other} className="guide-unlike">
                      <span>≠ {other}</span> {how[locale]}
                    </p>
                  ))}
                </>
              ),
            }))}
          />
        </section>
      ))}
    </div>
  );
}
