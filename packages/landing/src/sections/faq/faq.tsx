/** Questions people ask before they install, as rows that open; the answers are in strings.ts. */
import { S } from "../../lib/strings";
import { DOCS_URL } from "../../lib/links";
import { Phrases } from "../../components/phrases";
import { HomeSection } from "../../components/section";
import "./faq.css";

export function Faq() {
  const T = S.faq;
  return (
    <HomeSection id="faq" title={T.title}>
      <div className="faq">
        {T.items.map(({ question, answer, page }, index) => (
          <details key={question} open={index === 0}>
            <summary>
              <span>
                <Phrases>{question}</Phrases>
              </span>
              <span className="faq-mark" aria-hidden="true" />
            </summary>
            <p>
              {answer}{" "}
              <a href={`${DOCS_URL}${page.path}`} className="whitespace-nowrap">
                {page.name}
              </a>
            </p>
          </details>
        ))}
      </div>
    </HomeSection>
  );
}
