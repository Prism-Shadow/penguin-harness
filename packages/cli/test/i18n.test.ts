import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserEn, browserZh } from "@penguinharness/browser-automation/cli";
import { getMessages, maskApiKey, resolveLanguage } from "@prismshadow/penguin-server/cli";
import { bootBuiltinCommands } from "../src/cli-commands.js";

describe("resolveLanguage (env PENGUIN_LANG, default en)", () => {
  let prev: string | undefined;
  beforeEach(() => {
    prev = process.env.PENGUIN_LANG;
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.PENGUIN_LANG;
    else process.env.PENGUIN_LANG = prev;
  });

  it("defaults to en when unset", () => {
    delete process.env.PENGUIN_LANG;
    expect(resolveLanguage()).toBe("en");
  });
  it("matches zh exactly (case-insensitive, trimmed)", () => {
    process.env.PENGUIN_LANG = "zh";
    expect(resolveLanguage()).toBe("zh");
    process.env.PENGUIN_LANG = "  ZH  ";
    expect(resolveLanguage()).toBe("zh");
  });
  it("falls back to en for non-exact zh prefixes and anything else", () => {
    process.env.PENGUIN_LANG = "zh-CN"; // no longer prefix-matched -> en
    expect(resolveLanguage()).toBe("en");
    process.env.PENGUIN_LANG = "fr";
    expect(resolveLanguage()).toBe("en");
    process.env.PENGUIN_LANG = "en";
    expect(resolveLanguage()).toBe("en");
  });
});

describe("getMessages", () => {
  it("provides zh and en runtime + help strings", () => {
    expect(getMessages("zh").modelAdded("m", "m")).toContain("已添加");
    expect(getMessages("en").modelAdded("m", "m")).toContain("Added");
    expect(getMessages("zh").modelUpdated("m", "m")).toContain("已更新");
    expect(getMessages("en").modelUpdated("m", "m")).toContain("Updated");
    // Command/option descriptions are also localized.
    expect(getMessages("zh").config.addDesc).toContain("模型");
    expect(getMessages("en").config.addDesc).toContain("model");
    // config lang copy.
    expect(getMessages("zh").config.langDesc).toContain("语言");
    expect(getMessages("en").config.langDesc).toContain("language");
    expect(getMessages("en").langSet("zh", "/x/.zshrc")).toContain("/x/.zshrc");
    expect(getMessages("zh").langInvalid("fr")).toContain("fr");
    // Thinking-level control and tool-output collapsing (issue #305).
    expect(getMessages("en").thinkingCurrent("medium")).toContain("medium");
    expect(getMessages("zh").thinkingCurrent("medium")).toContain("medium");
    expect(getMessages("en").thinkingSet("high")).toContain("high");
    expect(getMessages("zh").thinkingSet("high")).toContain("high");
    // The soft limit's reminder: both locales advise compacting first when re-pinning.
    expect(getMessages("en").thinkingSet("high")).toContain("/compact");
    expect(getMessages("zh").thinkingSet("high")).toContain("/compact");
    expect(getMessages("en").thinkingInvalid("none")).toContain('"none"');
    expect(getMessages("zh").thinkingInvalid("none")).toContain('"none"');
    expect(getMessages("en").toolOutputElided(42)).toContain("42");
    expect(getMessages("zh").toolOutputElided(42)).toContain("42");
    // The hints line teaches the two new commands in both languages.
    expect(getMessages("en").chatHints()).toContain("/thinking");
    expect(getMessages("en").chatHints()).toContain("/verbose");
    expect(getMessages("zh").chatHints()).toContain("/thinking");
    expect(getMessages("zh").chatHints()).toContain("/verbose");
  });

  it("the in-session model switch reads the same in both languages", () => {
    const en = getMessages("en");
    const zh = getMessages("zh");
    for (const m of [en, zh]) {
      // Every surface that teaches the command names it with its argument pair and says a
      // switch compacts first.
      for (const text of [m.chatHints(), m.switchModelCurrent("a (p)"), m.resumeNoOverride()]) {
        expect(text).toContain("/switch-model <provider> <model_id>");
      }
      expect(m.chat.resume).toContain("/switch-model");
      expect(m.switchModelUsage()).toContain("/switch-model <provider> <model_id>");
      // Interpolations carry their arguments.
      const done = m.switchModelDone("a (p)", "b (q)");
      expect(done).toContain("a (p) → b (q)");
      expect(m.switchModelSame("b (q)")).toContain("b (q)");
      const notConfigured = m.switchModelNotConfigured("b (q)", "LIST-CMD", "ADD-CMD");
      for (const part of ["b (q)", "LIST-CMD", "ADD-CMD"]) expect(notConfigured).toContain(part);
      expect(m.switchModelUnavailable("b (q)", "no key")).toContain("no key");
      expect(m.switchModelUnavailable("b (q)", "")).not.toMatch(/[:：]$/);
      expect(m.switchModelBusy().length).toBeGreaterThan(0);
      expect(m.switchModelHandedOver("/t/s_001.jsonl")).toContain("/t/s_001.jsonl");
    }
    // Two languages, not one copied twice.
    expect(zh.switchModelDone("a", "b")).not.toBe(en.switchModelDone("a", "b"));
    expect(zh.switchModelBusy()).not.toBe(en.switchModelBusy());
    expect(zh.switchModelHandedOver()).not.toBe(en.switchModelHandedOver());
  });

  it("server-backed command families exist in both languages (spot checks)", () => {
    for (const lang of ["en", "zh"] as const) {
      const m = getMessages(lang);
      // Every listing command names its subject in its description.
      expect(m.ls.desc.length).toBeGreaterThan(0);
      expect(m.input.desc.length).toBeGreaterThan(0);
      expect(m.log.desc.length).toBeGreaterThan(0);
      expect(m.agent.lsDesc.length).toBeGreaterThan(0);
      expect(m.project.lsDesc.length).toBeGreaterThan(0);
      expect(m.schedule.lsDesc.length).toBeGreaterThan(0);
      // Interpolating messages carry their arguments in both languages.
      expect(m.ls.empty("proj-x")).toContain("proj-x");
      expect(m.agent.created("helper", "proj-x")).toContain("helper");
      expect(m.client.autoStarted("http://localhost:1", "/log")).toContain("http://localhost:1");
      expect(m.client.remoteNeedsToken("https://r")).toContain("PENGUIN_API_TOKEN");
      expect(m.client.noToken("http://l", "/root/api-token")).toContain("/root/api-token");
      expect(m.client.httpError(500, "boom", "detail")).toContain("500");
      expect(m.client.sessionAmbiguous("ab", ["s1", "s2"])).toContain("s1");
      expect(m.client.sessionNotFound("zz", "proj-x")).toContain("zz");
      expect(m.log.tailInvalid("x")).toContain("x");
      expect(m.cost.byInvalid("bogus")).toContain("bogus");
      expect(m.run.sessionNoOverride()).toContain("--session");
      // The soft-yield / poll / caller-context family.
      expect(m.common.timeout.length).toBeGreaterThan(0);
      expect(m.client.timeoutInvalid("5d")).toContain("5d");
      expect(m.client.stillRunning("abcd1234")).toContain("abcd1234");
      expect(m.client.callerDefaultsFailed("session-x")).toContain("session-x");
      expect(m.client.callerUnreadable("session-x")).toContain("--approve");
      expect(m.input.noReplyYet().length).toBeGreaterThan(0);
      expect(m.log.timeoutNeedsFollow().length).toBeGreaterThan(0);
      expect(m.run.timeoutWithBackground()).toContain("--background");
      expect(m.run.approvalNoTerminal("exec_command", "always-ask")).toContain("--approve");
      expect(m.run.approvalUnseen("read-only")).toMatch(/read-only.*--approve/);
      expect(m.run.approvalRule("exec_command", "gh-pr-merge")).toContain("gh-pr-merge");
      expect(m.input.approvalNoTerminal("exec_command", "a1b2")).toContain(
        "--session a1b2 --approve",
      );
      expect(m.input.approvalLeft("exec_command", "penguin chat --resume a1b2")).toMatch(
        /exec_command.*penguin chat --resume a1b2/,
      );
      expect(m.run.approvalWaits("penguin chat --resume a1b2")).toContain("--resume a1b2");
      expect(m.run.approvalMayWait("read-only", "penguin chat --resume a1b2")).toMatch(
        /read-only.*--resume a1b2/,
      );
      // ls --days and the schedule writer family.
      expect(m.ls.daysInvalid("x")).toContain("x");
      expect(m.schedule.targetConflict()).toContain("--session-id");
      expect(m.schedule.enableDisableConflict()).toContain("--enable");
      expect(
        m.schedule.written("daily", m.schedule.enabled(), "2026-08-27T09:00:00.000Z"),
      ).toContain("daily");
      expect(m.schedule.written("daily", m.schedule.enabled(), undefined)).toContain("daily");
      expect(m.schedule.removed("daily")).toContain("daily");
      // The latest-session default and its empty state.
      expect(m.common.latestAgentId.length).toBeGreaterThan(0);
      expect(m.client.latestSession("session-x")).toContain("session-x");
      expect(m.client.noSessionsYet("ag", "proj-x")).toContain("ag");
      expect(m.client.noSessionsYet("ag", "proj-x")).toContain("proj-x");
      expect(m.client.noSessionsYet("ag", "proj-x")).toContain("penguin chat");
      // Argument errors: each shape keeps the identifier commander quoted.
      expect(m.usage.missingArgument("sessionId")).toContain("sessionId");
      expect(m.usage.missingOption("--prompt <text>")).toContain("--prompt <text>");
      expect(m.usage.optionMissingArgument("--tail <n>")).toContain("--tail <n>");
      expect(m.usage.unknownOption("--nope")).toContain("--nope");
      expect(m.usage.unknownCommand("nosuch")).toContain("nosuch");
      expect(m.usage.other("too many arguments.")).toContain("too many arguments.");
      const hint = m.usage.hint("penguin schedule add", "[options] <name>");
      expect(hint).toContain("penguin schedule add [options] <name>");
      expect(hint).toContain("penguin schedule add --help");
      // The company-mode family: descriptions, the control-environment default, confirmations.
      expect(m.org.lsDesc.length).toBeGreaterThan(0);
      expect(m.org.ticketCreateDesc.length).toBeGreaterThan(0);
      expect(m.org.orgId).toContain("PENGUIN_ORG_ID");
      expect(m.org.orgIdMissing()).toContain("PENGUIN_ORG_ID");
      expect(m.org.hireTargetConflict()).toContain("--new-agent");
      expect(m.org.statusInvalid("bogus")).toContain("bogus");
      expect(m.org.created("acme", "session-x")).toContain("session-x");
      expect(m.org.created("acme", undefined)).toContain("acme");
      expect(m.org.hired("dev1", "Developer", "ceo")).toContain("ceo");
      expect(m.org.ticketMoved("2026-09-02-site", "in_progress")).toContain("in_progress");
      expect(m.org.calendarWritten("dev1", "standup", m.schedule.enabled(), undefined)).toContain(
        "dev1/standup",
      );
      expect(m.org.ticketHead("2026-09-02-site", "review", false, "waiting")).toContain("waiting");
      expect(m.org.financeTotal("2026-09", "$1.00")).toContain("2026-09");
      // The built-in browser family (its CLI module's own group): the error line keeps its code,
      // the hint names the app.
      const browser = (lang === "zh" ? browserZh : browserEn).browser;
      expect(browser.execDesc.length).toBeGreaterThan(0);
      expect(browser.errorLine("no_such_tab", "gone")).toContain("no_such_tab");
      expect(browser.errorLine("no_such_tab", "gone")).toContain("gone");
      for (const reason of [undefined, "not_desktop", "shell_unsupported", "no_window"]) {
        expect(browser.unavailableHint(reason)).toContain("PenguinHarness");
      }
      expect(browser.tabHead(12, "Orders", "https://a.example/", false)).toContain("12");
      expect(browser.sourceNotFound("safari", ["chrome"])).toContain("safari");
      expect(browser.elementsChanged(14)).toContain("14");
    }
    expect(browserZh.browser.unavailableHint(undefined)).not.toBe(
      browserEn.browser.unavailableHint(undefined),
    );
    // Argument errors really are translated, not the English text twice.
    expect(getMessages("zh").usage.missingArgument("sessionId")).not.toBe(
      getMessages("en").usage.missingArgument("sessionId"),
    );
    expect(getMessages("zh").client.noSessionsYet("ag", "p")).not.toBe(
      getMessages("en").client.noSessionsYet("ag", "p"),
    );
    // The dictionaries are genuinely two languages, not one copied twice.
    expect(getMessages("zh").ls.desc).not.toBe(getMessages("en").ls.desc);
    expect(getMessages("zh").session.renamed("s", "t")).not.toBe(
      getMessages("en").session.renamed("s", "t"),
    );
    expect(getMessages("zh").client.noServer()).not.toBe(getMessages("en").client.noServer());
  });

  it("header shows the build and Agent / Workspace / Model / Server on their own lines", () => {
    for (const lang of ["en", "zh"] as const) {
      const lines = getMessages(lang)
        .header("run", "v1.2.3-4-gabc1234", "ag", "/ws", "mod", "http://localhost:7368 (/dev)")
        .split("\n");
      expect(lines).toHaveLength(5);
      expect(lines[0]).toContain("run");
      // The build's own identity, verbatim: a source build names its commit.
      expect(lines[0]).toContain(" v1.2.3-4-gabc1234");
      expect(lines[1]).toContain("ag");
      expect(lines[2]).toContain("/ws");
      expect(lines[3]).toContain("mod");
      expect(lines[4]).toContain("http://localhost:7368 (/dev)");
    }
  });
});

describe("command summaries (declared with each command)", () => {
  it("every command of the CLI is summarized in both languages, and not with one text twice", async () => {
    const summaries = new Map(
      (await bootBuiltinCommands()).map((command) => [command.key, command.summary]),
    );
    for (const summary of summaries.values()) {
      expect(summary.en.length).toBeGreaterThan(0);
      expect(summary.zh.length).toBeGreaterThan(0);
      expect(summary.zh).not.toBe(summary.en);
    }
    expect(summaries.get("run")!.en).toContain("Task");
    expect(summaries.get("cost")!.zh).toContain("Token");
  });
});

describe("maskApiKey", () => {
  it("masks all but the last 4 chars", () => {
    expect(maskApiKey("sk-1234567890")).toBe("****7890");
  });
  it("fully masks short keys (≤12 chars would leak most of the secret)", () => {
    expect(maskApiKey("sk-test-1234")).toBe("***");
    expect(maskApiKey("short")).toBe("***");
  });
  it("returns - when absent", () => {
    expect(maskApiKey(undefined)).toBe("-");
  });
});
