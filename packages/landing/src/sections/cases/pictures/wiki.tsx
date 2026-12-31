/**
 * Company files going into a store, the docs site served from it, and a chat whose answer comes
 * from one of its pages and names the file behind it.
 */
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { useCasesCopy } from "../strings";
import {
  ProductWindow,
  Reveal,
  WindowBar,
} from "../../../components/product-window/product-window";
import "./wiki.css";

/** The fact on the page the answer is taken from. */
const ANSWERING = 1;

export function WikiPicture({ step }: { step: number }) {
  const T = useCasesCopy().wiki.art;
  return (
    <div className="wiki">
      <div className="wiki-files">
        {T.files.map((file, i) => (
          <Reveal key={file} on={step >= 1} delay={i * 220} className="wiki-file">
            <SiteGlyph name="file" />
            <span>{file}</span>
          </Reveal>
        ))}
        <span className="wiki-flow" data-on={step >= 2}>
          <SiteGlyph name="arrowDown" />
        </span>
        <Reveal on={step >= 2} className="wiki-store">
          <svg viewBox="0 0 64 60">
            <path d="M6 12v36c0 5 12 9 26 9s26-4 26-9V12" />
            <path d="M6 24c0 5 12 9 26 9s26-4 26-9M6 36c0 5 12 9 26 9s26-4 26-9" />
            <ellipse cx="32" cy="12" rx="26" ry="9" />
          </svg>
          <span>{T.store}</span>
        </Reveal>
      </div>
      <Reveal on={step >= 2} delay={250} className="wiki-site">
        <ProductWindow>
          <WindowBar>{T.site}</WindowBar>
          <div className="wiki-body">
            <ul>
              {T.pages.map((page, i) => (
                <li key={page} data-current={i === 0}>
                  {page}
                </li>
              ))}
            </ul>
            <div className="wiki-page">
              <p className="wiki-search">
                <SiteGlyph name="search" />
                {T.search}
              </p>
              <Reveal on={step >= 3} className="wiki-heading">
                {T.pages[0]}
              </Reveal>
              {T.facts.map((fact, i) => (
                <Reveal key={fact} on={step >= 3} delay={250 + i * 250} className="wiki-fact">
                  <span data-found={i === ANSWERING && step >= 5}>{fact}</span>
                </Reveal>
              ))}
              <Reveal on={step >= 3} delay={750} className="wiki-lines">
                <i />
                <i />
                <i />
              </Reveal>
            </div>
          </div>
        </ProductWindow>
      </Reveal>
      <div className="wiki-chat">
        <Reveal on={step >= 4} className="wiki-ask">
          {T.ask}
        </Reveal>
        <Reveal on={step >= 5} delay={350} className="wiki-answer">
          <p>{T.answer}</p>
          <span>
            <SiteGlyph name="file" />
            {T.source}
          </span>
        </Reveal>
      </div>
    </div>
  );
}
