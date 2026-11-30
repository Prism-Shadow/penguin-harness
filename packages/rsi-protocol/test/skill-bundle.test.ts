/**
 * SkillBundle validation and decoding.
 *
 * - Given a well-formed bundle (text and binary files), it decodes to the exact bytes, the
 *   recomputed digest equals the claim, and base64 survives byte for byte (CRLF, BOM, 0xFF).
 * - Given a bundle without a root SKILL.md, or a SKILL.md without a frontmatter name, or one whose
 *   name is not the bundle's, it is rejected as skill_invalid_format; quoted names, CRLF and
 *   trailing comments are read as YAML would.
 * - Given a bad bundle name or a kind other than skill, it is rejected.
 * - Given a path that is absolute, a drive path, backslashed, traversing, empty-segmented,
 *   non-NFC, or colliding with another path by case, it is rejected and names the path.
 * - Given more than 200 files, a file over 5 MB, or more than 14 MB decoded, it is skill_too_large;
 *   exactly at a limit is fine.
 * - Given a claimed digest that is not the decoded bytes' digest, or malformed base64, it is rejected.
 */
import { describe, expect, it } from "vitest";
import {
  computeSkillBundleSha256,
  readSkillFrontmatterName,
  relPathProblem,
  SKILL_LIMITS,
  validateAndDecodeSkillBundle,
} from "../src/index.js";
import { SKILL_MD, skillBundle } from "./helpers.js";

const MB = 1024 * 1024;

function rejection(bundle: unknown) {
  const result = validateAndDecodeSkillBundle(bundle);
  if (result.ok) throw new Error("expected the bundle to be rejected");
  return result;
}

describe("a valid bundle", () => {
  const binary = Uint8Array.of(0xff, 0x00, 0xfe, 0x0d, 0x0a);
  const bundle = skillBundle("review-helper", {
    "SKILL.md": SKILL_MD("review-helper"),
    "references/checklist.md": "line one\r\nline two\r\n",
    "assets/blob.bin": binary,
  });

  it("decodes to the exact bytes with the digest the sender claimed", () => {
    const result = validateAndDecodeSkillBundle(bundle);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byPath = Object.fromEntries(result.files.map((f) => [f.rel_path, Buffer.from(f.bytes)]));
    expect([...byPath["assets/blob.bin"]!]).toEqual([...binary]);
    expect(byPath["references/checklist.md"]!.toString("utf8")).toBe("line one\r\nline two\r\n");
    expect(result.content_sha256).toBe(bundle.content_sha256);
    expect(result.content_sha256).toBe(computeSkillBundleSha256(result.files));
    expect(result.total_bytes).toBe(result.files.reduce((n, f) => n + f.bytes.byteLength, 0));
    expect(result.name).toBe("review-helper");
  });

  it("a different listing order of the same files has the same digest", () => {
    const reordered = { ...bundle, files: [...bundle.files].reverse() };
    expect(validateAndDecodeSkillBundle(reordered).ok).toBe(true);
  });

  it("optional description and version are allowed", () => {
    expect(validateAndDecodeSkillBundle({ ...bundle, description: "d", version: "1.2.0" }).ok).toBe(
      true,
    );
  });
});

describe("SKILL.md and its frontmatter name", () => {
  it("a bundle with no root SKILL.md is rejected, even with one in a subdirectory", () => {
    const bundle = skillBundle("x", { "nested/SKILL.md": SKILL_MD("x"), "a.md": "a" });
    expect(rejection(bundle)).toMatchObject({
      kind: "skill_invalid_format",
      reason: "skill_md_missing",
    });
  });

  it("an empty files list has no SKILL.md", () => {
    expect(rejection(skillBundle("x", {})).reason).toBe("skill_md_missing");
  });

  it("a frontmatter name that is not the bundle's is rejected", () => {
    const bundle = skillBundle("review-helper", { "SKILL.md": SKILL_MD("other-name") });
    expect(rejection(bundle)).toMatchObject({
      kind: "skill_invalid_format",
      reason: "skill_md_name_mismatch",
      rel_path: "SKILL.md",
    });
  });

  it.each([
    ["no frontmatter at all", "# Title\n"],
    ["a frontmatter without a name", "---\ndescription: d\n---\n"],
    ["a name after the frontmatter closed", "---\ndescription: d\n---\nname: x\n"],
    ["an empty name", "---\nname:\n---\n"],
    ["a block-scalar name", "---\nname: |\n  x\n---\n"],
    ["a name that is only a comment", "---\nname: # x\n---\n"],
  ])("%s is rejected", (_what, markdown) => {
    const bundle = skillBundle("x", { "SKILL.md": markdown });
    expect(rejection(bundle).reason).toBe("skill_md_name_missing");
  });

  it.each([
    ["double-quoted", '---\nname: "x"\n---\n'],
    ["single-quoted", "---\nname: 'x'\n---\n"],
    ["CRLF line ends", "---\r\nname: x\r\ndescription: d\r\n---\r\n"],
    ["a trailing comment", "---\nname: x # the skill\n---\n"],
    ["a byte-order mark", "\uFEFF---\nname: x\n---\n"],
    ["name after other keys", "---\ndescription: d\nname: x\n---\n"],
  ])("a name written with %s is read as x", (_what, markdown) => {
    expect(readSkillFrontmatterName(markdown)).toBe("x");
    expect(validateAndDecodeSkillBundle(skillBundle("x", { "SKILL.md": markdown })).ok).toBe(true);
  });

  it("a SKILL.md that is not valid UTF-8 is rejected", () => {
    const bundle = skillBundle("x", { "SKILL.md": Uint8Array.of(0xff, 0xfe) });
    expect(rejection(bundle).reason).toBe("skill_md_not_utf8");
  });
});

describe("the bundle's own fields", () => {
  const files = { "SKILL.md": SKILL_MD("ok") };

  it.each(["", "a b", "../x", "x/y", "x.y", "é"])("the name %j is rejected", (name) => {
    expect(rejection(skillBundle(name, files)).reason).toBe("name_invalid");
  });

  it("a kind other than skill is rejected", () => {
    expect(rejection(skillBundle("ok", files, { kind: "instruction" as "skill" })).reason).toBe(
      "kind_unsupported",
    );
  });

  it.each([null, "x", 3, [], { name: "ok" }])("%j is not a bundle", (value) => {
    expect(rejection(value).kind).toBe("skill_invalid_format");
  });

  it("a file entry that is not an object, or lacks fields, is rejected", () => {
    const bundle = skillBundle("ok", files);
    expect(rejection({ ...bundle, files: [...bundle.files, "x"] }).reason).toBe("file_malformed");
    expect(
      rejection({ ...bundle, files: [...bundle.files, { rel_path: "a.md", encoding: "utf8" }] })
        .reason,
    ).toBe("file_malformed");
  });

  it("an unknown encoding is rejected", () => {
    const bundle = skillBundle("ok", files);
    const files2 = [...bundle.files, { rel_path: "a.md", encoding: "hex", content: "00" }];
    expect(rejection({ ...bundle, files: files2 }).reason).toBe("encoding_unsupported");
  });
});

describe("paths", () => {
  const withPath = (rel_path: string) => {
    const bundle = skillBundle("ok", { "SKILL.md": SKILL_MD("ok") });
    return {
      ...bundle,
      files: [...bundle.files, { rel_path, encoding: "utf8" as const, content: "x" }],
    };
  };

  it.each([
    ["../evil.md", "path_traversal"],
    ["a/../b.md", "path_traversal"],
    ["./a.md", "path_traversal"],
    ["a/./b.md", "path_traversal"],
    ["/etc/passwd", "path_absolute"],
    ["C:/Windows/x.md", "path_drive_letter"],
    ["c:x.md", "path_drive_letter"],
    ["dir\\file.md", "path_backslash"],
    ["..\\evil.md", "path_backslash"],
    ["a//b.md", "path_empty_segment"],
    ["dir/", "path_empty_segment"],
    ["", "path_empty"],
    ["a\u0000b.md", "path_control_character"],
    ["cafe\u0301.md", "path_not_nfc"],
  ])("%j is rejected as %s and the path is named", (rel_path, reason) => {
    expect(rejection(withPath(rel_path))).toMatchObject({
      kind: "skill_invalid_format",
      reason,
      rel_path,
    });
  });

  it("the NFC spelling of that same name is accepted", () => {
    expect(
      validateAndDecodeSkillBundle(
        skillBundle("ok", { "SKILL.md": SKILL_MD("ok"), "caf\u00e9.md": "x" }),
      ).ok,
    ).toBe(true);
  });

  it("two paths that differ only by case collide", () => {
    const bundle = skillBundle("ok", { "SKILL.md": SKILL_MD("ok"), "Notes.md": "1" });
    const clash = {
      ...bundle,
      files: [...bundle.files, { rel_path: "notes.md", encoding: "utf8" as const, content: "2" }],
    };
    expect(rejection(clash)).toMatchObject({ reason: "path_case_collision", rel_path: "notes.md" });
  });

  it("a lowercase skill.md beside SKILL.md collides with it", () => {
    expect(rejection(withPath("skill.md")).reason).toBe("path_case_collision");
  });

  it("the same path twice is a duplicate", () => {
    expect(rejection(withPath("SKILL.md")).reason).toBe("path_duplicate");
  });

  it("paths that look alike but differ in more than case are fine", () => {
    const bundle = skillBundle("ok", {
      "SKILL.md": SKILL_MD("ok"),
      "a/b.md": "1",
      "a-b.md": "2",
      "a.b.md": "3",
    });
    expect(validateAndDecodeSkillBundle(bundle).ok).toBe(true);
  });
});

describe("limits", () => {
  const skill = { "SKILL.md": SKILL_MD("ok") };

  it(`exactly ${SKILL_LIMITS.maxFiles} files is accepted and one more is skill_too_large`, () => {
    const many = (n: number) =>
      Object.fromEntries([
        ...Object.entries(skill),
        ...Array.from({ length: n - 1 }, (_, i) => [`f${i}.md`, "x"]),
      ]);
    expect(validateAndDecodeSkillBundle(skillBundle("ok", many(SKILL_LIMITS.maxFiles))).ok).toBe(
      true,
    );
    expect(rejection(skillBundle("ok", many(SKILL_LIMITS.maxFiles + 1)))).toMatchObject({
      kind: "skill_too_large",
      reason: "too_many_files",
    });
  });

  it("a single file of exactly 5 MB is accepted, one byte over is skill_too_large", () => {
    const atLimit = skillBundle("ok", {
      ...skill,
      "big.bin": new Uint8Array(SKILL_LIMITS.maxFileBytes),
    });
    expect(validateAndDecodeSkillBundle(atLimit).ok).toBe(true);
    const over = skillBundle("ok", {
      ...skill,
      "big.bin": new Uint8Array(SKILL_LIMITS.maxFileBytes + 1),
    });
    expect(rejection(over)).toMatchObject({
      kind: "skill_too_large",
      reason: "file_too_large",
      rel_path: "big.bin",
    });
  });

  it("a text file over 5 MB is measured in UTF-8 bytes, not characters", () => {
    const text = "é".repeat(Math.floor(SKILL_LIMITS.maxFileBytes / 2) + 1);
    expect(rejection(skillBundle("ok", { ...skill, "big.txt": text })).kind).toBe(
      "skill_too_large",
    );
  });

  it("a base64 body too long to be under 5 MB is refused before it is decoded", () => {
    const bundle = skillBundle("ok", skill);
    const huge = { rel_path: "x.bin", encoding: "base64" as const, content: "A".repeat(8 * MB) };
    expect(rejection({ ...bundle, files: [...bundle.files, huge] }).kind).toBe("skill_too_large");
  });

  it("files that are each under 5 MB but together over 14 MB are skill_too_large", () => {
    const chunk = new Uint8Array(4.8 * MB);
    const bundle = skillBundle("ok", { ...skill, "a.bin": chunk, "b.bin": chunk, "c.bin": chunk });
    expect(rejection(bundle)).toMatchObject({
      kind: "skill_too_large",
      reason: "bundle_too_large",
    });
  });
});

describe("digest and encoding integrity", () => {
  it("a claimed digest that is not the decoded files' digest is rejected", () => {
    const bundle = skillBundle("ok", { "SKILL.md": SKILL_MD("ok") });
    expect(rejection({ ...bundle, content_sha256: "0".repeat(64) })).toMatchObject({
      kind: "skill_invalid_format",
      reason: "content_sha256_mismatch",
    });
  });

  it("a bundle edited after it was hashed is rejected", () => {
    const bundle = skillBundle("ok", { "SKILL.md": SKILL_MD("ok"), "a.md": "original" });
    const edited = {
      ...bundle,
      files: bundle.files.map((f) => (f.rel_path === "a.md" ? { ...f, content: "tampered" } : f)),
    };
    expect(rejection(edited).reason).toBe("content_sha256_mismatch");
  });

  it("a missing content_sha256 is rejected", () => {
    const { content_sha256: _drop, ...bundle } = skillBundle("ok", { "SKILL.md": SKILL_MD("ok") });
    expect(rejection(bundle).reason).toBe("content_sha256_missing");
  });

  it.each([
    ["characters outside the alphabet", "!!!!"],
    ["a length that is not a multiple of 4", "QUJD="],
    ["a non-canonical spelling of the same bytes", "QR=="],
  ])("base64 with %s is rejected", (_what, content) => {
    const bundle = skillBundle("ok", { "SKILL.md": SKILL_MD("ok") });
    const bad = { rel_path: "x.bin", encoding: "base64" as const, content };
    expect(rejection({ ...bundle, files: [...bundle.files, bad] })).toMatchObject({
      reason: "base64_malformed",
      rel_path: "x.bin",
    });
  });

  it("rejects file/directory path prefix collisions in either order and across case", () => {
    const fileFirst = skillBundle("ok", {
      "SKILL.md": SKILL_MD("ok"),
      sub: "file",
      "sub/child.md": "nested",
    });
    expect(rejection(fileFirst)).toMatchObject({
      kind: "skill_invalid_format",
      reason: "path_file_directory_collision",
    });
    const dirFirst = skillBundle("ok", {
      "SKILL.md": SKILL_MD("ok"),
      "Sub/child.md": "nested",
      sub: "file",
    });
    expect(rejection(dirFirst)).toMatchObject({
      kind: "skill_invalid_format",
      reason: "path_file_directory_collision",
    });
  });

  it("rejects Windows reserved device names in any rel_path segment", () => {
    const bundle = skillBundle("ok", {
      "SKILL.md": SKILL_MD("ok"),
      "refs/CON.txt": "bad",
    });
    expect(rejection(bundle)).toMatchObject({
      kind: "skill_invalid_format",
      reason: "path_reserved_name",
      rel_path: "refs/CON.txt",
    });
  });

  it("keeps the read-side path helper tolerant of names already on a POSIX disk", () => {
    // The device-name rule only applies when a bundle is created; a Skill installed before the
    // upgrade (e.g. references/aux.md) must stay readable on Linux and macOS.
    expect(relPathProblem("references/aux.md")).toBeNull();
    expect(relPathProblem("refs/CON.txt")).toBeNull();
  });

  it("rejects SKILL.md with unclosed YAML frontmatter", () => {
    const bundle = skillBundle("ok", {
      "SKILL.md": "---\nname: ok\n# missing closing fence\n",
    });
    expect(rejection(bundle)).toMatchObject({
      kind: "skill_invalid_format",
      reason: "skill_md_name_missing",
      rel_path: "SKILL.md",
    });
  });
});
