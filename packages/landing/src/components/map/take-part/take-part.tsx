/**
 * Taking part: three steps to a first change, with the prompt that does the work, and which Skill
 * an Agent uses for what. What a Skill is easily taken for shows when its row is opened.
 */
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Fold, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../../../ui/src/primitives/tabs";
import type { GuideSkill, SkillGuide } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { CopyButton } from "../copy-button";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";
import "./take-part.css";

export interface TakePartProps {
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
  const [reader, setReader] = useState("0");
  const shown = useId();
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
  return (
    <div className="take">
      <ol className="take-steps">
        {step(
          1,
          words.steps.copy,
          <CopyButton className="take-copy" label={words.copy} text={prompt} />,
        )}
        {step(2, words.steps.paste)}
        {step(3, words.steps.say)}
      </ol>
      <button
        type="button"
        className="take-preview"
        aria-expanded={preview}
        aria-controls={shown}
        disabled={prompt === null}
        onClick={() => setPreview(!preview)}
      >
        {words.preview}
        <MapIcon name="chevronDown" />
      </button>
      <Fold open={preview}>
        <pre id={shown} className="take-prompt">
          {prompt}
        </pre>
      </Fold>

      <section aria-labelledby={title} className="take-skills">
        <h3 id={title}>{words.tasks}</h3>
        <p>{words.tasksLine}</p>
        <Tabs value={reader} onValueChange={setReader}>
          <TabsList className="take-readers" aria-label={words.readers}>
            {guide.map(({ reader: one }, index) => (
              <TabsTrigger
                key={one.en}
                value={`${index}`}
                tabIndex={reader === `${index}` ? 0 : -1}
              >
                {one[locale]}
              </TabsTrigger>
            ))}
          </TabsList>
          {guide.map(({ reader: one, line, skills }, index) => (
            <TabsContent key={one.en} value={`${index}`} tabIndex={-1}>
              <p>{line[locale]}</p>
              <ul className="take-tasks">
                {skills.map((skill) => (
                  <Task key={skill.name} skill={skill} />
                ))}
              </ul>
            </TabsContent>
          ))}
        </Tabs>
      </section>
    </div>
  );
}
