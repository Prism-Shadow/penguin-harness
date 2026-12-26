// One composition as a page of an app shows it: ?name=<composition>&state=<state>
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import { AppTitleRow, PageFrame } from "@prismshadow/penguin-kit";
import { Example as AskAgent } from "./ask-agent.js";
import { Example as DetailHead } from "./detail-head.js";
import { Example as EditDialog } from "./edit-dialog.js";
import { Example as FiguresChart } from "./figures-chart.js";
import { Example as FilterList } from "./filter-list.js";
import { Example as ListAndDetail } from "./list-and-detail.js";
import { Example as SettingsGroups } from "./settings-groups.js";
import { Example as SetupChecklist } from "./setup-checklist.js";
import { Example as Steps } from "./steps.js";
import { Example as UploadFiles } from "./upload-files.js";

const LONG =
  "Kunstgewerbemuseum/Ausstellungsbeleuchtung_2026-final-final(3).pdf und ein sehr langer Name, der nicht aufhört";
const nothing = () => {};
const fails = () => Promise.reject(new Error("offline"));

/** What each composition is given to show a state; `data` is its own example. */
const STATES: Record<string, Record<string, ReactNode>> = {
  "ask-agent": {
    data: <AskAgent />,
    empty: <AskAgent jobs={[]} />,
    loading: <AskAgent jobs={null} />,
    failed: <AskAgent jobs={null} failed />,
    long: (
      <AskAgent
        jobs={[
          {
            id: "1",
            question: `${LONG} `.repeat(6),
            status: "completed",
            startedAt: 0,
            text: LONG,
          },
        ]}
      />
    ),
    refused: <AskAgent ask={fails} retry={fails} stop={fails} />,
  },
  "edit-dialog": {
    data: <EditDialog />,
    refused: <EditDialog save={() => Promise.reject(new Error("taken"))} />,
    failed: <EditDialog save={fails} />,
  },
  "list-and-detail": {
    data: <ListAndDetail />,
    empty: <ListAndDetail recipes={[]} />,
    loading: <ListAndDetail recipes={null} />,
    failed: <ListAndDetail recipes={null} failed />,
    long: (
      <ListAndDetail
        recipes={[
          { id: "1", name: LONG, kind: "dessert", minutes: 1200, needs: [LONG, "A"], text: LONG },
        ]}
      />
    ),
  },
  "setup-checklist": {
    data: <SetupChecklist />,
    empty: <SetupChecklist done={[]} />,
    loading: <SetupChecklist done={null} />,
    failed: <SetupChecklist done={null} failed />,
  },
  steps: {
    data: <Steps />,
    long: <Steps start={{ name: LONG, place: LONG, day: "2027-01-31", seats: 9999 }} />,
    failed: (
      <Steps start={{ name: "Clay", place: "", day: "2027-01-31", seats: 8 }} create={fails} />
    ),
  },
  "upload-files": {
    data: <UploadFiles />,
    empty: <UploadFiles files={[]} />,
    loading: <UploadFiles files={null} />,
    failed: <UploadFiles files={null} failed />,
    long: (
      <UploadFiles files={[{ id: "1", name: `${LONG}.pdf`, size: 19_900_000, at: "2027-01-31" }]} />
    ),
  },
  "detail-head": {
    data: <DetailHead />,
    empty: <DetailHead project={undefined} />,
    loading: <DetailHead project={null} />,
    failed: <DetailHead project={null} failed />,
    long: (
      <DetailHead
        project={{
          name: LONG,
          kind: "repair",
          done: true,
          due: "2027-01-31",
          customer: LONG,
          budget: 1234567,
        }}
      />
    ),
    refused: <DetailHead setDone={fails} remove={fails} />,
  },
  "figures-chart": {
    data: <FiguresChart />,
    empty: <FiguresChart sales={[]} />,
    loading: <FiguresChart sales={null} />,
    failed: <FiguresChart sales={null} failed />,
    long: <FiguresChart sales={[{ day: "2020-01-01", kind: "shop", amount: 1 }]} />,
  },
  "settings-groups": {
    data: <SettingsGroups />,
    empty: (
      <SettingsGroups settings={{ name: "", days: null, currency: "EUR", reminders: false }} />
    ),
    loading: <SettingsGroups settings={null} />,
    failed: <SettingsGroups settings={null} failed />,
    long: <SettingsGroups settings={{ name: LONG, days: 90, currency: "CNY", reminders: true }} />,
    refused: <SettingsGroups save={fails} />,
  },
  "filter-list": {
    data: <FilterList />,
    empty: <FilterList expenses={[]} />,
    loading: <FilterList expenses={null} />,
    failed: <FilterList expenses={null} failed />,
    long: (
      <FilterList
        expenses={[
          {
            id: "1",
            name: LONG,
            kind: "office",
            day: "2027-01-31",
            amount: 1234567.89,
            paid: true,
          },
        ]}
      />
    ),
    refused: <FilterList pay={fails} remove={fails} />,
  },
};

const asked = new URLSearchParams(location.search);
const name = asked.get("name");

createRoot(document.getElementById("root")!).render(
  name ? (
    <div className="flex h-dvh flex-col">
      <AppTitleRow
        title={name}
        buttons={[{ id: "open", label: "Open", primary: false, onPress: nothing }]}
      />
      <PageFrame>{STATES[name]?.[asked.get("state") ?? "data"]}</PageFrame>
    </div>
  ) : (
    // Every state of every one, for the test that none of them breaks.
    Object.entries(STATES).flatMap(([name, states]) =>
      Object.entries(states).map(([state, drawn]) => (
        <section key={`${name} ${state}`} title={`${name} ${state}`}>
          {drawn}
        </section>
      )),
    )
  ),
);
