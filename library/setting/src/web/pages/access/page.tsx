/**
 * Settings › Agent access: what Agents may touch. The sandbox new chats start with (an
 * administrator's to change), and the browser they drive. A sandbox backend's options are a
 * sub-page (`access/<package>`).
 */
import { SandboxPages } from "../../plugins-pages";
import { ContributedPart } from "../contributed";
import type { PageProps } from "../page";

/** The contributed parts this page places itself. */
export const PLACES: readonly string[] = ["browserBackend", "browser", "chromeExtension"];

export function AccessPage({ sub, machine, model }: PageProps) {
  return (
    <>
      {model.viewer.isAdmin && (
        <SandboxPages sub={sub} machine={machine} model={model} hero={null} />
      )}
      <ContributedPart page="access" name="browserBackend" model={model} />
      <ContributedPart page="access" name="browser" model={model} />
      <ContributedPart page="access" name="chromeExtension" model={model} />
    </>
  );
}

export function AccessSubPage({ sub, machine, model }: PageProps) {
  return <SandboxPages sub={sub} machine={machine} model={model} hero={null} />;
}
