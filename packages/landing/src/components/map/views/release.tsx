/**
 * How does a change reach a user? The form of a GitHub Actions run: a card per run with its file
 * and its trigger, jobs in columns from left to right, a line from each job to what waits for it.
 */
import type { CSSProperties } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { BY_HAND, RELEASE_WORDS, RUNS, release } from "../../../lib/map/views/release";
import type { Run } from "../../../lib/map/views/release";
import type { ViewProps } from "../../../lib/map/views/types";
import { MapIcon } from "../map-icon";
import { Arrows, Box, Diagram, Layer } from "./kit";
import type { Arrow } from "./kit";
import { VersionTable } from "./version-table";
import "./release.css";

function State({ byHand }: { byHand: boolean }) {
  return (
    <span className="mv-release-job-state" data-by={byHand ? "hand" : "auto"}>
      <MapIcon name={byHand ? "user" : "check"} />
    </span>
  );
}

/** A line that passes a column runs under its cards, then turns just before its end. */
const linksOf = ({ cards, needs, planned }: Run): Arrow[] => {
  const cardOf = (id: string) => cards.find(({ jobs }) => jobs.includes(id))!;
  return needs.map(([from, to]) => ({
    from,
    to,
    dashed: planned,
    turn: cardOf(from).row < cardOf(to).row ? "start" : "end",
  }));
};
const LINKS = RUNS.filter((run) => !run.planned).flatMap(linksOf);
const ALL_LINKS = RUNS.flatMap(linksOf);

/** A job has a dot on each side a line reaches. */
const portsOf = ({ needs }: Run, id: string) =>
  [
    needs.some(([, to]) => to === id) && "mv-release-port-in",
    needs.some(([from]) => from === id) && "mv-release-port-out",
  ]
    .filter(Boolean)
    .join(" ");

function RunCard({ run }: { run: Run }) {
  const { locale } = useSiteLocale();
  return (
    <section
      className="mv-release-run"
      data-planned={run.planned ? "" : undefined}
      style={{ "--columns": run.columns } as CSSProperties}
    >
      <header>
        <h3>{run.title[locale]}</h3>
        <p>
          {run.files.join(", ")} <span>on: {run.on}</span>
        </p>
      </header>
      <ol>
        {run.cards.map(({ jobs, column, row }) => (
          <li
            key={jobs[0]}
            className="mv-release-job-card"
            style={{ "--column": column, "--row": row } as CSSProperties}
          >
            {jobs.map((id) => (
              <Box key={id} id={id} className={`mv-release-job ${portsOf(run, id)}`}>
                <State byHand={BY_HAND.has(id)} />
              </Box>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ReleaseView(props: ViewProps) {
  const { locale } = useSiteLocale();
  // A planned job that is chosen shows, whatever the switch says.
  const candidate = props.planned || (props.selected?.startsWith("release:rc-") ?? false);
  return (
    <Diagram id="release" data={release} view={props}>
      <ul className="mv-release-job-key">
        {[true, false].map((byHand) => (
          <li key={String(byHand)}>
            <State byHand={byHand} />
            {(byHand ? RELEASE_WORDS.byHand : RELEASE_WORDS.auto)[locale]}
          </li>
        ))}
      </ul>
      {RUNS.filter((run) => candidate || !run.planned).map((run) => (
        <RunCard key={run.id} run={run} />
      ))}
      <Arrows links={candidate ? ALL_LINKS : LINKS} />
      <Layer id="rules/versions" title={RELEASE_WORDS.versions} tone="outside" className="mv-ref">
        <VersionTable />
      </Layer>
    </Diagram>
  );
}
