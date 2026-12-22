import { describe, expect, it } from "vitest";
import {
  asksReader,
  choiceText,
  formText,
  missingInForm,
  parseFloe,
  readChoiceText,
  readFormText,
  resolve,
  scopeOf,
  type FloeChanges,
  type FloeElement,
  type FloeLang,
} from "../src/index.js";

const FORM = `<Form title="Trip">
<Row>
<Input label="City" bind="city" required />
<Slider label="Budget" bind="budget" min={100} max={5000} step={100} format="usd" />
</Row>
<Choice label="Sights" bind="sights" multiple options={["Parks", "Food, drink", "Art"]} />
<Select label="Pace" bind="pace" options={[{value: 1, label: "Slow"}, {value: 2, label: "Fast"}]} />
<Toggle label="Step-free" bind="step_free" />
<Input label="Notes" bind="notes" type="long" />
</Form>`;

const doc = parseFloe(FORM);
const form = doc.nodes[0] as FloeElement;
const ANSWERS: FloeChanges = {
  city: "Boston",
  budget: 1200,
  sights: ["Food, drink", "Art"],
  pace: 2,
  step_free: true,
  notes: "Two kids\nNo stairs",
};

describe("a filled form", () => {
  it("reads like something a person typed, without the empty answers", () => {
    expect(formText(form, scopeOf(doc, { city: "Boston", pace: 1 }), "en")).toBe(
      "City: Boston\nBudget: $100\nPace: Slow\nStep-free: No",
    );
    expect(formText(form, scopeOf(doc, { city: "波士顿", step_free: true }), "zh")).toBe(
      "City：波士顿\nBudget：$100\nStep-free：是",
    );
  });

  it.each<FloeLang>(["en", "zh"])("comes back from the sent message (%s)", (lang) => {
    const text = formText(form, scopeOf(doc, ANSWERS), lang);
    expect(readFormText(form, scopeOf(doc), text)).toEqual(ANSWERS);
  });

  it("comes back from a message the reader edited, without what the form would not take", () => {
    const message = "Hello!\nPace: Sideways\nCity: Austin\nThanks";
    expect(readFormText(form, scopeOf(doc), message)).toEqual({ city: "Austin" });
    expect(readFormText(form, scopeOf(doc), "Never mind.")).toBeNull();
  });

  it("knows which required answers are missing", () => {
    expect(missingInForm(form, scopeOf(doc))).toEqual(["0.0.0"]);
    expect(missingInForm(form, scopeOf(doc, { city: "Boston" }))).toEqual([]);
  });
});

describe("a choice", () => {
  const options = '<Choice label="Which?" options={["SQLite", "Postgres"]} />';
  const choice = parseFloe(options).nodes[0] as FloeElement<"Choice">;
  const { props } = resolve(choice, scopeOf(parseFloe(options)));

  it("asks the reader when it drives nothing in the reply", () => {
    expect(asksReader(choice, false)).toBe(true);
    expect(asksReader(choice, true)).toBe(false);
    const bound = parseFloe('<Choice bind="db" options={["A"]} />').nodes[0] as FloeElement;
    expect(asksReader(bound, false)).toBe(false);
  });

  it("puts the option in the message and finds it there again", () => {
    expect(choiceText(props, ["Postgres"], "en")).toBe("Postgres");
    expect(readChoiceText(props, " Postgres ")).toEqual(["Postgres"]);
    expect(readChoiceText(props, "Postgres, SQLite")).toBeNull();
    expect(readChoiceText(props, "Postgres is overkill")).toBeNull();
  });
});
