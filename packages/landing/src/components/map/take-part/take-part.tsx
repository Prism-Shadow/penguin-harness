/**
 * Taking part: three steps to a first change, with the prompt that does the work, and which Skill
 * an Agent uses for what. What a Skill is easily taken for shows when its row is opened.
 */
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Fold, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { GuideSkill, SkillGuide } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";
import { Switch } from "../switch";
import "./take-part.css";

export interface TakePartProps {
  /** Empty while it has not loaded. */
  guide: readonly SkillGuide[];
  /** The setup prompt in the page's language; null while it has not loaded. */
  prompt: string | null;
}

function Task({ skill }: { skill: GuideSkill }) {
  const { locale } = useSiteLocale();
  const { selected, toggle } = useMapState();
  const words = S.map.takePart;
  const [open, setOpen] = useState(false);
  const body = useId();
  const { id, name, href, use, unlike } = skill;
  return (
    <li className="take-task">
      <div>
        <span>{use[locale].replace(/[。.]$/, "")}</span>
        {id ? (
          <button
            type="button"
            className="take-skill"
            aria-pressed={selected === id}
            onClick={() => toggle(id)}
          >
            {name}
          </button>
        ) : (
          <a className="take-skill" href={href} target="_blank" rel="noreferrer">
            {name}
          </a>
        )}
        {unlike && (
          <button
            type="button"
            className="take-more"
            aria-expanded={open}
            aria-controls={body}
            aria-label={words.similar(name)}
            onClick={() => setOpen(!open)}
          >
            <MapIcon name="chevronDown" />
          </button>
        )}
      </div>
      {unlike && (
        <Fold open={open} bodyClassName="take-unlike">
          <div id={body}>
            <p>{words.unlike}</p>
            {unlike.map(({ name: other, how }) => (
              <p key={other}>
                <code>{other}</code> {how[locale]}
              </p>
            ))}
          </div>
        </Fold>
      )}
    </li>
  );
}

export function TakePart({ guide, prompt }: TakePartProps) {
  const { locale } = useSiteLocale();
  const words = S.map.takePart;
  const [preview, setPreview] = useState(false);
  const [chosen, setChosen] = useState(0);
  const title = useId();
  const step = (
    number: number,
    { title, line }: { title: string; line: string },
    more?: ReactNode,
  ) => (
    <li>
      <span className="take-number" aria-hidden="true">
        {number}
      </span>
      <div>
        <h3>{title}</h3>
        <p>{line}</p>
        {more}
      </div>
    </li>
  );
  const shown = guide[chosen];
  const skills = shown?.skills ?? [];
  const half = Math.ceil(skills.length / 2);
  return (
    <div className="take">
      <ol className="take-steps">
        {step(
          1,
          words.steps.copy,
          <>
            <CopyButton className="map-copy take-copy" label={words.copy} text={prompt} />
            <button
              type="button"
              className="take-preview"
              aria-expanded={preview}
              disabled={prompt === null}
              onClick={() => setPreview(!preview)}
            >
              {words.preview}
              <MapIcon name="chevronDown" />
            </button>
          </>,
        )}
        {preview && (
          <li className="take-prompt">
            <pre>{prompt}</pre>
          </li>
        )}
        {step(2, words.steps.paste)}
        {step(3, words.steps.say)}
      </ol>

      {shown && (
        <section aria-labelledby={title} className="take-skills">
          <h3 id={title}>{words.tasks}</h3>
          <p>{words.tasksLine}</p>
          <Switch
            label={words.readers}
            options={guide.map(({ reader }, index) => ({ id: `${index}`, title: reader[locale] }))}
            value={`${chosen}`}
            onChange={(index) => setChosen(Number(index))}
            className="take-reader"
          >
            <p>{shown.line[locale]}</p>
            {/* Two lists, so that a row that opens moves only what is below it. */}
            <div className="take-tasks" key={chosen}>
              {[skills.slice(0, half), skills.slice(half)].map((part, index) => (
                <ul key={index}>
                  {part.map((skill) => (
                    <Task key={skill.name} skill={skill} />
                  ))}
                </ul>
              ))}
            </div>
          </Switch>
        </section>
      )}
    </div>
  );
}
