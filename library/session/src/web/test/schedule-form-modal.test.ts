// @vitest-environment jsdom
/**
 * The scheduled task form (library/session/src/web/schedules/schedule-form-modal.tsx) as one record form under
 * the settings commit model.
 *
 * - Create is always pressable: pressed on an empty form it names each missing field under the
 *   field, with what to put there, and sends nothing; before that press nothing is checked.
 * - Esc, Cancel, a press outside and the × each ask while anything is typed; "keep editing"
 *   leaves the dialog and the typing.
 * - An untouched dialog closes at once.
 * - A created task closes the dialog without asking; its Enabled box is a field of the form,
 *   sent with Create.
 * - A refused create keeps the dialog open with the reason under the form, still unsaved.
 * - Editing: Save is held while nothing differs from the task; flipping Enabled is a change that
 *   waits for Save (nothing is written on the click), and a prompt cleared is named on Save.
 * - In a Project with no default model, a task that would start a new Session names its model:
 *   Create says so under the model, and sends nothing.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement as h, useState } from "react";
import type { ScheduleItem } from "@prismshadow/penguin-server/api";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { ScheduleFormModal } from "@prismshadow/penguin-library-session/web/schedules/schedule-form-modal";
import {
  AGENT_ID,
  agentConfig,
  agentServer,
  buttonIn,
  fieldIn,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const DAILY: ScheduleItem = {
  name: "daily",
  prompt: "Write the report.",
  enabled: true,
  startAt: "2026-10-11T01:00:00.000Z",
  period: "1d",
  status: "active",
  queued: false,
};

function Harness({ editing, onSaved }: { editing: ScheduleItem | null; onSaved: () => void }) {
  const [open, setOpen] = useState(true);
  return h(ScheduleFormModal, {
    open,
    agentId: AGENT_ID,
    editing,
    onClose: () => setOpen(false),
    onSaved,
  });
}

async function openForm(
  editing: ScheduleItem | null = null,
  options: Parameters<typeof agentServer>[1] = {},
) {
  const server = agentServer(agentConfig(), options);
  const onSaved = vi.fn();
  await mountAgentApp(h(Harness, { editing, onSaved }), { at: `/agents/${AGENT_ID}` });
  await waitFor(() => dialogs().length === 1);
  return { server, onSaved };
}

/** Escape from inside the dialog, where the kit's dialog listens for it. */
async function pressEscape() {
  const inside = document.activeElement ?? topDialog();
  await act(async () => {
    inside.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
}

/** A press on the kit dialog's backdrop: what closes it from outside. */
async function pressOutside() {
  const overlays = document.querySelectorAll('[data-slot="dialog-overlay"]');
  const top = overlays[overlays.length - 1];
  if (top === undefined) throw new Error("no dialog overlay on screen");
  await act(async () => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"])
      top.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
  });
}

/**
 * Sets the kit's date-and-time picker labelled `title` to today at `hour`:`minute`: open it,
 * press Today, open the time pill and type the hour (and the day period on a 12-hour clock) and
 * the minute on the wheels, then Done. Returns the value it set, `YYYY-MM-DDTHH:mm`.
 */
async function pickTodayAt(title: string, hour: number, minute: number): Promise<string> {
  // The label's own words, before its required mark.
  const label = [...topDialog().querySelectorAll("label")].find(
    (l) => l.firstChild?.textContent?.trim() === title,
  );
  const trigger = label ? document.getElementById(label.htmlFor) : null;
  if (trigger === null) throw new Error(`no picker labelled ${JSON.stringify(title)}`);
  await click(trigger);
  const panel = () => {
    const found = document.querySelector<HTMLElement>('[data-slot="popover-content"]');
    if (found === null) throw new Error("no picker panel open");
    return found;
  };
  const press = async (name: string) => {
    const found = [...panel().querySelectorAll("button")].find((b) => b.textContent === name);
    if (found === undefined) throw new Error(`no ${JSON.stringify(name)} in the picker`);
    await click(found);
  };
  await press("Today");
  const pill = panel().querySelector<HTMLButtonElement>('[data-slot="date-picker-time"]');
  if (pill === null) throw new Error("no time pill under the calendar");
  await click(pill);
  const wheel = (name: string) =>
    panel().querySelector<HTMLElement>(`[role="spinbutton"][aria-label="${name}"]`);
  const keys = async (target: HTMLElement | null, text: string) => {
    if (target === null) throw new Error("no wheel to type on");
    for (const key of text)
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
  };
  const period = wheel("AM or PM");
  await keys(wheel("Hour"), String(period === null ? hour : hour % 12 || 12));
  if (period !== null) await keys(period, hour < 12 ? "a" : "p");
  await keys(wheel("Minute"), String(minute).padStart(2, "0"));
  await press("Done");
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:${pad(minute)}`;
}

const inForm = (title: string) => fieldIn(topDialog(), title);
const verb = (name: string) => buttonIn(topDialog(), name);
const enabledBox = () => topDialog().querySelector<HTMLElement>('[role="checkbox"]')!;
const promptOpen = () => hasButton(en.common.discard);

async function fillRequired(): Promise<string> {
  await type(inForm(en.common.name), "daily_report");
  await type(inForm(en.schedule.prompt), "Write the report.");
  return pickTodayAt(en.schedule.startAt, 9, 0);
}

describe("the scheduled task form", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("checks on Create: an empty form names each missing field and sends nothing", async () => {
    const { server } = await openForm();
    expect(verb(en.common.create).disabled).toBe(false);
    await type(inForm(en.common.name), "daily_report");
    // Nothing is checked while typing.
    expect(topDialog().querySelector('[data-slot="field-error"]')).toBeNull();
    await type(inForm(en.common.name), "");
    await click(verb(en.common.create));
    const text = topDialog().textContent ?? "";
    expect(text).toContain(en.schedule.nameRequired);
    expect(text).toContain(en.schedule.promptRequired);
    expect(text).toContain(en.schedule.startRequired);
    expect(topDialog().querySelectorAll('[data-slot="field-error"]')).toHaveLength(3);
    expect(server.writes()).toEqual([]);
    expect(dialogs()).toHaveLength(1);
    // After the press, a field's error goes as soon as it is filled.
    await type(inForm(en.common.name), "daily_report");
    expect(topDialog().textContent).not.toContain(en.schedule.nameRequired);
  });

  it("names a name or period the server refuses on Create, and rechecks them as they change", async () => {
    const { server } = await openForm();
    await type(inForm(en.common.name), "daily report");
    expect(topDialog().textContent).not.toContain(en.schedule.nameInvalid);
    await type(inForm(en.schedule.prompt), "Write the report.");
    await pickTodayAt(en.schedule.startAt, 9, 0);
    await type(inForm(en.schedule.period), "/home/demo");
    await click(verb(en.common.create));
    expect(topDialog().textContent).toContain(en.schedule.nameInvalid);
    expect(topDialog().textContent).toContain(en.schedule.periodInvalid);
    expect(server.writes()).toEqual([]);
    await type(inForm(en.common.name), "daily_report");
    expect(topDialog().textContent).not.toContain(en.schedule.nameInvalid);
    await type(inForm(en.schedule.period), "1m");
    expect(topDialog().textContent).toContain(en.schedule.periodInvalid);
    await type(inForm(en.schedule.period), "12h");
    expect(topDialog().textContent).not.toContain(en.schedule.periodInvalid);
    await click(verb(en.common.create));
    await waitFor(() => dialogs().length === 0);
    expect(server.writes("/schedules")).toHaveLength(1);
  });

  it.each([
    ["Escape", pressEscape],
    ["Cancel", () => click(verb(en.common.cancel))],
    ["a press outside", pressOutside],
    ["the ×", () => click(verb("Close"))],
  ])("asks on %s with anything typed, and keep editing keeps the typing", async (_, leave) => {
    await openForm();
    await type(inForm(en.common.name), "daily_report");
    await leave();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(dialogs()).toHaveLength(1);
    expect(inForm(en.common.name).value).toBe("daily_report");
  });

  it("closes an untouched dialog at once", async () => {
    await openForm();
    await click(verb(en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
  });

  it("creates without asking on the way out, sending the Enabled box with the form", async () => {
    const { server, onSaved } = await openForm();
    const start = await fillRequired();
    await click(enabledBox());
    await click(verb(en.common.create));
    await waitFor(() => dialogs().length === 0);
    expect(promptOpen()).toBe(false);
    expect(hasUnsaved()).toBe(false);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(server.writes("/schedules")).toHaveLength(1);
    expect(server.writes("/schedules")[0]!.body).toMatchObject({
      name: "daily_report",
      prompt: "Write the report.",
      enabled: false,
      // The start the picker was set to, on the reader's clock.
      startAt: new Date(start).toISOString(),
    });
  });

  it("names the model on Create in a Project with no default model", async () => {
    const chat = {
      provider: "deepseek",
      modelId: "deepseek-flash",
      isDefault: false,
      credential: {},
      effective: { apiKeySource: "none" },
    };
    const { server } = await openForm(null, { models: { models: [chat], providers: {} } as never });
    await fillRequired();
    expect(topDialog().textContent).not.toContain(en.schedule.modelRequired);
    await click(verb(en.common.create));
    expect(topDialog().textContent).toContain(en.schedule.modelRequired);
    expect(server.writes()).toEqual([]);
  });

  it("keeps a refused create open with the reason under the form, still unsaved", async () => {
    const { server, onSaved } = await openForm();
    server.refuseNext(400, "invalid_schedule", "the period is not valid");
    await fillRequired();
    await click(verb(en.common.create));
    await waitFor(() => topDialog().textContent?.includes("the period is not valid") === true);
    expect(onSaved).not.toHaveBeenCalled();
    expect(hasUnsaved()).toBe(true);
  });

  it("holds Save on an untouched edit; Enabled waits for Save; a cleared prompt is named on Save", async () => {
    const { server } = await openForm(DAILY);
    expect(verb(en.common.save).disabled).toBe(true);
    await click(enabledBox());
    expect(verb(en.common.save).disabled).toBe(false);
    expect(server.writes()).toEqual([]);
    await click(enabledBox());
    expect(verb(en.common.save).disabled).toBe(true);

    await type(inForm(en.schedule.prompt), "");
    expect(verb(en.common.save).disabled).toBe(false);
    await click(verb(en.common.save));
    expect(topDialog().textContent).toContain(en.schedule.promptRequired);
    expect(server.writes()).toEqual([]);
  });
});
