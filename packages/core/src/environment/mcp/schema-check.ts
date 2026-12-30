/** Checks a value against a JSON Schema an MCP server sent. */
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";

/** How `value` breaks `schema`; undefined when it doesn't, or when nobody can read the schema. */
export function schemaProblem(schema: object, value: unknown): string | undefined {
  try {
    // A new one each time: a validator answers a second schema of the same `$id` by the first.
    const validator = new AjvJsonSchemaValidator();
    const validate = validator.getValidator(schema as Parameters<typeof validator.getValidator>[0]);
    return validate(value).errorMessage;
  } catch {
    // A schema nobody can read says nothing about the value.
    return undefined;
  }
}
