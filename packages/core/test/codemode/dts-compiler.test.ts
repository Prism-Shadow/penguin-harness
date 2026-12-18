import { describe, expect, it } from "vitest";
import ts from "typescript";
import { approximateTokens } from "../../src/llm/context-limits.js";
import {
  FULL_NAMESPACE_OMISSION_COMMENT,
  MAX_DESCRIBE_DECLARATION_CHARS,
  MAX_INLINE_INPUT_DECLARATION_CHARS,
  MAX_INLINE_PROMPT_TOKENS,
  MAX_REF_EXPANSIONS,
  MAX_SCHEMA_DEPTH,
  PARTIAL_NAMESPACE_OMISSION_COMMENT,
  type CodemodeToolContractEntry,
  compareCodePoint,
  compileCodemodeDts,
  compileJsonSchemaToTs,
  compileToolDeclaration,
} from "../../src/codemode/dts-compiler.js";

function checkToolCalls(declaration: string, calls: string): void {
  const file = "codemode-tool.ts";
  const source = ts.createSourceFile(
    file,
    `interface Promise<T> { value: T }
declare const tools: {
${declaration}
};
${calls}`,
    ts.ScriptTarget.ES2023,
  );
  const options = { noLib: true, strict: true, noEmit: true };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (name) => (name === file ? source : undefined);
  const program = ts.createProgram([file], options, host);
  const diagnostics = [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
  ];
  expect(diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))).toEqual([]);
}

describe("PRFC-0044 M3: Deterministic .d.ts Contract Compiler", () => {
  describe("JSON Schema -> TypeScript mapping", () => {
    it("maps primitives, const, and enum literals deterministically", () => {
      expect(compileJsonSchemaToTs({ type: "string" })).toBe("string");
      expect(compileJsonSchemaToTs({ type: "number" })).toBe("number");
      expect(compileJsonSchemaToTs({ type: "integer" })).toBe("number");
      expect(compileJsonSchemaToTs({ type: "boolean" })).toBe("boolean");
      expect(compileJsonSchemaToTs({ type: "null" })).toBe("null");
      expect(compileJsonSchemaToTs({ const: "exact_val" })).toBe('"exact_val"');
      expect(compileJsonSchemaToTs({ const: 42 })).toBe("42");
      expect(compileJsonSchemaToTs({ enum: ["r", "rw", 1, true, null] })).toBe(
        '"r" | "rw" | 1 | true | null',
      );
      expect(compileJsonSchemaToTs({ enum: [] })).toBe("unknown");
    });

    it("maps anyOf / oneOf unions and collapses to unknown if any branch is unknown", () => {
      expect(
        compileJsonSchemaToTs({
          anyOf: [{ type: "string" }, { type: "integer" }],
        }),
      ).toBe("string | number");

      expect(
        compileJsonSchemaToTs({
          oneOf: [{ const: "a" }, { const: "b" }],
        }),
      ).toBe('"a" | "b"');

      // If any branch is unknown, collapse the whole union to unknown
      expect(
        compileJsonSchemaToTs({
          anyOf: [{ type: "string" }, {}],
        }),
      ).toBe("unknown");

      expect(
        compileJsonSchemaToTs({
          oneOf: [{ type: "number" }, { $ref: "https://example.com/external.json" }],
        }),
      ).toBe("unknown");
    });

    it("maps allOf intersections, drops unknown branches, and collapses when all branches are unknown", () => {
      expect(
        compileJsonSchemaToTs({
          allOf: [
            {
              type: "object",
              properties: { a: { type: "string" } },
              required: ["a"],
            },
            {},
            {
              type: "object",
              properties: { b: { type: "number" } },
            },
          ],
        }),
      ).toContain("&");

      const rendered = compileJsonSchemaToTs({
        allOf: [{ type: "string" }, {}, { type: "number" }],
      });
      expect(rendered).toBe("string & number");

      expect(
        compileJsonSchemaToTs({
          allOf: [{}, { $ref: "https://external.example/schema.json" }],
        }),
      ).toBe("unknown");
    });

    it("maps single items to Array<T> and prefixItems to tuples", () => {
      expect(
        compileJsonSchemaToTs({
          type: "array",
          items: { type: "string" },
        }),
      ).toBe("Array<string>");

      expect(
        compileJsonSchemaToTs({
          type: "array",
          items: { anyOf: [{ type: "string" }, { type: "number" }] },
        }),
      ).toBe("Array<string | number>");

      expect(
        compileJsonSchemaToTs({
          type: "array",
          prefixItems: [{ type: "string" }, { type: "integer" }, { type: "boolean" }],
        }),
      ).toBe("[string, number, boolean]");

      expect(
        compileJsonSchemaToTs({
          type: "array",
          prefixItems: [{ type: "string" }],
          items: { type: "number" },
        }),
      ).toBe("[string, ...Array<number>]");
    });

    it("sorts object properties by ASCII/UTF-16 code point order and renders additionalProperties", () => {
      const schemaA = {
        type: "object",
        properties: {
          z_last: { type: "string" },
          A_upper: { type: "number" },
          a_lower: { type: "boolean" },
          "kebab-key": { type: "integer" },
        },
        required: ["a_lower", "A_upper"],
        additionalProperties: { type: "string" },
      };
      const schemaB = {
        type: "object",
        properties: {
          "kebab-key": { type: "integer" },
          a_lower: { type: "boolean" },
          z_last: { type: "string" },
          A_upper: { type: "number" },
        },
        required: ["A_upper", "a_lower"],
        additionalProperties: { type: "string" },
      };

      const compiledA = compileJsonSchemaToTs(schemaA);
      const compiledB = compileJsonSchemaToTs(schemaB);
      expect(compiledA).toBe(compiledB);

      // Code point order: "A_upper" (65) < "a_lower" (97) < "kebab-key" (107) < "z_last" (122)
      const idxUpper = compiledA.indexOf("A_upper:");
      const idxLower = compiledA.indexOf("a_lower:");
      const idxKebab = compiledA.indexOf('"kebab-key"?:');
      const idxZ = compiledA.indexOf("z_last?:");
      const idxAdditional = compiledA.indexOf("[key: string]: string;");

      expect(idxUpper).toBeGreaterThan(-1);
      expect(idxUpper).toBeLessThan(idxLower);
      expect(idxLower).toBeLessThan(idxKebab);
      expect(idxKebab).toBeLessThan(idxZ);
      expect(idxZ).toBeLessThan(idxAdditional);
    });

    it("renders property descriptions as line-by-line // comments and escapes JSDoc */ in tool descriptions", () => {
      const tool: CodemodeToolContractEntry = {
        name: "my-special.tool",
        namespace: "custom",
        description: "Tool with */ closing comment sequence\nand second line",
        guidance: "Extra guidance with */ sequence",
        parameters: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Line 1 of property\r\nLine 2 with */ and // symbols",
            },
          },
          required: ["query"],
        },
        outputSchema: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
          },
          required: ["ok"],
        },
      };

      const decl = compileToolDeclaration(tool, "inline");
      // Escaped JSDoc closing sequence
      expect(decl.declaration).toContain("*\\/");
      expect(decl.declaration).not.toMatch(/Tool with \*\/ closing/);
      // Bracket notation for non-identifier tool name
      checkToolCalls(
        decl.declaration,
        `
        const result: Promise<{ ok: boolean }> = tools["my-special.tool"]({ query: "test" });
        // @ts-expect-error query must be a string
        tools["my-special.tool"]({ query: 3 });
      `,
      );
      // Line-by-line // property comments
      expect(decl.declaration).toContain(
        "// Line 1 of property\n    // Line 2 with */ and // symbols",
      );
      // Only LF newlines
      expect(decl.declaration).not.toContain("\r");
    });

    it("resolves local #/ $ref up to 32 expansions and degrades circular, external, or deep schemas to unknown", () => {
      // Valid local $ref
      const validRefSchema = {
        $defs: {
          Item: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        },
        type: "object",
        properties: {
          item: { $ref: "#/$defs/Item" },
        },
        required: ["item"],
      };
      expect(compileJsonSchemaToTs(validRefSchema)).toContain("id: string;");

      // Circular $ref -> unknown
      const circularSchema = {
        $defs: {
          Node: {
            type: "object",
            properties: {
              next: { $ref: "#/$defs/Node" },
            },
          },
        },
        $ref: "#/$defs/Node",
      };
      expect(compileJsonSchemaToTs(circularSchema)).toContain("next?: unknown;");

      // External $ref -> unknown
      expect(compileJsonSchemaToTs({ $ref: "http://example.com/schema.json#/Foo" })).toBe(
        "unknown",
      );

      // Exceeding 32 local $ref expansions -> subsequent refs degrade to unknown
      const manyRefsProperties: Record<string, unknown> = {};
      for (let i = 0; i < MAX_REF_EXPANSIONS + 5; i++) {
        manyRefsProperties[`p_${String(i).padStart(2, "0")}`] = { $ref: "#/$defs/Leaf" };
      }
      const manyRefsSchema = {
        $defs: {
          Leaf: { type: "string" },
        },
        type: "object",
        properties: manyRefsProperties,
      };
      const manyRefsResult = compileJsonSchemaToTs(manyRefsSchema);
      expect(manyRefsResult).toContain("p_00?: string;");
      expect(manyRefsResult).toContain("p_31?: string;");
      expect(manyRefsResult).toContain("p_32?: unknown;");

      // Exceeding MAX_SCHEMA_DEPTH (24) -> degrades inner level to unknown
      let deepSchema: Record<string, unknown> = { type: "string" };
      for (let i = 0; i < MAX_SCHEMA_DEPTH + 4; i++) {
        deepSchema = { type: "array", items: deepSchema };
      }
      expect(compileJsonSchemaToTs(deepSchema)).toContain("Array<unknown>");
    });
  });

  describe("Declaration caps (16,000 inline input cap & 64,000 describeTool cap)", () => {
    it("degrades input type to unknown when inline input schema exceeds 16,000 chars", () => {
      const hugeProps: Record<string, unknown> = {};
      for (let i = 0; i < 400; i++) {
        hugeProps[`field_${String(i).padStart(4, "0")}`] = {
          type: "string",
          description: "x".repeat(50),
        };
      }
      const tool: CodemodeToolContractEntry = {
        name: "huge_input_tool",
        namespace: "builtin",
        description: "Tool with massive input schema",
        parameters: {
          type: "object",
          properties: hugeProps,
        },
        outputSchema: { type: "boolean" },
      };

      const inlineDecl = compileToolDeclaration(tool, "inline");
      expect(inlineDecl.inputDegradedToUnknown).toBe(true);
      checkToolCalls(
        inlineDecl.declaration,
        `
        const result: Promise<boolean> = tools.huge_input_tool({ custom: 1 });
        tools.huge_input_tool("also accepted by the degraded declaration");
      `,
      );
      expect(inlineDecl.declaration.length).toBeLessThanOrEqual(MAX_INLINE_INPUT_DECLARATION_CHARS);
    });

    it("caps describeTool declaration at 64,000 chars with truncated: true", () => {
      const massiveProps: Record<string, unknown> = {};
      for (let i = 0; i < 1500; i++) {
        massiveProps[`prop_${String(i).padStart(4, "0")}`] = {
          type: "string",
          description: "y".repeat(60),
        };
      }
      const tool: CodemodeToolContractEntry = {
        name: "massive_describe_tool",
        namespace: "mcp:big",
        description: "Massive tool",
        parameters: {
          type: "object",
          properties: massiveProps,
        },
      };

      const describeDecl = compileToolDeclaration(tool, "describe");
      expect(describeDecl.truncated).toBe(true);
      expect(describeDecl.declaration.length).toBeLessThanOrEqual(MAX_DESCRIBE_DECLARATION_CHARS);
    });
  });

  describe("3,000-token namespace round-robin selection & byte-for-byte determinism", () => {
    it("selects cheapest tools per namespace in round-robin order and continues other namespaces when one namespace's next tool overflows", () => {
      // Create tools across 3 namespaces:
      // - builtin: 1 cheap tool, 1 expensive tool (~2,600 tokens)
      // - mcp:alpha: 2 cheap tools
      // - mcp:beta: 1 tool that exceeds the remaining budget on its first turn
      const builtinCheap: CodemodeToolContractEntry = {
        name: "read_file",
        namespace: "builtin",
        description: "Read file",
        parameters: { type: "object", properties: { path: { type: "string" } } },
        outputSchema: { type: "string" },
      };
      const builtinExpensive: CodemodeToolContractEntry = {
        name: "heavy_builtin",
        namespace: "builtin",
        description: "Heavy description " + "a".repeat(9500),
        parameters: { type: "object", properties: { x: { type: "string" } } },
        outputSchema: { type: "string" },
      };
      const alpha1: CodemodeToolContractEntry = {
        name: "mcp__alpha__one",
        namespace: "mcp:alpha",
        description: "Alpha one",
        parameters: { type: "object", properties: { a: { type: "string" } } },
        outputSchema: { type: "string" },
      };
      const alpha2: CodemodeToolContractEntry = {
        name: "mcp__alpha__two",
        namespace: "mcp:alpha",
        description: "Alpha two",
        parameters: { type: "object", properties: { b: { type: "string" } } },
        outputSchema: { type: "string" },
      };
      const betaHuge: CodemodeToolContractEntry = {
        name: "mcp__beta__huge",
        namespace: "mcp:beta",
        description: "Beta huge " + "b".repeat(13000),
        parameters: { type: "object", properties: { c: { type: "string" } } },
        outputSchema: { type: "string" },
      };

      const compiled = compileCodemodeDts([
        betaHuge,
        alpha2,
        builtinExpensive,
        alpha1,
        builtinCheap,
      ]);

      expect(compiled.selectedToolTokens).toBeLessThanOrEqual(MAX_INLINE_PROMPT_TOKENS);
      expect(approximateTokens(compiled.dts)).toBeLessThanOrEqual(MAX_INLINE_PROMPT_TOKENS);

      // Round 1:
      // - builtin picks its cheapest (`read_file`)
      // - mcp:alpha picks its cheapest (`mcp__alpha__one`)
      // - mcp:beta tries `mcp__beta__huge` (>3000 tokens), cannot fit, so ONLY mcp:beta exits
      // Round 2:
      // - builtin tries `heavy_builtin` (~2,400+ tokens): if it doesn't fit with alpha2, builtin exits while mcp:alpha still picks `mcp__alpha__two`!
      expect(compiled.selectedToolNames).toContain("read_file");
      expect(compiled.selectedToolNames).toContain("mcp__alpha__one");
      expect(compiled.selectedToolNames).toContain("mcp__alpha__two");
      expect(compiled.omittedToolNames).toContain("mcp__beta__huge");

      // Check omission comments:
      // builtin has 1 included + 1 omitted -> partial omission comment
      // mcp:beta has 0 included + 1 omitted -> full omission comment
      if (compiled.omittedToolNames.includes("heavy_builtin")) {
        expect(compiled.dts).toContain(PARTIAL_NAMESPACE_OMISSION_COMMENT);
      }
      expect(compiled.dts).toContain(FULL_NAMESPACE_OMISSION_COMMENT);
    });

    it("produces byte-for-byte identical .d.ts output regardless of input tool order", () => {
      const tools: CodemodeToolContractEntry[] = [
        {
          name: "write_file",
          namespace: "builtin",
          description: "Write file",
          parameters: {
            type: "object",
            properties: {
              file_path: { type: "string" },
              content: { type: "string" },
            },
            required: ["file_path", "content"],
          },
          outputSchema: {
            type: "object",
            properties: { bytes: { type: "integer" }, file_path: { type: "string" } },
            required: ["file_path", "bytes"],
          },
        },
        {
          name: "read_file",
          namespace: "builtin",
          description: "Read file",
          parameters: {
            type: "object",
            properties: {
              limit: { type: "integer" },
              file_path: { type: "string" },
            },
            required: ["file_path"],
          },
          outputSchema: { type: "string" },
        },
        {
          name: "mcp__github__get_issue",
          namespace: "mcp:github",
          description: "Get issue",
          parameters: {
            type: "object",
            properties: { issue_number: { type: "integer" }, repo: { type: "string" } },
            required: ["repo", "issue_number"],
          },
        },
      ];

      const forward = compileCodemodeDts(tools);
      const reversed = compileCodemodeDts([...tools].reverse());
      expect(forward.dts).toBe(reversed.dts);
      expect(forward.selectedToolNames).toEqual(reversed.selectedToolNames);
      expect(compareCodePoint("A", "a")).toBe(-1);
      expect(compareCodePoint("a", "A")).toBe(1);
      expect(compareCodePoint("same", "same")).toBe(0);
    });

    it("omits discovery helper declarations when all tools are inlined and strips input comments when configured", () => {
      const tool: CodemodeToolContractEntry = {
        name: "read_file",
        namespace: "builtin",
        description: "Read a file",
        parameters: {
          type: "object",
          properties: {
            file_path: { type: "string", description: "Verbose input parameter note" },
          },
          required: ["file_path"],
        },
        outputSchema: {
          type: "object",
          properties: {
            content: { type: "string", description: "Returned file content" },
          },
          required: ["content"],
        },
      };

      const full = compileCodemodeDts([tool]);
      expect(full.omittedToolNames).toEqual([]);
      expect(full.dts).not.toContain("ALL_TOOLS");
      expect(full.dts).not.toContain("searchTools");
      expect(full.dts).not.toContain("describeTool");
      expect(full.dts).not.toContain("mcp__...");
      expect(full.dts).toContain("// Verbose input parameter note");
      expect(full.dts).toContain("// Returned file content");

      const compact = compileCodemodeDts([tool], { includeInputPropertyComments: false });
      expect(compact.dts).not.toContain("// Verbose input parameter note");
      expect(compact.dts).toContain("// Returned file content");

      const omitted = compileCodemodeDts([
        tool,
        {
          name: "huge_tool",
          namespace: "builtin",
          description: "Overflow " + "x".repeat(13_000),
          parameters: { type: "object", properties: {} },
        },
      ]);
      expect(omitted.omittedToolNames).toContain("huge_tool");
      expect(omitted.dts).toContain("ALL_TOOLS");
      expect(omitted.dts).toContain("searchTools");
      expect(omitted.dts).toContain("describeTool");
    });
  });
});
