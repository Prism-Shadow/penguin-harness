// @vitest-environment jsdom
/**
 * A provider group's header on the models page (group-header.ts, group-connection.tsx,
 * group-balance.tsx, group-settings-menu.tsx): which actions each kind of group offers, in the
 * order they stand, the connection of a group whose key comes from an authorization flow, the
 * balance's menu, and the gear's menu.
 *
 * - The matrix, per group kind: the balance where the catalog declares one and the group holds
 *   a key (or the environment lends one, or it is pinned); the connection on a group with a
 *   flow; Add model only where hand-added models are taken; Delete group only on a
 *   user-defined group; then the speed test and the gear on every group, the gear last. No
 *   group offers a separate "Enter key": the group key is set in the settings (or by Connect).
 * - A member keeps the two read-only parts and the gear, and nothing that writes.
 * - "Connected" is the GROUP holding a key: a key set on one model is that model's alone.
 * - Not connected, the owner's status is one button: it shows "Not connected" and pressing it
 *   starts the connect flow (once per press; never while the page is busy). Connected, one
 *   "Connected" menu with Sync models (Penguin Go only), Reconnect and Disconnect in the danger
 *   tone. A member reads the status as plain text, with nothing to press.
 * - The balance is one control whose menu is exactly three lines: pin to the bottom-left (or
 *   unpin), refresh, and — not a row to choose — when it was read, in local time; or, for a
 *   failed read, "Update failed" with the reason, the amount reading as a dash.
 * - Given Disconnect confirmed, one `PUT …/models/providers/:id` clears the group key and the
 *   table the server answers with is adopted, so the group reads "Not connected" without a
 *   reload; given the server refuses, nothing is adopted and the group stays connected.
 * - The gear keeps its name and opens a menu: the three sorts as radio rows, the group's current
 *   one checked, then Group settings…. Choosing a sort reports it; Group settings… opens the
 *   dialog. A member's menu holds the sort alone; a busy page holds Group settings… back but
 *   never the sort, nor the gear itself.
 */
import { createElement, type ReactElement, type ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelsResponse } from "@prismshadow/penguin-server/api";
import {
  MODEL_PROVIDERS,
  isAddableGroup,
  providerInfo,
  type ModelProviderBalance,
  type ModelProviderInfo,
  type ModelProviderOAuth,
} from "@prismshadow/penguin-server/model-catalog";
import {
  connectedMenuItems,
  connectionStatus,
  groupHeaderActions,
  groupKeyFromEnv,
  groupKeyStored,
} from "@prismshadow/penguin-library-model/web/models/group-header";
import type { GroupHeaderFacts } from "@prismshadow/penguin-library-model/web/models/group-header";
import {
  ConnectionMenu,
  DisconnectConfirm,
  GroupConnection,
  NotConnectedButton,
  type DisconnectHost,
} from "@prismshadow/penguin-library-model/web/models/group-connection";

import {
  BalanceMenu,
  balanceView,
} from "@prismshadow/penguin-library-model/web/models/group-balance";
import {
  GroupSettingsControl,
  GroupSettingsMenu,
} from "@prismshadow/penguin-library-model/web/models/group-settings-menu";
import type { ModelGroupSort } from "@prismshadow/penguin-library-model/web/models/model-sort";
import { DropdownMenu } from "@prismshadow/penguin-kit";
import { userProviderInfo, S } from "@prismshadow/penguin-web/internal";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { button, click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const group = (id: string): ModelProviderInfo => providerInfo(id) ?? userProviderInfo(id);

/**
 * Built-in groups by capability rather than by vendor, so no vendor's catalogue entry is
 * restated here. Whether a group takes hand-added models is the catalogue's word on its id, so
 * the two bases are found by it; balance and connect flow are read off the descriptor, so
 * {@link builtIn} strips both and gives back only the ones a scenario names.
 */
const ADDABLE = MODEL_PROVIDERS.find((p) => isAddableGroup(p.id))!;
const FIXED = MODEL_PROVIDERS.find((p) => !isAddableGroup(p.id))!;
const BALANCE: ModelProviderBalance = { url: "https://vendor.example/balance", format: "deepseek" };
const OAUTH: ModelProviderOAuth = {
  authorizeUrl: "https://vendor.example/authorize",
  exchangeUrl: "https://vendor.example/exchange",
  keyName: "penguin",
};

function builtIn(
  base: ModelProviderInfo,
  caps: { balance?: boolean; flow?: "oauth" | "bridge" },
): ModelProviderInfo {
  const { balance: _balance, oauth: _oauth, bridgeAuth: _bridge, ...bare } = base;
  return {
    ...bare,
    ...(caps.balance ? { balance: BALANCE } : {}),
    ...(caps.flow === "oauth" ? { oauth: OAUTH } : {}),
    ...(caps.flow === "bridge" ? { bridgeAuth: { flow: "modelscope" as const } } : {}),
  };
}

const actionsOf = (provider: ModelProviderInfo, facts: Partial<GroupHeaderFacts> = {}) =>
  groupHeaderActions(provider, {
    isOwner: true,
    keyStored: false,
    balancePinned: false,
    ...facts,
  });
const ownerOf = (provider: ModelProviderInfo, facts: Partial<GroupHeaderFacts> = {}) =>
  actionsOf(provider, { ...facts, isOwner: true });

/** A group holding a key of its own, and one whose table has none. */
const keyedGroup = { apiKeyMasked: "sk-t…1234", createdAt: "2026-10-01T00:00:00.000Z" };
const keylessGroup = { baseUrl: "https://proxy.example/v1" };

/** What an element reads as: its static markup without the tags, entities decoded. */
function renderedText(element: ReactElement): string {
  return renderToStaticMarkup(element)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const noActions = { onConnect: () => {}, onSyncModels: () => {}, onDisconnect: () => {} };

/** A menu's body, mounted open in the kit's `DropdownMenu` as its trigger would open it. */
const openMenu = (body: ReactNode) => mount(createElement(DropdownMenu, { open: true }, body));

/** The rows of the open menu, in order. */
const menuRows = () => [
  ...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]'),
];
const rowText = (row: HTMLElement) => row.textContent?.trim() ?? "";

describe("the group header's actions, in order, by group kind", () => {
  it("a group with a balance, a connect flow and hand-added models offers all three, the balance once a key is stored", () => {
    const full = builtIn(ADDABLE, { balance: true, flow: "oauth" });
    expect(ownerOf(full, { keyStored: true })).toEqual([
      "balance",
      "connect",
      "addModel",
      "speedTest",
      "settings",
    ]);
    // Without a key there is nothing to ask the vendor with.
    expect(ownerOf(full)).toEqual(["connect", "addModel", "speedTest", "settings"]);
  });

  it("a connect flow, the App's own or a bridge's, puts the connection in the header with or without a key", () => {
    for (const flow of ["oauth", "bridge"] as const) {
      const connecting = builtIn(FIXED, { flow });
      for (const keyStored of [false, true]) {
        expect(ownerOf(connecting, { keyStored }), `${flow} keyStored=${keyStored}`).toEqual([
          "connect",
          "speedTest",
          "settings",
        ]);
      }
    }
  });

  it("a balance alone shows once a key is stored; a group with nothing declared tests and configures", () => {
    expect(ownerOf(builtIn(FIXED, { balance: true }), { keyStored: true })).toEqual([
      "balance",
      "speedTest",
      "settings",
    ]);
    expect(ownerOf(builtIn(FIXED, {}), { keyStored: true })).toEqual(["speedTest", "settings"]);
  });

  it("a group taking hand-added models offers Add model; only a user-defined group deletes", () => {
    expect(ownerOf(builtIn(ADDABLE, {}), { keyStored: true })).toEqual([
      "addModel",
      "speedTest",
      "settings",
    ]);
    expect(ownerOf(userProviderInfo("my-own-group"))).toEqual([
      "addModel",
      "deleteGroup",
      "speedTest",
      "settings",
    ]);
  });

  it("every group the owner sees ends on the speed test then the settings, and none offers a key field", () => {
    for (const id of [...MODEL_PROVIDERS.map((p) => p.id), "my-own-group"]) {
      for (const keyStored of [false, true]) {
        const actions = ownerOf(group(id), { keyStored });
        expect(actions.slice(-2), `${id} keyStored=${keyStored}`).toEqual([
          "speedTest",
          "settings",
        ]);
        expect(actions as string[], id).not.toContain("groupKey");
      }
    }
  });

  it("a member keeps the balance, the connection status and the gear, and nothing that writes", () => {
    // The gear stays for its sort, a view preference; its menu offers a member nothing else.
    const member = { isOwner: false, keyStored: true };
    expect(actionsOf(builtIn(ADDABLE, { balance: true, flow: "oauth" }), member)).toEqual([
      "balance",
      "connect",
      "settings",
    ]);
    expect(actionsOf(builtIn(FIXED, { balance: true }), member)).toEqual(["balance", "settings"]);
    expect(actionsOf(builtIn(ADDABLE, {}), member)).toEqual(["settings"]);
    expect(actionsOf(userProviderInfo("my-own-group"), member)).toEqual(["settings"]);
  });

  it("a pinned balance stays in its header after the key is gone, so the pin can come off there", () => {
    expect(ownerOf(builtIn(FIXED, { balance: true }), { balancePinned: true })).toEqual([
      "balance",
      "speedTest",
      "settings",
    ]);
    // Only where the catalog declares a balance at all.
    expect(ownerOf(builtIn(ADDABLE, {}), { balancePinned: true })).toEqual([
      "addModel",
      "speedTest",
      "settings",
    ]);
  });
});

describe("a key lent by the server's environment", () => {
  it("shows the balance, as a stored key does", () => {
    const withBalance = builtIn(FIXED, { balance: true });
    expect(ownerOf(withBalance, { keyFromEnv: true })).toEqual([
      "balance",
      "speedTest",
      "settings",
    ]);
    expect(actionsOf(withBalance, { isOwner: false, keyFromEnv: true })).toEqual([
      "balance",
      "settings",
    ]);
  });

  it("is read off the rows' masked preview, and does not make a group connected", () => {
    const envRows = [{ envKeyMasked: "sk-d…0003" }, {}];
    expect(groupKeyFromEnv(envRows)).toBe(true);
    expect(groupKeyFromEnv([{}, {}])).toBe(false);
    expect(groupKeyFromEnv([])).toBe(false);
    expect(connectionStatus(builtIn(FIXED, { flow: "oauth" }), undefined)).toBe("notConnected");
  });
});

describe("the connection status", () => {
  it("reads connected once the group holds a key of its own, however it got there", () => {
    expect(groupKeyStored(keyedGroup)).toBe(true);
    expect(groupKeyStored(keylessGroup)).toBe(false);
    expect(groupKeyStored(undefined)).toBe(false);
    expect(connectionStatus(builtIn(FIXED, { flow: "oauth" }), keyedGroup)).toBe("connected");
    // A group table with an endpoint but no key, or none at all: models keyed one by one do
    // not connect the group.
    expect(connectionStatus(builtIn(FIXED, { flow: "bridge" }), keylessGroup)).toBe("notConnected");
    expect(connectionStatus(builtIn(FIXED, { flow: "bridge" }), undefined)).toBe("notConnected");
  });

  it("is absent on a group that does not connect", () => {
    expect(connectionStatus(builtIn(FIXED, { balance: true }), keyedGroup)).toBeNull();
    expect(connectionStatus(userProviderInfo("my-own-group"), keyedGroup)).toBeNull();
  });
});

afterEach(() => unmountAll());

describe("the connection control", () => {
  const render = (id: string, connected: boolean, isOwner: boolean) =>
    renderToStaticMarkup(
      createElement(GroupConnection, {
        provider: group(id),
        connected,
        isOwner,
        busy: false,
        actions: noActions,
      }),
    );

  it("not connected: the owner's status is the one button, named for what it shows and does", () => {
    for (const id of ["tokendance", "penguin-go", "modelscope"]) {
      const html = render(id, false, true);
      expect(html.match(/<button/g), id).toHaveLength(1);
      expect(
        renderedText(
          createElement(GroupConnection, {
            provider: group(id),
            connected: false,
            isOwner: true,
            busy: false,
            actions: noActions,
          }),
        ),
        id,
      ).toBe(S.models.notConnectedStatus);
      const label = html.match(/aria-label="([^"]*)"/)?.[1] ?? "";
      expect(label.startsWith(S.models.notConnectedStatus), id).toBe(true);
      expect(label, id).toContain(`${S.models.oauthKey} ${group(id).label}`);
      expect(html, id).not.toContain('aria-haspopup="menu"');
    }
  });

  it("pressing Not connected starts the connect flow once, and a busy page waits", () => {
    const onConnect = vi.fn();
    const press = (busy: boolean) => {
      const button = NotConnectedButton({ provider: group("modelscope"), busy, onConnect });
      return button as ReactElement<{ onClick: () => void; disabled: boolean }>;
    };
    press(false).props.onClick();
    expect(onConnect).toHaveBeenCalledTimes(1);
    expect(press(false).props.disabled).toBe(false);
    expect(press(true).props.disabled).toBe(true);
  });

  it("connected: the owner gets one Connected trigger that opens a menu, and no Connect button", () => {
    const html = render("penguin-go", true, true);
    expect(html).toContain(`aria-label="${S.models.connectedStatus} ${group("penguin-go").label}"`);
    expect(html).toContain('aria-haspopup="menu"');
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).not.toContain(S.models.notConnectedStatus);
  });

  it("a member reads the status as plain text, connected or not, with nothing to press", () => {
    for (const connected of [true, false]) {
      const html = render("tokendance", connected, false);
      expect(html).toContain(connected ? S.models.connectedStatus : S.models.notConnectedStatus);
      expect(html).not.toContain("<button");
    }
  });

  it("the Connected menu offers Sync models on Penguin Go only, then Reconnect and Disconnect", async () => {
    expect(connectedMenuItems(group("penguin-go"))).toEqual([
      "syncModels",
      "reconnect",
      "disconnect",
    ]);
    for (const id of ["tokendance", "modelscope"]) {
      expect(connectedMenuItems(group(id)), id).toEqual(["reconnect", "disconnect"]);
    }
    await openMenu(
      createElement(ConnectionMenu, { provider: group("penguin-go"), onSelect: () => {} }),
    );
    expect(menuRows().map(rowText)).toEqual([
      S.models.syncModels,
      S.models.reconnect,
      S.models.disconnect,
    ]);
  });

  it("Disconnect is the menu's one destructive row, and a row runs its own item", async () => {
    const chosen: string[] = [];
    await openMenu(
      createElement(ConnectionMenu, {
        provider: group("tokendance"),
        onSelect: (item) => chosen.push(item),
      }),
    );
    const rows = menuRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.getAttribute("data-variant")).not.toBe("destructive");
    expect(rows[1]!.getAttribute("data-variant")).toBe("destructive");
    expect(rowText(rows[1]!)).toBe(S.models.disconnect);
    await click(rows[1]!);
    expect(chosen).toEqual(["disconnect"]);
  });

  it("the owner's Connected trigger opens that menu", async () => {
    await mount(
      createElement(GroupConnection, {
        provider: group("tokendance"),
        connected: true,
        isOwner: true,
        busy: false,
        actions: noActions,
      }),
    );
    await click(button(`${S.models.connectedStatus} ${group("tokendance").label}`));
    expect(menuRows().map(rowText)).toEqual([S.models.reconnect, S.models.disconnect]);
  });
});

describe("the balance menu", () => {
  const reading = {
    ok: true as const,
    provider: "deepseek",
    amount: "110.00",
    currency: "CNY",
    fetchedAt: "2026-09-30T06:05:00.000Z",
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const menu = (pinned: boolean, updated: string, onPin = () => {}, onRefresh = () => {}) =>
    openMenu(createElement(BalanceMenu, { pinned, updated, onPin, onRefresh }));
  /** The menu's last line, which is no row. */
  const lastLine = () => document.querySelector('[role="menu"] [data-slot="balance-updated"]');

  it("holds exactly three lines: pin, refresh, and when it was read, which is not a row", async () => {
    const view = balanceView({ loading: false, answer: reading }, "DeepSeek", "CNY");
    await menu(false, view.updated);
    expect(menuRows().map(rowText)).toEqual([S.models.pinBalance, S.models.balanceRefresh]);
    expect(lastLine()?.textContent).toBe(view.updated);
    expect(lastLine()?.closest('[role^="menuitem"]')).toBeNull();
    // The vendor's own figures are not repeated there.
    expect(view.updated).not.toContain("¥110.00");
  });

  it("pins an unpinned balance, unpins a pinned one, and refreshes from the second row", async () => {
    const onPin = vi.fn();
    const onRefresh = vi.fn();
    await menu(false, "", onPin, onRefresh);
    await click(menuRows()[0]!);
    expect(onPin).toHaveBeenCalledTimes(1);
    await unmountAll();
    await menu(false, "", onPin, onRefresh);
    await click(menuRows()[1]!);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    await unmountAll();
    await menu(true, "", onPin, onRefresh);
    expect(menuRows().map(rowText)).toEqual([S.models.unpinBalance, S.models.balanceRefresh]);
  });

  it("dates the reading in local time, to the minute", () => {
    vi.stubEnv("TZ", "Asia/Shanghai");
    const shanghai = balanceView({ loading: false, answer: reading }, "DeepSeek", "CNY");
    expect(shanghai.updated).toContain("2026-09-30 14:05");
    vi.stubEnv("TZ", "America/Los_Angeles");
    const pacific = balanceView({ loading: false, answer: reading }, "DeepSeek", "CNY");
    expect(pacific.updated).toContain("2026-09-29 23:05");
  });

  it("a failed read reads as a dash, and its last line says the update failed and why", async () => {
    const view = balanceView(
      {
        loading: false,
        answer: {
          ok: false,
          provider: "tokendance",
          error: "upstream_failed",
          status: 401,
          message: "TokenDance answered the balance request with HTTP 401.",
          fetchedAt: reading.fetchedAt,
        },
      },
      "TokenDance",
      "CNY",
    );
    expect(view.text).toBe("—");
    expect(view.updated.startsWith(S.models.balanceFailed(""))).toBe(true);
    expect(view.updated).toContain(S.models.balanceErrors.upstream_failed!);
    expect(view.updated).toContain("401");
    await menu(true, view.updated);
    expect(menuRows().map(rowText)).toEqual([S.models.unpinBalance, S.models.balanceRefresh]);
    expect(lastLine()?.textContent).toBe(view.updated);
    // A request that never reached the server fails the same way, with its own reason.
    const offline = balanceView(
      { loading: false, requestError: "Network error" },
      "TokenDance",
      "CNY",
    );
    expect(offline.text).toBe("—");
    expect(offline.updated.startsWith(S.models.balanceFailed(""))).toBe(true);
    expect(offline.updated).toContain("Network error");
  });
});

describe("Disconnect", () => {
  /** The table the server answers a cleared key with: the group keeps its endpoint, loses its key. */
  const CLEARED: ModelsResponse = {
    providers: { tokendance: { baseUrl: "https://tokendance.space/gateway/v1" } },
    models: [],
  };

  /** The page's side, recorded; `closed` resolves when the confirmation closes. */
  function page(): DisconnectHost & {
    adopted: ModelsResponse[];
    busy: boolean[];
    closed: Promise<void>;
    close: () => void;
  } {
    let close!: () => void;
    const closed = new Promise<void>((resolve) => (close = resolve));
    const adopted: ModelsResponse[] = [];
    const busy: boolean[] = [];
    return {
      projectId: "p1",
      adopted,
      busy,
      closed,
      close,
      adopt: (res) => adopted.push(res),
      setBusy: (on) => busy.push(on),
    };
  }

  const confirm = (host: ReturnType<typeof page>) =>
    DisconnectConfirm({
      host,
      provider: group("tokendance"),
      busy: false,
      onClose: host.close,
    }) as ReactElement<{ onConfirm: () => void }>;

  it("clears the group key and reads Not connected from the server's answer", async () => {
    const fetch = stubFetch(() => json(CLEARED));
    const host = page();
    // The group connects by a flow of its own, whatever the catalogue gives it today.
    const connecting = builtIn(group("tokendance"), { flow: "oauth" });
    expect(connectionStatus(connecting, keyedGroup)).toBe("connected");
    confirm(host).props.onConfirm();
    await host.closed;

    expect(fetch.requests.map((r) => [r.method, r.path, r.body])).toEqual([
      ["PUT", "/api/projects/p1/models/providers/tokendance", { clearApiKey: true }],
    ]);
    expect(host.adopted).toEqual([CLEARED]);
    expect(connectionStatus(connecting, host.adopted[0]!.providers.tokendance)).toBe(
      "notConnected",
    );
    expect(host.busy).toEqual([true, false]);
  });

  it("a refused clear adopts nothing, so the group stays connected, and the dialog still closes", async () => {
    stubFetch(() => apiError(403, "forbidden"));
    const host = page();
    confirm(host).props.onConfirm();
    await host.closed;

    expect(host.adopted).toEqual([]);
    expect(host.busy).toEqual([true, false]);
  });

  it("names the group and what it deletes before anything is sent", () => {
    const fetch = stubFetch();
    const body = renderedText(
      (confirm(page()).props as unknown as { children: ReactElement }).children,
    );
    expect(body).toContain(group("tokendance").label);
    expect(fetch.requests).toEqual([]);
  });
});

describe("the group menu", () => {
  const SORTS = [
    S.models.sortModes["price-asc"],
    S.models.sortModes["price-desc"],
    S.models.sortModes.name,
  ];
  const menu = (
    sort: ModelGroupSort,
    settings?: { onOpen: () => void; disabled: boolean },
    onSort: (sort: ModelGroupSort) => void = () => {},
  ) => openMenu(createElement(GroupSettingsMenu, { sort, onSort, settings }));
  const radios = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

  it("offers the three sorts as radio rows, the group's current one checked, then Group settings…", async () => {
    await menu("price-desc", { onOpen: () => {}, disabled: false });
    expect(radios().map((row) => [rowText(row), row.getAttribute("aria-checked")])).toEqual([
      [SORTS[0], "false"],
      [SORTS[1], "true"],
      [SORTS[2], "false"],
    ]);
    expect(items().map(rowText)).toEqual([S.models.groupSettingsEntry]);
    // The rule sits between the sort and the settings row.
    const rule = document.querySelector('[role="menu"] [role="separator"]')!;
    expect(radios().at(-1)!.compareDocumentPosition(rule)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(rule.compareDocumentPosition(items()[0]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("choosing a sort reports it, and Group settings… opens the dialog", async () => {
    const onSort = vi.fn();
    const onOpen = vi.fn();
    await menu("price-asc", { onOpen, disabled: false }, onSort);
    await click(radios()[2]!);
    expect(onSort).toHaveBeenCalledWith("name");
    expect(onOpen).not.toHaveBeenCalled();
    await unmountAll();
    await menu("price-asc", { onOpen, disabled: false }, onSort);
    await click(items()[0]!);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onSort).toHaveBeenCalledTimes(1);
  });

  it("a member's menu holds the sort alone", async () => {
    await menu("name");
    expect(radios().map(rowText)).toEqual(SORTS);
    expect(items()).toEqual([]);
    expect(document.querySelector('[role="menu"] [role="separator"]')).toBeNull();
  });

  it("a busy page holds Group settings… back, but never the sort", async () => {
    await menu("price-asc", { onOpen: () => {}, disabled: true });
    expect(radios().map((row) => row.hasAttribute("data-disabled"))).toEqual([false, false, false]);
    expect(items()[0]!.hasAttribute("data-disabled")).toBe(true);
  });

  it("the ⋯ names its group, opens a menu, and stays pressable while the page is busy", () => {
    for (const onSettings of [() => {}, undefined]) {
      const html = renderToStaticMarkup(
        createElement(GroupSettingsControl, {
          provider: group("tokendance"),
          sort: "price-asc",
          onSort: () => {},
          onSettings,
          busy: true,
        }),
      );
      expect(html).toContain(`aria-label="${S.models.moreActions} TokenDance"`);
      expect(html).toContain('aria-haspopup="menu"');
      expect(html).toContain('aria-expanded="false"');
      expect(html).not.toContain('disabled=""');
    }
  });
});
