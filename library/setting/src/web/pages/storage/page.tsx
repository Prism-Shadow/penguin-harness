/**
 * Settings › Storage & backup, top to bottom: what the data takes and the ways to make room (the
 * storage plugin's first part), for an administrator the backup (the backup plugin's), the
 * import of a conversation, and what each Project and folder takes, folded. The archived chats are a
 * sub-page; the storage plugin's reviews are its own sub-pages (`storage/storage/<review>`).
 */
import { useProjectIfAny } from "@prismshadow/penguin-web/internal";
import { ArchivedCard } from "../../archived-card";
import { contributedVisible } from "../../settings-model";
import { TraceImportCard } from "../../trace-import-row";
import { Arriving } from "../arriving";
import { ContributedPart } from "../contributed";
import { SettingsFold } from "../fold";
import type { PageProps } from "../page";
import { ArchivedSubPage } from "../sub-pages";
import { T } from "./strings";

/** The contributed parts this page places itself. */
export const PLACES: readonly string[] = ["storage", "backup", "storageByProject"];
/** The page's own sub-pages. */
export const SUB_PAGES: readonly string[] = ["archived"];

export function StoragePage({ model }: PageProps) {
  const has = (name: string) =>
    model.contributed.some((s) => s.data.key === name && contributedVisible(s, model.viewer));
  // The import has a place only for someone who owns a Project, which the list of them says.
  const reading = useProjectIfAny()?.projectsLoading === true;
  return (
    <>
      <ContributedPart page="storage" name="storage" model={model} />
      {/* The storage plugin's part has this row among its own. */}
      {!has("storage") && <ArchivedCard />}
      <ContributedPart page="storage" name="backup" model={model} />
      <TraceImportCard />
      {has("storageByProject") && (
        <Arriving waits={reading}>
          <SettingsFold id="storage-by-project" title={T.byProject}>
            <ContributedPart page="storage" name="storageByProject" model={model} />
          </SettingsFold>
        </Arriving>
      )}
    </>
  );
}

export function StorageSubPage() {
  return <ArchivedSubPage />;
}
