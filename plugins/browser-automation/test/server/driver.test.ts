/**
 * The driver's contract over a fake shell: how a script is wrapped and evaluated, and how each
 * way a page can fail reaches the caller — a navigation under the script is `reloaded`, a throw
 * is the page's own message, a vanished tab is `no_such_tab`, silence is `timeout`. Our own page
 * scripts run in an isolated world the driver makes, keeps and makes again for a new document,
 * never in a world it did not make; the agent's script runs in the page's own world.
 */
import vm from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import {
  BrowserDriver,
  PageScriptError,
  exceptionMessage,
  mapLinkError,
} from "../../src/server/driver.js";
import { ShellLink, ShellLinkError } from "../../src/server/shell-link.js";
import { FakeShell, evaluated, expressionOf, tab } from "./fake-shell.js";

const links: ShellLink[] = [];
afterEach(() => {
  for (const link of links.splice(0)) link.dispose();
});

function setup() {
  const shell = new FakeShell();
  shell.show(tab(1));
  const link = new ShellLink(shell.port, { defaultTimeoutMs: 1_000 });
  links.push(link);
  const driver = new BrowserDriver(link, { sleep: async () => {} });
  return { shell, driver };
}

describe("BrowserDriver.evaluateMain", () => {
  it("wraps the code in an async function and asks for the value by value, in the page's world, as a user gesture", async () => {
    const { shell, driver } = setup();
    let seen: Record<string, unknown> | undefined;
    shell.cdp = (_tabId, method, params) => {
      expect(method).toBe("Runtime.evaluate");
      seen = params;
      return evaluated("Title");
    };
    await expect(
      driver.evaluateMain(1, "return document.title;", { timeoutMs: 4_000 }),
    ).resolves.toEqual({
      value: "Title",
    });
    expect(expressionOf(seen)).toBe("(async () => {\nreturn document.title;\n})()");
    expect(seen).toMatchObject({
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
      timeout: 4_000,
    });
    expect(seen).not.toHaveProperty("contextId");

    await driver.evaluateMain(1, "return 1;", { userGesture: false });
    expect(seen).not.toHaveProperty("userGesture");
  });

  it("returns no value for undefined, and the text of an unserializable one", async () => {
    const { shell, driver } = setup();
    shell.cdp = () => evaluated(undefined);
    await expect(driver.evaluateMain(1, "return;")).resolves.toEqual({ value: undefined });
    shell.cdp = () => ({ result: { type: "number", unserializableValue: "NaN" } });
    await expect(driver.evaluateMain(1, "return NaN;")).resolves.toEqual({ value: "NaN" });
  });

  it("reports a navigation under the script as reloaded, whichever way CDP says it", async () => {
    const { shell, driver } = setup();
    for (const message of [
      "Execution context was destroyed.",
      "Inspected target navigated or closed",
      "Cannot find context with specified id",
    ]) {
      shell.cdp = () => {
        throw new Error(message);
      };
      await expect(driver.evaluateMain(1, "location.href = 'x'")).resolves.toEqual({
        reloaded: true,
      });
    }
    shell.cdp = () => ({
      result: { type: "object" },
      exceptionDetails: {
        text: "Uncaught",
        exception: { description: "Error: Execution context was destroyed." },
      },
    });
    await expect(driver.evaluateMain(1, "await x")).resolves.toEqual({ reloaded: true });
  });

  it("throws the page's own message when the script throws", async () => {
    const { shell, driver } = setup();
    shell.cdp = () => ({
      result: { type: "object", subtype: "error" },
      exceptionDetails: {
        text: "Uncaught (in promise)",
        exception: {
          description:
            "TypeError: Cannot read properties of null (reading 'click')\n    at <anonymous>:2:9",
        },
      },
    });
    const err = await driver
      .evaluateMain(1, "document.querySelector('#x').click()")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PageScriptError);
    expect((err as Error).message).toBe(
      "TypeError: Cannot read properties of null (reading 'click')",
    );
  });

  it("maps a closed tab and a silent shell to the routes' codes", async () => {
    const { shell, driver } = setup();
    const gone = await driver.evaluateMain(2, "return 1;").catch((e: unknown) => e);
    expect(gone).toBeInstanceOf(HttpError);
    expect((gone as HttpError).code).toBe("no_such_tab");
    expect((gone as HttpError).status).toBe(404);

    shell.cdp = () => new Promise(() => {});
    const silent = await driver.cdp(1, "Page.reload", undefined, 30).catch((e: unknown) => e);
    expect((silent as HttpError).code).toBe("timeout");
    expect((silent as HttpError).status).toBe(504);

    shell.cdp = () => {
      throw new Error("'Page.nope' wasn't found");
    };
    const refused = await driver.cdp(1, "Page.nope").catch((e: unknown) => e);
    expect((refused as HttpError).code).toBe("cdp_error");
    expect((refused as HttpError).message).toBe("'Page.nope' wasn't found");
  });
});

/**
 * A page whose worlds are Node contexts: `Page.createIsolatedWorld` makes one, Runtime.evaluate
 * runs the expression in the one its `contextId` names (or the main world without one), and a
 * context id it does not know is CDP's "Cannot find context".
 */
function pageWithWorlds(shell: FakeShell) {
  const main = vm.createContext({});
  const worlds = new Map<number, vm.Context>();
  const calls: { method: string; params?: Record<string, unknown> }[] = [];
  let next = 7;
  shell.answersWorlds = false;
  shell.cdp = async (_tabId, method, params) => {
    calls.push({ method, ...(params !== undefined ? { params } : {}) });
    if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main-frame" } } };
    if (method === "Page.createIsolatedWorld") {
      const id = next++;
      worlds.set(id, vm.createContext({}));
      return { executionContextId: id };
    }
    if (method !== "Runtime.evaluate") return {};
    const id = params?.contextId as number | undefined;
    const context = id === undefined ? main : worlds.get(id);
    if (context === undefined) throw new Error("Cannot find context with specified id");
    return evaluated(await vm.runInContext(expressionOf(params), context));
  };
  return { main, worlds, calls };
}

describe("BrowserDriver.evaluateLibrary", () => {
  it("runs in an isolated world of the main frame, made once, without a user gesture", async () => {
    const { shell, driver } = setup();
    const page = pageWithWorlds(shell);
    await expect(
      driver.evaluateLibrary(1, "globalThis.kept = 'from the first call'; return 1;"),
    ).resolves.toEqual({ value: 1 });
    await expect(driver.evaluateLibrary(1, "return globalThis.kept;")).resolves.toEqual({
      value: "from the first call",
    });
    expect(page.calls.map((c) => c.method)).toEqual([
      "Page.getFrameTree",
      "Page.createIsolatedWorld",
      "Runtime.evaluate",
      "Runtime.evaluate",
    ]);
    expect(page.calls[1]!.params).toMatchObject({ frameId: "main-frame" });
    for (const call of page.calls.slice(2)) {
      expect(call.params).toMatchObject({ contextId: 7, awaitPromise: true, returnByValue: true });
      expect(call.params).not.toHaveProperty("userGesture");
    }
    // Nothing reached the page's own world.
    expect(Object.keys(page.main)).toEqual([]);
  });

  it("makes one world for calls that ask at once", async () => {
    const { shell, driver } = setup();
    const page = pageWithWorlds(shell);
    await Promise.all([
      driver.evaluateLibrary(1, "return 1;"),
      driver.evaluateLibrary(1, "return 2;"),
    ]);
    expect(page.calls.filter((c) => c.method === "Page.createIsolatedWorld")).toHaveLength(1);
  });

  it("makes the world again once the document it was in is gone", async () => {
    const { shell, driver } = setup();
    const page = pageWithWorlds(shell);
    await driver.evaluateLibrary(1, "globalThis.kept = 1; return 1;");
    page.worlds.delete(7);
    await expect(driver.evaluateLibrary(1, "return globalThis.kept ?? 'fresh';")).resolves.toEqual({
      value: "fresh",
    });
    expect(page.calls.filter((c) => c.method === "Page.createIsolatedWorld")).toHaveLength(2);
    expect(page.calls.at(-1)!.params).toMatchObject({ contextId: 8 });
  });

  it("runs nothing in a world it did not make that answers to a remembered id", async () => {
    const { shell, driver } = setup();
    const page = pageWithWorlds(shell);
    await driver.evaluateLibrary(1, "return 1;");
    // A new renderer reuses the id for a world of its own (its page's, say).
    const other = vm.createContext({});
    page.worlds.set(7, other);
    await expect(
      driver.evaluateLibrary(1, "globalThis.touched = true; return 'ran';"),
    ).resolves.toEqual({ value: "ran" });
    expect(Object.keys(other)).toEqual([]);
    expect(page.calls.at(-1)!.params).toMatchObject({ contextId: 8 });
  });

  it("reports a navigation under the script as reloaded, and a closed tab as no_such_tab", async () => {
    const { shell, driver } = setup();
    pageWithWorlds(shell);
    await driver.evaluateLibrary(1, "return 1;");
    const evaluate = shell.cdp;
    shell.cdp = (tabId, method, params) => {
      if (method === "Runtime.evaluate") throw new Error("Execution context was destroyed.");
      return evaluate(tabId, method, params);
    };
    await expect(driver.evaluateLibrary(1, "return 1;")).resolves.toEqual({ reloaded: true });
    const gone = await driver.evaluateLibrary(2, "return 1;").catch((e: unknown) => e);
    expect((gone as HttpError).code).toBe("no_such_tab");
  });
});

describe("BrowserDriver.waitForLoad", () => {
  it("polls readyState through a navigation until the document is complete", async () => {
    const { shell, driver } = setup();
    const answers: Array<() => unknown> = [
      () => {
        throw new Error("Cannot find context with specified id");
      },
      () => evaluated("loading"),
      () => evaluated("interactive"),
      () => evaluated("complete"),
    ];
    let calls = 0;
    const gestures: unknown[] = [];
    shell.cdp = (_tabId, _method, params) => {
      gestures.push(params?.userGesture);
      return answers[Math.min(calls++, answers.length - 1)]!();
    };
    await expect(driver.waitForLoad(1, 5_000)).resolves.toBe(true);
    expect(calls).toBe(4);
    // Reading the page activates nothing in it.
    expect(gestures).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("gives up at the deadline, and stops at once for a closed tab", async () => {
    const shell = new FakeShell();
    shell.show(tab(1));
    const link = new ShellLink(shell.port);
    links.push(link);
    let now = 0;
    const driver = new BrowserDriver(link, {
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
    });
    shell.cdp = () => evaluated("loading");
    await expect(driver.waitForLoad(1, 1_000)).resolves.toBe(false);
    const err = await driver.waitForLoad(9, 1_000).catch((e: unknown) => e);
    expect((err as HttpError).code).toBe("no_such_tab");
  });
});

describe("error helpers", () => {
  it("prefers the exception's description, then its value, then CDP's text", () => {
    expect(exceptionMessage({ exception: { description: "Error: boom\n  at x" } })).toBe(
      "Error: boom",
    );
    expect(exceptionMessage({ text: "Uncaught", exception: { value: "plain" } })).toBe(
      "Uncaught plain",
    );
    expect(exceptionMessage({ text: "Uncaught" })).toBe("Uncaught");
  });

  it("passes non-link errors through", () => {
    const err = new Error("other");
    expect(mapLinkError(err, 1)).toBe(err);
    expect((mapLinkError(new ShellLinkError("closed", "x"), 1) as HttpError).code).toBe(
      "browser_unavailable",
    );
  });
});
