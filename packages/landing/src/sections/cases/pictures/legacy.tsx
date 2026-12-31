/**
 * A diff that adds bulk export to an old file, and the report of its tests: the old call breaks
 * first, the diff gets the line that keeps it, and the report turns green.
 */
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { useCasesCopy } from "../strings";
import {
  after,
  ProductWindow,
  Reveal,
  WindowBar,
} from "../../../components/product-window/product-window";
import "./legacy.css";

/** The runs drawn on each line of the report. */
const RUNS = 9;
/** The report's line about the old call, and which of its runs fail before the fix. */
const OLD_CALL = 1;
const FAILED = [2, 5, 6];

export function LegacyPicture({ step }: { step: number }) {
  const T = useCasesCopy().legacy.art;
  const fixed = step >= 4;
  return (
    <div className="legacy">
      <Reveal on={step >= 1} className="legacy-code">
        <ProductWindow>
          <WindowBar>export.js</WindowBar>
          <pre>
            <Code>{"function load(id) {"}</Code>
            <Code>{"  return db.find(id);"}</Code>
            <Code>{"}"}</Code>
            <Code> </Code>
            <Code kind="old" on={step >= 2}>
              {"function exportOne(id) {"}
            </Code>
            <Code kind="old" on={step >= 2} delay={80}>
              {"  return toCsv(load(id));"}
            </Code>
            <Code kind="old" on={step >= 2} delay={160}>
              {"}"}
            </Code>
            <Code kind="new" on={step >= 2} delay={450}>
              {"function exportAll(ids) {"}
            </Code>
            <Code kind="new" on={step >= 2} delay={600}>
              {"  return ids.map(load).map(toCsv);"}
            </Code>
            <Code kind="new" on={step >= 2} delay={750}>
              {"}"}
            </Code>
            <Code kind="new" on={fixed}>{`// ${T.keep}`}</Code>
            <Code kind="new" on={fixed} delay={150}>
              {"const exportOne = (id) =>"}
            </Code>
            <Code kind="new" on={fixed} delay={300}>
              {"  exportAll([id])[0];"}
            </Code>
          </pre>
        </ProductWindow>
      </Reveal>
      <Reveal on={step >= 3} className="legacy-report">
        <p className="legacy-report-title">
          <SiteGlyph name="clipboard" />
          {T.report}
        </p>
        <ul>
          {T.rows.map((row, i) => (
            <li key={row}>
              <span>{row}</span>
              <span className="legacy-runs">
                {Array.from({ length: RUNS }, (_, run) => (
                  <i
                    key={run}
                    data-on={step >= 3}
                    data-failed={i === OLD_CALL && FAILED.includes(run) && !fixed}
                    style={after(250 + i * 90 + run * 60)}
                  />
                ))}
              </span>
            </li>
          ))}
        </ul>
        <Reveal on={step >= 5} className="legacy-verdict">
          <SiteGlyph name="check" strokeWidth={2.5} />
          {T.verdict}
        </Reveal>
      </Reveal>
    </div>
  );
}

/** A line of the file: there from the start, taken away, or added. */
function Code({
  kind,
  on = true,
  delay = 0,
  children,
}: {
  kind?: "old" | "new";
  on?: boolean;
  delay?: number;
  children: string;
}) {
  return (
    <code data-kind={kind} data-on={on} style={after(delay)}>
      <b>{kind === "old" ? "-" : kind === "new" ? "+" : " "}</b>
      <span>{children}</span>
    </code>
  );
}
