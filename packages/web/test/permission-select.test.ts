// @vitest-environment jsdom
/**
 * The composer's permission button (`PermissionSelect`) when `approvalMode === "read-only"`:
 *
 * - Explains in both English and Chinese that `Allow reads` (`read-only`) auto-approves read-only tools
 *   only while `exec_command` still requires approval, gives admin-only sandbox enablement hints
 *   only to admins when `confinementSupported === true`, and omits unreachable instructions for
 *   non-admins.
 * - Uses the actual selectable preset's localized/custom name and discloses network-reopening
 *   when recommending a read-only sandbox preset (`approvalMode: "allow-all"`).
 * - Associates the full explanation via `aria-describedby` on both the trigger button and the
 *   relevant menu radio item, while keeping the menu's static presentation note out of Roving
 *   arrow-key focus order.
 * - Stays silent on the confined `Read Only` preset (`approvalMode: "allow-all"`) and all other
 *   non-read-only approval modes.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ApprovalMode, SessionSandbox } from "@prismshadow/penguin-server/api";
import { PermissionSelect } from "@prismshadow/penguin-library-session/web/chat/permission-select";
import { APPROVAL_MODES } from "@prismshadow/penguin-library-session/web/chat/approval-mode";
import { BUILTIN_PRESETS } from "../src/lib/permission-level";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { LANG_KEY } from "../src/state/locale-pref";
import { ADMIN_ME } from "./helpers/admin-settings";
import { click, menuItem, mount, run, settle, unmountAll } from "./helpers/dom";
import { json, stubFetch } from "./helpers/fetch";
import { SignedIn } from "./helpers/signed-in";
import { stubLocalStorage } from "./helpers/storage";

const MEMBER_ME = {
  ...ADMIN_ME,
  user: { ...ADMIN_ME.user, userId: "member", isAdmin: false },
};

function renderPicker(opts: {
  approvalMode: ApprovalMode;
  sandbox: SessionSandbox;
  locale?: "en" | "zh";
  isAdmin?: boolean;
}) {
  stubLocalStorage().setItem(LANG_KEY, opts.locale ?? "en");
  const me = opts.isAdmin === false ? MEMBER_ME : ADMIN_ME;
  stubFetch((req) => {
    if (req.path === "/api/me") return json(me);
    return json({});
  });
  return mount(
    h(
      LocaleProvider,
      null,
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(PermissionSelect, {
            approvalMode: opts.approvalMode,
            approvalModes: APPROVAL_MODES,
            sandbox: opts.sandbox,
            onChange: () => {},
            disabled: false,
            machineId: null,
          }),
        ),
      ),
    ),
  );
}

describe("PermissionSelect — read-only approval guidance & accessibility", () => {
  beforeEach(() => {
    stubLocalStorage();
  });

  afterEach(async () => {
    await unmountAll();
  });

  it("explains in English and Chinese, wires aria-describedby, and withholds admin instructions from non-admins", async () => {
    const sandboxOff: SessionSandbox = {
      mode: "danger-full-access",
      network: "open",
      switchOn: false,
      confinementSupported: true,
    };
    await renderPicker({ approvalMode: "read-only", sandbox: sandboxOff, locale: "en" });
    await settle();

    const triggerEn = document.querySelector("button")!;
    const triggerDescId = triggerEn.getAttribute("aria-describedby")!;
    expect(triggerDescId).toBeTruthy();
    expect(document.getElementById(triggerDescId)?.textContent).toContain(
      "shell commands (exec_command) still need approval",
    );
    expect(document.getElementById(triggerDescId)?.textContent).toContain(
      "Admins can turn on Sandbox",
    );

    await click(triggerEn);
    const menuEn = document.querySelector('[role="menu"]')!;
    expect(menuEn.textContent).toContain("Shell commands require approval in Allow reads");
    const roItemEn = menuItem("Allow reads");
    const itemDescId = roItemEn.getAttribute("aria-describedby")!;
    expect(document.getElementById(itemDescId)?.textContent).toContain(
      "shell commands (exec_command) still need approval",
    );

    // Arrow navigation moves across `[role="menuitemradio"]` items only, skipping presentation notes.
    const radios = [...menuEn.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(radios.length).toBeGreaterThanOrEqual(3);
    await run(() => radios[0]!.focus());
    await run(() =>
      radios[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
    );
    expect(document.activeElement).toBe(radios[1]);

    await unmountAll();

    // Non-admin with Sandbox switch off sees the factual rule only, never admin-only instructions.
    await renderPicker({
      approvalMode: "read-only",
      sandbox: sandboxOff,
      locale: "zh",
      isAdmin: false,
    });
    await settle();

    // The trigger's hover tip opens on hover only; its read-only lines are also the text the
    // trigger names through aria-describedby, which is what is checked here.
    const triggerZh = document.querySelector("button")!;
    const triggerZhDesc = document.getElementById(triggerZh.getAttribute("aria-describedby")!);
    expect(triggerZhDesc?.textContent).toContain("运行命令（exec_command）仍需手动批准");
    expect(triggerZhDesc?.textContent).not.toContain("管理员");

    await click(triggerZh);
    const menuZh = document.querySelector('[role="menu"]')!;
    expect(menuZh.textContent).toContain("「放行只读」模式下运行命令需要批准");
  });

  it("names a custom-renamed Read Only preset and discloses network reopening in both tooltip and per-row aria-describedby", async () => {
    const customPresets = [
      ...BUILTIN_PRESETS.map((p) =>
        p.id === "read-only" ? { ...p, name: "Locked Search", nameZh: "锁定搜索" } : p,
      ),
      {
        id: "custom-offline-ro",
        name: "Offline Ask Writes",
        nameZh: "离线写询问",
        enabled: true,
        mode: "danger-full-access" as const,
        network: "none" as const,
        approvalMode: "read-only" as const,
      },
    ];
    await renderPicker({
      approvalMode: "allow-all",
      sandbox: {
        mode: "danger-full-access",
        network: "open",
        switchOn: true,
        confinementSupported: true,
        presets: customPresets,
      },
      locale: "en",
      isAdmin: false,
    });
    await settle();

    const trigger = document.querySelector("button")!;
    await click(trigger);
    const offlineRow = menuItem("Offline Ask Writes");
    const rowDescId = offlineRow.getAttribute("aria-describedby")!;
    expect(rowDescId).toBeTruthy();
    // The row shows the guidance as its own second line (no hover needed) and names it.
    expect(offlineRow.textContent).toContain('Pick "Locked Search"');
    expect(offlineRow.textContent).toContain("also opens network access");
    expect(document.getElementById(rowDescId)?.textContent).toContain('Pick "Locked Search"');
    expect(document.getElementById(rowDescId)?.textContent).toContain("also opens network access");
  });

  it("can't pick a preset over the server's ceiling, unless an admin picks", async () => {
    const presets = BUILTIN_PRESETS.map((p) => ({
      ...p,
      ...(p.id === "full-access" && { aboveCeiling: true as const }),
    }));
    const sandbox: SessionSandbox = {
      mode: "read-only",
      network: "open",
      switchOn: true,
      confinementSupported: true,
      presets,
    };
    for (const isAdmin of [false, true]) {
      await renderPicker({ approvalMode: "allow-all", sandbox, isAdmin });
      await settle();
      await click(document.querySelector("button")!);
      expect(menuItem("Full access").getAttribute("aria-disabled")).toBe(isAdmin ? null : "true");
      await unmountAll();
    }
  });

  it("stays silent on the confined Read Only preset (`approvalMode: allow-all`) and other non-read-only modes", async () => {
    await renderPicker({
      approvalMode: "allow-all",
      sandbox: { mode: "read-only", network: "open", switchOn: true, confinementSupported: true },
      locale: "en",
    });
    await settle();

    const trigger = document.querySelector("button")!;
    expect(trigger.getAttribute("aria-describedby")).toBeNull();
    expect(document.body.textContent).not.toContain(
      "shell commands (exec_command) still need approval",
    );

    await click(trigger);
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.textContent).not.toContain("Shell commands require approval");
  });
});
