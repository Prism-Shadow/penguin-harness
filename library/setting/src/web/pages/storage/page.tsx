/**
 * Settings › Storage & backup: what this server's data takes, making room, and for an
 * administrator the backup. The archived chats are a sub-page; the storage plugin's reviews are
 * its own sub-pages (`storage/storage/<review>`).
 */
import { ConversationsPage } from "../../conversations-page";
import { ContributedPart } from "../contributed";
import type { PageProps } from "../page";
import { ArchivedSubPage } from "../sub-pages";

/** The contributed parts this page places itself. */
export const PLACES: readonly string[] = ["storage", "backup"];
/** The page's own sub-pages. */
export const SUB_PAGES: readonly string[] = ["archived"];

export function StoragePage({ model }: PageProps) {
  return (
    <>
      <ContributedPart page="storage" name="storage" model={model} />
      <ConversationsPage />
      <ContributedPart page="storage" name="backup" model={model} />
    </>
  );
}

export function StorageSubPage() {
  return <ArchivedSubPage />;
}
