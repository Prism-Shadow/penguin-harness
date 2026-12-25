// @vitest-environment jsdom
/**
 * The scheduled task form (library/session/src/web/schedules/schedule-form-modal.tsx) as one record form under
 * the settings commit model.
 *
 * - It opens as a daily task at nine: only what to do is missing, and Create says so under the
 *   field and sends nothing; before that press nothing is checked.
 * - A created task is named after its words, switched on, and starts at its next run.
 * - Workdays are offered only where the server says it knows days of the week.
 * - Esc, Cancel, a press outside and the × each ask while anything is typed; "keep editing"
 *   leaves the dialog and the typing.
 * - An untouched dialog closes at once.
 * - A refused create keeps the dialog open with the reason under the form, still unsaved.
 * - Editing: Save is held while nothing differs from the task; a time nobody touched goes back as
 *   it was written, and a task that is off stays off.
 * - In a Project with no default model, a task that would start a new Session names its model:
 *   Create says so under the model, and sends nothing.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement as h, useState } from "react";
import type { ScheduleItem } from "@prismshadow/penguin-server/api";
import { hasUnsaved } from "@prismshadow/penguin-kit";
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

const inForm = (title: string) => fieldIn(topDialog(), title);
const verb = (name: string) => buttonIn(topDialog(), name);
/** The form has heard which names are taken and whether the server knows days. */
const listed = (server: ReturnType<typeof agentServer>) =>
  waitFor(() => server.requests().some((r) => r.method === "GET" && r.path.endsWith("/schedules")));
/** Chooses `option` in the select named `name`. */
async function choose(name: string, option: string) {
  const label = [...topDialog().querySelectorAll("label")].find((l) => l.textContent === name);
  await click(document.getElementById(label!.htmlFor)!);
  await waitFor(() => options().length > 0);
  // As a mouse does, down and then click: a click alone counts only on the option in highlight.
  const row = options().find((o) => o.textContent === option)!;
  await act(async () => void row.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
  await click(row);
}
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const promptOpen = () => hasButton(en.common.discard);

describe("the scheduled task form", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("asks what to do on Create, and sends nothing until it is said", async () => {
    const { server } = await openForm();
    expect(verb(en.common.create).disabled).toBe(false);
    expect(topDialog().querySelector('[data-slot="field-error"]')).toBeNull();
    await click(verb(en.common.create));
    expect(topDialog().textContent).toContain(en.schedule.promptRequired);
    expect(topDialog().querySelectorAll('[data-slot="field-error"]')).toHaveLength(1);
    expect(server.writes()).toEqual([]);
    // After the press, the error goes as soon as the field is filled.
    await type(inForm(en.schedule.prompt), "Write the report.");
    expect(topDialog().textContent).not.toContain(en.schedule.promptRequired);
  });

  it("creates a daily task from its words alone, named after them, and switched on", async () => {
    const { server, onSaved } = await openForm();
    await type(inForm(en.schedule.prompt), "Write the report.");
    await click(verb(en.common.create));
    await waitFor(() => dialogs().length === 0);
    expect(promptOpen()).toBe(false);
    expect(hasUnsaved()).toBe(false);
    expect(onSaved).toHaveBeenCalledTimes(1);
    const [write] = server.writes("/schedules");
    expect(write!.body).toMatchObject({
      name: "write-the-report",
      prompt: "Write the report.",
      enabled: true,
      period: "1d",
    });
    const start = new Date((write!.body as { startAt: string }).startAt);
    expect(start.getTime()).toBeGreaterThan(Date.now());
    expect([start.getHours(), start.getMinutes()]).toEqual([9, 0]);
  });

  it("offers workdays only where the server says it knows days of the week", async () => {
    const { server } = await openForm();
    await type(inForm(en.schedule.prompt), "Write the report.");
    await listed(server);
    await choose(en.schedule.when.label, en.schedule.when.repeats.workdays);
    expect(topDialog().textContent).toContain("Next:");
    await click(verb(en.common.create));
    await waitFor(() => dialogs().length === 0);
    expect(server.writes("/schedules")[0]!.body).toMatchObject({
      period: "1d",
      days: ["mon", "tue", "wed", "thu", "fri"],
    });
  });

  it("says nothing of the next run while the interval is empty, only what is missing", async () => {
    const { server } = await openForm();
    await type(inForm(en.schedule.prompt), "Write the report.");
    await choose(en.schedule.when.label, en.schedule.when.repeats.every);
    expect(topDialog().textContent).toContain("Next:");
    const count = topDialog().querySelector<HTMLInputElement>(
      `input[aria-label="${en.schedule.when.count}"]`,
    )!;
    await type(count, "");
    await click(verb(en.common.create));
    expect(topDialog().textContent).toContain(en.schedule.when.problems.period);
    expect(topDialog().textContent).not.toContain(en.schedule.when.noNext);
    expect(topDialog().textContent).not.toContain("Next:");
    expect(server.writes()).toEqual([]);
  });

  it("offers no workdays on an older server, which would run them every day", async () => {
    const { server } = await openForm(null, { schedulesKnowDays: false });
    await listed(server);
    await click(topDialog().querySelector('[role="combobox"]')!);
    await waitFor(() => options().length > 0);
    expect(options().map((o) => o.textContent)).toEqual(
      (["once", "daily", "weekly", "every"] as const).map((r) => en.schedule.when.repeats[r]),
    );
  });

  it.each([
    ["Escape", pressEscape],
    ["Cancel", () => click(verb(en.common.cancel))],
    ["a press outside", pressOutside],
    ["the ×", () => click(verb("Close"))],
  ])("asks on %s with anything typed, and keep editing keeps the typing", async (_, leave) => {
    await openForm();
    await type(inForm(en.schedule.prompt), "Write the report.");
    await leave();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(dialogs()).toHaveLength(1);
    expect(inForm(en.schedule.prompt).value).toBe("Write the report.");
  });

  it("closes an untouched dialog at once", async () => {
    await openForm();
    await click(verb(en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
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
    await type(inForm(en.schedule.prompt), "Write the report.");
    expect(topDialog().textContent).not.toContain(en.schedule.modelRequired);
    await click(verb(en.common.create));
    expect(topDialog().textContent).toContain(en.schedule.modelRequired);
    expect(server.writes()).toEqual([]);
  });

  it("keeps a refused create open with the reason under the form, still unsaved", async () => {
    const { server, onSaved } = await openForm();
    server.refuseNext(400, "invalid_schedule", "the period is not valid");
    await type(inForm(en.schedule.prompt), "Write the report.");
    await click(verb(en.common.create));
    await waitFor(() => topDialog().textContent?.includes("the period is not valid") === true);
    expect(onSaved).not.toHaveBeenCalled();
    expect(hasUnsaved()).toBe(true);
  });

  it("holds Save on an untouched edit, and names a cleared prompt on Save", async () => {
    const { server } = await openForm(DAILY);
    expect(verb(en.common.save).disabled).toBe(true);
    await type(inForm(en.schedule.prompt), "");
    expect(verb(en.common.save).disabled).toBe(false);
    await click(verb(en.common.save));
    expect(topDialog().textContent).toContain(en.schedule.promptRequired);
    expect(server.writes()).toEqual([]);
  });

  it("sends a time nobody touched back as it was written, and keeps a switched-off task off", async () => {
    const stored: ScheduleItem = {
      ...DAILY,
      enabled: false,
      startAt: "2026-10-11T01:00:30+08:00",
      days: ["mon", "fri"],
    };
    const { server } = await openForm(stored, { schedules: [{ item: stored }] });
    await type(inForm(en.schedule.prompt), "Write a longer report.");
    await click(verb(en.common.save));
    await waitFor(() => dialogs().length === 0);
    expect(server.writes("/schedules/daily")[0]!.body).toMatchObject({
      prompt: "Write a longer report.",
      enabled: false,
      startAt: "2026-10-11T01:00:30+08:00",
      period: "1d",
      days: ["mon", "fri"],
    });
  });
});
