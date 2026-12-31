/**
 * A Project's config file that is not TOML. Nothing in it can be read then, so a request that needs
 * one of its settings is refused with the file and the line to mend, and the Project list, which
 * has to answer for the other Projects, carries the same facts on the Project's entry.
 */
import type { ProjectConfigSyntaxError } from "@prismshadow/penguin-core";
import { HttpError, isHttpError } from "@prismshadow/penguin-library-http/errors";
import type { ProjectConfigFault } from "@prismshadow/penguin-library-session";

const CODE = "project_config_unreadable";

/** `500 project_config_unreadable`: a 5xx, since the request is fine and works once the file is. */
export function unreadableConfig(err: ProjectConfigSyntaxError): HttpError {
  const { file, line, column, reason } = err;
  const fault: ProjectConfigFault = { file, line: `${line}`, column: `${column}`, reason };
  return new HttpError(500, CODE, err.message, undefined, { ...fault });
}

/** What {@link unreadableConfig} says about the file; undefined for any other error. */
export function configFaultOf(err: unknown): ProjectConfigFault | undefined {
  if (!isHttpError(err) || err.code !== CODE) return undefined;
  return err.details as unknown as ProjectConfigFault;
}
