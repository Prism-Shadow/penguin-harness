/**
 * A model that cannot see hands a picture to a tool, a model that can looks at it, and a sentence
 * comes back. The other tools stand beside the eye: they work the same way.
 */
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { MapIcon } from "../map-icon";
import { Arrow, Box, Harness, Lane, useWords } from "./parts";
import "./any-model.css";

const WORDS = {
  zh: {
    model: "模型",
    blind: "看不了图",
    tools: "工具",
    text: "「冰上的企鹅」",
    seeing: "视觉模型",
    others: "看图、搜索、读网页、写文字、画图、做视频、朗读、听录音，都用同样的办法。",
  },
  en: {
    model: "Model",
    blind: "Cannot see",
    tools: "Tools",
    text: "“A penguin on ice”",
    seeing: "Vision model",
    others:
      "Reading a picture, searching, reading a page, writing, drawing, making video, speaking and transcribing all work this way.",
  },
};
/** The eight tools of plugins/multimodal-tools; the first is the one that is drawn. */
const TOOLS: readonly IconName[] = [
  "eye",
  "search",
  "bookOpen",
  "penLine",
  "image",
  "play",
  "speaker",
  "microphone",
];

/** What the model is shown and cannot see. */
function Picture() {
  return (
    <svg className="dg-am-picture" viewBox="0 0 96 64" aria-hidden="true">
      <rect className="dg-am-sky" x=".75" y=".75" width="94.5" height="62.5" rx="8" />
      <circle className="dg-am-ice" cx="74" cy="17" r="7" />
      <path
        className="dg-am-ice"
        d="M.75 49Q26 42 48 47T95.25 45V55.25A8 8 0 0 1 87.25 63.25H8.75A8 8 0 0 1 .75 55.25Z"
      />
      <path
        className="dg-am-bird"
        d="M41 12C33.5 12 31 18 31 24C31 29 28 33 28 40C28 47 33 51 41 51S54 47 54 40C54 33 51 29 51 24C51 18 48.5 12 41 12Z"
      />
      <path
        className="dg-am-white"
        d="M41 28C36 28 33.5 34 33.5 40C33.5 45.5 37 48.5 41 48.5S48.5 45.5 48.5 40C48.5 34 46 28 41 28Z"
      />
      <path className="dg-am-white" d="M38 21h.01M44 21h.01" />
      <path className="dg-am-beak" d="M38.5 24.5H43.5L41 28Z" />
      <rect className="dg-am-frame" x=".75" y=".75" width="94.5" height="62.5" rx="8" />
    </svg>
  );
}

export function AnyModel() {
  const words = useWords(WORDS);
  return (
    <Harness>
      <div className="dg-loop dg-am">
        <Box title={words.model} note={words.blind} icon="eyeOff" className="dg-side" />
        <div className="dg-lanes">
          <Lane to="right" tone="accent">
            <Picture />
          </Lane>
          <Lane to="left" tone="accent">
            <Box tone="accent" title={words.text} />
          </Lane>
        </div>
        <Box title={words.tools} className="dg-side">
          <span className="dg-am-tools" role="img" aria-label={words.others}>
            {TOOLS.map((name, index) => (
              <i key={name} data-tone={index === 0 ? "accent" : undefined}>
                <MapIcon name={name} />
              </i>
            ))}
          </span>
        </Box>
        <div className="dg-lanes">
          <Arrow to="right" tone="accent" />
          <Arrow to="left" tone="accent" />
        </div>
        <Box title={words.seeing} icon="eye" tone="accent" className="dg-side dg-am-seeing" />
      </div>
    </Harness>
  );
}
