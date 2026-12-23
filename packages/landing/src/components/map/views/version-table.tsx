/** The version numbers: who compares each, how it is written, and one read from the code. */
import { RULE_WORDS, VERSIONS } from "../../../lib/map/views/conventions";
import { useDetails } from "../panel";
import { useDiagram } from "./kit";
import { RefRow, RefTable, Values } from "./reference";

const { version, comparedBy, form, example } = RULE_WORDS;

export function VersionTable() {
  const { locale } = useDiagram();
  const details = useDetails(["rules"]);
  return (
    <RefTable heads={[version, comparedBy, form, example]}>
      <tbody>
        {VERSIONS.map((row) => {
          // Of its numbers the ones that are versions: a count of files is none.
          const facts = (details.get(row.id)?.facts ?? []).filter(({ path }) => path);
          return (
            <RefRow
              key={row.id}
              id={row.id}
              cells={[
                [comparedBy, row.comparedBy[locale]],
                [form, <code key="form">{row.form[locale]}</code>],
                [example, facts.length > 0 && <Values facts={facts} bare={facts.length === 1} />],
              ]}
            />
          );
        })}
      </tbody>
    </RefTable>
  );
}
