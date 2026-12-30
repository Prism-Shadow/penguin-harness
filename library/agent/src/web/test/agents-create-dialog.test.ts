// @vitest-environment jsdom
/**
 * The Create Agent dialog.
 *
 * - Create says what is missing and sends nothing; a refused one keeps the typing.
 * - Leaving asks while anything is typed; after a create nothing is unsaved.
 * - A plugin that starts a program on the server is asked about first, with its command.
 * - On a machine the Agent is made there, from that machine's library, and this server is not written.
 *   What was picked from the other library is left out.
 * - An unticked default plugin stays out.
 * - Closed while the request runs, it goes nowhere. A failure is still said, and the next opening has
 *   what was typed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement as h, Fragment, useState } from "react";
import { useNavigate } from "react-router";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { CreateAgentDialog } from "@prismshadow/penguin-library-agent/web/agents/create-agent-dialog";
import type {
  LocationChoice,
  PluginPickItem,
} from "@prismshadow/penguin-library-agent/web/agents/create-agent-dialog";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import {
  PROJECT_ID,
  agentServer,
  buttonIn,
  fieldIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { pressOption } from "@prismshadow/penguin-web/test-helpers/agent-card";
import { toasts } from "@prismshadow/penguin-web/test-helpers/agent-plugins";

/** Escape from where the focus is: the kit dialog listens on the document. */
async function pressEscape() {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  await settle();
}

/** A library plugin whose MCP server is a command this server runs. */
const MAIL = {
  name: "mail",
  description: "Mail tools",
  version: "1.0.0",
  title: "Mail tools",
  skills: [],
  hooks: [],
  mcpServers: [
    {
      name: "mail",
      transport: "stdio",
      target: "node mail-server.js",
      setup: [],
      oauth: false,
      signIn: false,
    },
  ],
} as unknown as PluginItem;

/** A plugin of the machine's own library, which this server's does not have. */
const GPU_TOOLS = {
  name: "gpu-tools",
  description: "CUDA helpers",
  version: "1.0.0",
  title: "GPU tools",
  skills: [],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

const GPU_MACHINE = {
  machineId: "gpu1",
  alias: "gpu-box",
  agents: ["default_agent"],
  library: [GPU_TOOLS],
};

/** The page's part: closes the dialog and goes on to the new Agent at once, on its machine. */
function Harness({
  library = [],
  machines = [],
}: {
  library?: PluginPickItem[];
  machines?: LocationChoice[];
}) {
  const [open, setOpen] = useState(true);
  const navigate = useNavigate();
  const again = h("button", { onClick: () => setOpen(true) }, "Open again");
  const dialog = h(CreateAgentDialog, {
    open,
    projectId: PROJECT_ID,
    library,
    libraryError: null,
    machines,
    onClose: () => setOpen(false),
    onCreated: async (agentId, machineId, _agent, away) => {
      if (away) return;
      setOpen(false);
      navigate(machineId === null ? "/agents" : `/agents/${agentId}?machine=${machineId}`);
    },
  });
  return h(Fragment, null, again, dialog);
}

/** The dialog over this server's `library`, offered as the Agents page offers it. */
async function openCreate(library: PluginItem[] = [], machines: LocationChoice[] = []) {
  const server = agentServer(undefined, { machines: [GPU_MACHINE], library });
  const router = await mountAgentApp(h(Harness, { library, machines }), {
    route: "/create",
    at: "/create",
  });
  await waitFor(() => dialogs().length === 1);
  return { server, router };
}

const GPU_CHOICE: LocationChoice = { value: "gpu1", label: "gpu-box" };

/** The library's two default-install plugins, beside one that is not. */
const MODE = (name: string, title: string): PluginItem =>
  ({
    name,
    description: `${title} plugin`,
    version: "1.0.0",
    title,
    skills: [],
    hooks: [],
    mcpServers: [],
    defaultInstall: true,
  }) as unknown as PluginItem;
const WITH_DEFAULTS = [MODE("goal", "Goal Mode"), MODE("plan", "Plan mode"), MAIL];

/** Picks `label` in the dialog's Location dropdown. */
async function pickLocation(label: string) {
  await click(buttonIn(topDialog(), en.agent.createLocation));
  // The list is portaled out of the dialog; its rows are the select's options.
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (b) => b.textContent?.trim() === label,
  );
  if (option === undefined) throw new Error(`no location ${label}`);
  await pressOption(option);
}

/** The trigger names the visible selection and the field, even when the picker is open. */
function pluginsTrigger() {
  const trigger = document.querySelector<HTMLButtonElement>('button[id$="-plugins"]');
  if (!trigger) throw new Error("Missing plugins picker");
  expect(trigger.getAttribute("aria-label")).toBe(
    `${trigger.textContent?.trim()} ${en.agent.createPlugins}`,
  );
  return trigger;
}

/** Opens the plugins picker and toggles the row of `plugin`. */
async function pickPlugin(plugin: string) {
  await click(pluginsTrigger());
  const row = [...document.querySelectorAll('[role="checkbox"]')].find((b) =>
    b.closest('[role="listitem"]')?.textContent?.includes(plugin),
  );
  if (row === undefined) throw new Error(`no plugin ${plugin} on offer`);
  await click(row);
  await closePicker();
}

/** Closes the open plugins picker (a popover over the dialog) from its trigger. */
const closePicker = () => click(pluginsTrigger());

const name = () => fieldIn(topDialog(), en.common.name);
const id = () => fieldIn(topDialog(), en.agent.id);
/** Types the id, which stands folded away under Details. */
async function typeId(text: string) {
  if (!topDialog().textContent!.includes(en.agent.id))
    await click(buttonIn(topDialog(), en.semanticId.details));
  await type(id(), text);
}
const create = () => buttonIn(topDialog(), en.common.create);
const promptOpen = () => hasButton(en.common.discard);

describe("creating an Agent", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("checks the name on Create: an empty form says what to type and sends nothing", async () => {
    const { server } = await openCreate();
    expect(create().disabled).toBe(false);
    await click(create());
    expect(topDialog().textContent).toContain(en.agent.nameRequired);
    expect(name().getAttribute("aria-invalid")).toBe("true");
    expect(topDialog().textContent).not.toContain(en.agent.id);
    expect(server.writes()).toEqual([]);
    expect(dialogs()).toHaveLength(1);
  });

  it("asks on Escape with anything typed, and keep editing keeps the typing", async () => {
    await openCreate();
    await type(name(), "Writer");
    await pressEscape();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(dialogs()).toHaveLength(1);
    expect(name().value).toBe("Writer");
  });

  it("goes on to the new Agent without asking once created", async () => {
    const { server, router } = await openCreate();
    await type(name(), "Writer");
    await typeId("writer");
    await click(create());
    await waitFor(() => whereIs(router) === "/agents");
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
    expect(hasUnsaved()).toBe(false);
    // A person filled the dialog: the Agent records them as its author.
    expect(server.writes(`/api/projects/${PROJECT_ID}/agents`)[0]!.body).toEqual({
      agentId: "writer",
      author: "user",
      name: "Writer",
      defaultPlugins: false,
    });
  });

  it("asks before creating an Agent whose picked plugin runs a stdio server, and creates on confirm", async () => {
    const { server, router } = await openCreate([MAIL]);
    await typeId("writer");
    await click(pluginsTrigger());
    const row = [...document.querySelectorAll('[role="checkbox"]')].find((b) =>
      b.closest('[role="listitem"]')?.textContent?.includes("mail"),
    );
    await click(row!);
    await closePicker();
    await click(create());
    expect(dialogs()).toHaveLength(2);
    expect(topDialog().textContent).toContain("node mail-server.js");
    expect(server.writes(`/api/projects/${PROJECT_ID}/agents`)).toEqual([]);

    await click(buttonIn(topDialog(), en.common.create));
    await waitFor(() => whereIs(router) === "/agents");
    expect(server.writes(`/api/projects/${PROJECT_ID}/agents`)[0]!.body).toEqual({
      agentId: "writer",
      author: "user",
      plugins: ["mail"],
      defaultPlugins: false,
    });
  });

  it("creates the Agent on a picked machine, from that machine's library, and goes to it there", async () => {
    const { server, router } = await openCreate([MAIL], [GPU_CHOICE]);
    expect(topDialog().textContent).toContain(en.agent.createLocationHere);
    await pickLocation("gpu-box");
    await waitFor(() =>
      server.fetch.requests.some((r) => r.machine === "gpu1" && r.path === "/api/plugins"),
    );
    await typeId("trainer");
    await pickPlugin("gpu-tools");
    await click(create());
    await waitFor(() => whereIs(router) === "/agents/trainer?machine=gpu1");
    const writes = server.writes(`/api/projects/${PROJECT_ID}/agents`);
    expect(writes.map((w) => [w.machine, w.body])).toEqual([
      [
        "gpu1",
        { agentId: "trainer", author: "user", plugins: ["gpu-tools"], defaultPlugins: false },
      ],
    ]);
    expect(server.machineAgents("gpu1")).toContain("trainer");
  });

  it("drops the plugins picked for the old location when the location changes", async () => {
    const { server } = await openCreate([MAIL], [GPU_CHOICE]);
    await typeId("writer");
    await pickPlugin("mail");
    expect(topDialog().textContent).toContain(en.agent.createPluginsPicked(1));
    await pickLocation("gpu-box");
    await waitFor(() =>
      server.fetch.requests.some((r) => r.machine === "gpu1" && r.path === "/api/plugins"),
    );
    await click(create());
    await waitFor(() => server.writes(`/api/projects/${PROJECT_ID}/agents`).length === 1);
    const { machine, body } = server.writes(`/api/projects/${PROJECT_ID}/agents`)[0]!;
    expect(machine).toBe("gpu1");
    expect(body).not.toHaveProperty("plugins");
  });

  it("leaves out a default the user unticks, and ticking it back leaves nothing unsaved", async () => {
    const { server } = await openCreate(WITH_DEFAULTS);
    await click(pluginsTrigger());
    // The picker stays open while rows are toggled, as a checklist being filled in.
    const planRow = () =>
      [...document.querySelectorAll('[role="checkbox"]')].find((b) =>
        b.closest('[role="listitem"]')?.textContent?.includes("Plan mode"),
      )!;
    expect(planRow().getAttribute("aria-checked")).toBe("true");
    await click(planRow());
    expect(dialogs()[0]!.textContent).toContain(en.agent.createPluginsPicked(1));
    expect(hasUnsaved()).toBe(true);
    await click(planRow());
    expect(hasUnsaved()).toBe(false);
    await click(planRow());
    await closePicker();
    await typeId("writer");
    await click(create());
    await waitFor(() => server.writes(`/api/projects/${PROJECT_ID}/agents`).length === 1);
    expect(server.writes(`/api/projects/${PROJECT_ID}/agents`)[0]!.body).toEqual({
      agentId: "writer",
      author: "user",
      plugins: ["goal"],
      defaultPlugins: false,
    });
  });

  it("keeps a refused create open with the reason under the id, still unsaved", async () => {
    const { server, router } = await openCreate();
    server.refuseNext(409, "agent_exists");
    await typeId("writer");
    await click(create());
    await waitFor(() => topDialog().textContent?.includes(en.errors.byCode.agent_exists) === true);
    expect(id().getAttribute("aria-invalid")).toBe("true");
    expect(whereIs(router)).toBe("/create");
    expect(hasUnsaved()).toBe(true);
  });

  /** The ids sent, in order. */
  const sentIds = (server: Awaited<ReturnType<typeof openCreate>>["server"]) =>
    server
      .writes(`/api/projects/${PROJECT_ID}/agents`)
      .map((w) => (w.body as { agentId: string }).agentId);

  it("closes on Cancel while the request runs, and goes nowhere once it has answered", async () => {
    const { server, router } = await openCreate();
    server.hold();
    await type(name(), "Harbour");
    await click(create());
    await waitFor(() => create().disabled);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
    await act(async () => server.release());
    await settle();
    expect(whereIs(router)).toBe("/create");
    expect(sentIds(server)).toEqual(["harbour"]);
    expect(hasUnsaved()).toBe(false);
  });

  it("says that it failed when the dialog was closed before the answer, and has the words again", async () => {
    const { server } = await openCreate();
    server.refuseNext(400, "invalid_request");
    server.hold();
    await type(name(), "Harbour");
    await click(create());
    await waitFor(() => create().disabled);
    await click(buttonIn(topDialog(), en.common.cancel));
    await act(async () => server.release());
    await waitFor(() => toasts("error").length === 1);
    expect(toasts("error")[0]).toContain("Harbour");
    await click(button("Open again"));
    await waitFor(() => dialogs().length === 1);
    expect(name().value).toBe("Harbour");
  });
});
