/**
 * The eval wire contract.
 *
 * - A request names a case, a prompt, optional workspace files and candidate Skills; the timeout
 *   defaults to 600 s and may not exceed 1800 s.
 * - `case_id` is a bounded safe identifier (it never becomes a path); a workspace file path goes
 *   through the same rules as a Skill bundle path.
 * - Candidate Skills are the real bundle validation: a bad name, layout or digest is refused
 *   before anything runs, and two bundles may not share a name.
 * - `async: true` is preserved; everything else is a normalized request.
 * - Anything malformed is `invalid_request` in the `eval` phase.
 */
import { describe, expect, it } from "vitest";
import { RsiError, validateEvalRunRequest } from "../src/index.js";
import { SKILL_MD, skillBundle } from "./helpers.js";

function refusal(run: () => unknown): RsiError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(RsiError);
    const rsiError = error as RsiError;
    expect(rsiError.code).toBe("invalid_request");
    expect(rsiError.phase).toBe("eval");
    return rsiError;
  }
  throw new Error("expected the request to be refused");
}

const base = { case_id: "case-1", prompt: "Fix the failing test." };

describe("a valid eval request", () => {
  it("accepts the minimal request and applies the default timeout", () => {
    expect(validateEvalRunRequest(base)).toMatchObject({
      case_id: "case-1",
      prompt: "Fix the failing test.",
      timeout_s: 600,
      async: false,
    });
  });

  it("keeps explicit timeout, async and workspace files", () => {
    const request = {
      ...base,
      timeout_s: 30,
      async: true,
      workspace_files: [{ rel_path: "src/a.ts", encoding: "utf8", content: "export {};" }],
    };
    expect(validateEvalRunRequest(request)).toMatchObject(request);
  });

  it("accepts candidate Skill bundles", () => {
    const bundle = skillBundle("review-helper", { "SKILL.md": SKILL_MD("review-helper") });
    expect(
      validateEvalRunRequest({ ...base, candidate_skills: [bundle] }).candidate_skills,
    ).toHaveLength(1);
  });

  it("accepts the maximum timeout and a 128-character case id", () => {
    const caseId = "a".repeat(128);
    expect(validateEvalRunRequest({ ...base, case_id: caseId, timeout_s: 1800 })).toMatchObject({
      case_id: caseId,
      timeout_s: 1800,
    });
  });
});

describe("eval request rejections", () => {
  it("refuses a non-object body, a missing case or prompt", () => {
    for (const body of [null, [], "x", {}, { case_id: "c" }, { prompt: "p" }]) {
      refusal(() => validateEvalRunRequest(body));
    }
  });

  it("refuses an unsafe case id", () => {
    for (const caseId of ["", "../x", "a/b", "a b", ".hidden", "a".repeat(129), 7]) {
      refusal(() => validateEvalRunRequest({ ...base, case_id: caseId }));
    }
  });

  it("refuses an empty or oversized prompt", () => {
    refusal(() => validateEvalRunRequest({ ...base, prompt: "" }));
    refusal(() => validateEvalRunRequest({ ...base, prompt: "x".repeat(256 * 1024 + 1) }));
  });

  it("refuses a timeout that is not an integer in range", () => {
    for (const timeout of [0, -1, 1.5, 1801, "60", null]) {
      refusal(() => validateEvalRunRequest({ ...base, timeout_s: timeout }));
    }
  });

  it("refuses a non-boolean async", () => {
    for (const async of ["true", 1, null]) {
      refusal(() => validateEvalRunRequest({ ...base, async }));
    }
  });

  it("refuses an unsafe or oversized workspace file", () => {
    refusal(() =>
      validateEvalRunRequest({
        ...base,
        workspace_files: [{ rel_path: "../escape.ts", encoding: "utf8", content: "x" }],
      }),
    );
    refusal(() =>
      validateEvalRunRequest({
        ...base,
        workspace_files: [
          { rel_path: "a.ts", encoding: "utf8", content: "x".repeat(5 * 1024 * 1024 + 1) },
        ],
      }),
    );
    refusal(() =>
      validateEvalRunRequest({
        ...base,
        workspace_files: [{ rel_path: "a.ts", encoding: "hex", content: "00" }],
      }),
    );
  });

  it("refuses an invalid or duplicate candidate Skill", () => {
    refusal(() => validateEvalRunRequest({ ...base, candidate_skills: [{ name: "broken" }] }));
    const first = skillBundle("review-helper", { "SKILL.md": SKILL_MD("review-helper") });
    refusal(() => validateEvalRunRequest({ ...base, candidate_skills: [first, first] }));
  });
});

describe("workspace file paths", () => {
  const workspaceFile = (rel_path: string) => ({
    rel_path,
    encoding: "utf8" as const,
    content: "x",
  });
  const accepted = (rel_path: string) =>
    validateEvalRunRequest({ ...base, workspace_files: [workspaceFile(rel_path)] });

  it("refuses a Windows reserved device name in any segment", () => {
    for (const rel_path of ["nul", "NUL.txt", "con.log", "src/aux/readme.md", "lpt1", "com9.bat"]) {
      refusal(() => accepted(rel_path));
    }
  });

  it("accepts a name that merely begins like a device name", () => {
    for (const rel_path of ["console.ts", "nullable.ts", "auxiliary/notes.md", "com0.txt"]) {
      expect(accepted(rel_path).workspace_files).toHaveLength(1);
    }
  });

  it("refuses a file under the Skill home, matching whole path segments only", () => {
    for (const rel_path of ["skills/a.ts", "src/skills/a.ts", "Skills/A.TS", "skills/"]) {
      refusal(() => accepted(rel_path));
    }
  });

  it("accepts a directory that only contains 'skills' and a file named 'skills'", () => {
    for (const rel_path of ["foo-skills/bar.ts", "myskills/bar.ts", "skills"]) {
      expect(accepted(rel_path).workspace_files).toHaveLength(1);
    }
  });
});
