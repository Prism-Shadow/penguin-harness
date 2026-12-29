/**
 * What a tool call's row says about it (tool-call-card.tsx): labels, which may be cut. What a
 * person approves is never one of these (approval-request.test.ts). All of them tolerate
 * incomplete mid-stream JSON.
 */
import { describe, expect, it } from "vitest";
import {
  toolHeaderDetails,
  isBackgroundCall,
  isDetachedCall,
  showsBackgroundAction,
  toolRowDetails,
} from "@prismshadow/penguin-library-session/web/chat/tool-call-card";

const headerSubtitle = (...args: Parameters<typeof toolHeaderDetails>) => {
  const { description, path } = toolHeaderDetails(...args);
  return description ?? path?.short ?? null;
};

describe("headerSubtitle", () => {
  it("shows the description for the command/subagent tools when present", () => {
    expect(
      headerSubtitle("exec_command", '{"cmd":"ls","description":"List workspace files"}'),
    ).toBe("List workspace files");
    expect(
      headerSubtitle("run_subagent", '{"prompt":"p","description":"Delegating research"}'),
    ).toBe("Delegating research");
    expect(
      headerSubtitle("input_command", '{"process_id":"proc-1","description":"Poll the build"}'),
    ).toBe("Poll the build");
    expect(
      headerSubtitle("input_subagent", '{"subagent_id":"s-1","description":"Follow up"}'),
    ).toBe("Follow up");
  });

  it("does not read another tool's description argument as its subtitle", () => {
    // An MCP tool's `description` is its payload (an issue's body), not a line about the call.
    expect(
      headerSubtitle("create_issue", '{"title":"Bug","description":"Steps to reproduce"}'),
    ).toBeNull();
  });

  it("holds a still-streaming description back until its closing quote (#137)", () => {
    expect(headerSubtitle("exec_command", '{"description":"Read the con', false)).toBeNull();
    // Closing quote arrived: renders even though later arguments are still streaming.
    expect(
      headerSubtitle("exec_command", '{"description":"Read the config","cmd":"cat co', false),
    ).toBe("Read the config");
  });
});

describe("isBackgroundCall", () => {
  it("marks exec_command and run_subagent launched with the flag", () => {
    expect(isBackgroundCall('{"cmd":"pnpm dev","run_in_background":true}')).toBe(true);
    expect(isBackgroundCall('{"prompt":"go","run_in_background":true}')).toBe(true);
  });
});

describe("isDetachedCall", () => {
  it("marks a call whose output carries the note the tool wrote on being moved to the background", () => {
    expect(
      isDetachedCall(
        "building…\n[moved to the background by the user with process_id proc-12ab34cd; leave it " +
          "running unattended: do not poll it or send it input — its completion will arrive on its " +
          "own as a [background_task_done] user message.]",
      ),
    ).toBe(true);
  });
});

describe("showsBackgroundAction", () => {
  const EXEC = '{"cmd":"pnpm dev"}';
  /** The card's elapsed-time gate, already crossed. */
  const PAST = true;

  it("offers the action while a tool that starts background work executes on a main-session card", () => {
    expect(showsBackgroundAction("exec_command", EXEC, true, [], PAST)).toBe(true);
    expect(showsBackgroundAction("run_subagent", '{"prompt":"go"}', true, [], PAST)).toBe(true);
  });

  it("hides it on a subagent-nested card: that call lives in the child Session's environment", () => {
    expect(
      showsBackgroundAction("exec_command", EXEC, true, ["session-child-12ab34cd"], PAST),
    ).toBe(false);
  });
});

describe("toolRowDetails", () => {
  const shown = (...args: Parameters<typeof toolRowDetails>) => toolRowDetails(...args).shown;

  it("shows a command's description alone, and the command when there is none", () => {
    const described = shown("exec_command", '{"cmd":"pnpm test","description":"Run the tests"}');
    expect(described.description).toBe("Run the tests");
    expect(described.target).toBeUndefined();
    expect(shown("exec_command", '{"cmd":"pnpm  test"}').target).toEqual({
      key: "cmd",
      text: "pnpm test",
      code: true,
    });
  });

  it("names what the tool gets of an argument sent twice: the last one, once all is here", () => {
    const twice = '{"cmd":"git status","cmd":"rm -rf out"';
    expect(shown("exec_command", twice, false).target?.text).toBe("git status");
    expect(shown("exec_command", `${twice}}`).target?.text).toBe("rm -rf out");
  });
});
