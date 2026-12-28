/** Checks a value against a JSON Schema an MCP server sent. */
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { describeError } from "./redaction.js";

type Check = (value: unknown) => string | undefined;
/** By schema object: a server's list keeps its schemas for as long as the list holds. */
const checks = new WeakMap<object, Check>();

/** How `value` breaks `schema`; undefined when it doesn't, or when nobody can read the schema. */
export function schemaProblem(schema: object, value: unknown): string | undefined {
  let check = checks.get(schema);
  if (check === undefined) {
    check = compile(schema);
    checks.set(schema, check);
  }
  return check(value);
}

function compile(schema: object): Check {
  try {
    // One for each schema: a validator keeps every schema it saw, and answers a second one of
    // the same `$id` by the first.
    const validator = new AjvJsonSchemaValidator();
    const validate = validator.getValidator(schema as Parameters<typeof validator.getValidator>[0]);
    return (value) => {
      try {
        const verdict = validate(value);
        return verdict.valid ? undefined : verdict.errorMessage;
      } catch (err) {
        return describeError(err);
      }
    };
  } catch {
    // A schema nobody can read says nothing about the value.
    return () => undefined;
  }
}
