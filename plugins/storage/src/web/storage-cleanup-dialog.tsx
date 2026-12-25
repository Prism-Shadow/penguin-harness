/**
 * Clean up temporary files (Settings › Storage & backup): the review of what the server says
 * can be removed safely now, then the removal. A page of its own (settings-page.ts) in the reviews'
 * frame (storage-review-body.tsx), which goes back to the Storage page when it is done.
 *
 * - On top, the idle age; changing it reviews again once typing rests. A review measures first, so
 *   it can take a while: the first one shows placeholders and a line saying so, a later one keeps
 *   the list on screen. The review, the age and the choice are kept while the reader is on another
 *   page; coming back reviews again and keeps the choice on what is still there.
 * - The review list (storage-review-list.tsx), grouped in this order, empty groups hidden:
 *   scratchpads of deleted chats, scratchpads of idle chats (with what removing them costs),
 *   orphaned temporary workspaces, Agent caches (with what removing them costs), and the server's
 *   caches (an admin's alone). A scratchpad is named by its chat's title (never by its folder,
 *   whose name is an id), the rest by their folder's name; each row says where it lives and
 *   when it was last used. What the server picks is chosen to begin with.
 * - The foot counts the choice and its size; Delete asks first (the count and the size), then
 *   removes, says what went, what it freed and what was left, and goes back to the page, which
 *   reads its usage again (the server measures what the cleanup touched).
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  FieldError,
  Input,
  InsetGroup,
  InsetGroupContent,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastAttention, toastInfo, toastSuccess } from "@prismshadow/penguin-ui";
import { useStore } from "zustand/react";
import {
  formatDateTime,
  formatRelativeShort,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import type { StorageCleanupItem } from "../types";
import {
  CLEANUP_DEFAULT_DAYS,
  CLEANUP_MAX_DAYS,
  CLEANUP_MIN_DAYS,
  chosenBytes,
  chosenItems,
  createCleanupStore,
} from "./storage-cleanup-state";
import { formatSize } from "./storage-format";
import { reportFailure, useKept, useKeptState } from "./storage-kept";
import { DeleteConfirm, ReviewFoot } from "./storage-review-foot";
import { ReviewEmpty, ReviewPage, ReviewWaiting } from "./storage-review-body";
import { ReviewList, type ReviewGroup, type ReviewItem } from "./storage-review-list";
import { S } from "./strings";

/** How long typing in the idle-age field rests before the review is asked again. */
const DAYS_DEBOUNCE_MS = 400;

/** The idle age typed, when it is one the server accepts; null otherwise. */
export function parseCleanupDays(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= CLEANUP_MIN_DAYS && n <= CLEANUP_MAX_DAYS ? n : null;
}

/** The review's groups, in order: each with its words and the items it holds. */
const GROUPS: ReadonlyArray<{
  key: string;
  holds: (item: StorageCleanupItem) => boolean;
  label: () => string;
  note?: () => string;
}> = [
  {
    key: "orphanScratchpads",
    holds: (item) => item.kind === "scratchpad" && item.reason === "orphan",
    label: () => S.storage.temp.orphanScratchpads,
  },
  {
    key: "idleScratchpads",
    holds: (item) => item.kind === "scratchpad" && item.reason === "idle",
    label: () => S.storage.temp.idleScratchpads,
    note: () => S.storage.temp.idleScratchpadsNote,
  },
  {
    key: "workspaces",
    holds: (item) => item.kind === "workspace",
    label: () => S.storage.temp.workspaces,
  },
  {
    key: "agentCaches",
    holds: (item) => item.kind === "agentCache",
    label: () => S.storage.temp.agentCaches,
    note: () => S.storage.temp.agentCachesNote,
  },
  {
    key: "serverCaches",
    holds: (item) => item.kind === "serverCache",
    label: () => S.storage.temp.serverCaches,
    note: () => S.storage.temp.serverCachesNote,
  },
];

/** Where an item lives: its Project and its Agent, as far as the item says. */
function placeOf(item: StorageCleanupItem): string | undefined {
  if (item.projectName !== undefined && item.agentName !== undefined) {
    return `${item.projectName} › ${item.agentName}`;
  }
  return item.projectName;
}

/** One item as a review row. */
function rowOf(item: StorageCleanupItem): ReviewItem {
  // A scratchpad goes by its chat's title. Its folder's name is the chat's id, never shown: one
  // whose chat is gone reads as such, and one whose title is not the viewer's to read (another
  // user's Project, for an admin) as another user's chat. The rest go by their folder's name.
  const title =
    item.kind !== "scratchpad"
      ? item.is === "installImage"
        ? S.storage.temp.installImage
        : item.name
      : item.reason === "orphan"
        ? S.storage.temp.deletedChat
        : item.title === undefined
          ? S.storage.temp.hiddenChat
          : (item.title ?? S.storage.untitledChat);
  const used = item.lastActiveAt ?? item.lastModifiedAt;
  const place = placeOf(item);
  return {
    key: item.id,
    title,
    value: formatSize(item.bytes),
    ...(place !== undefined ? { meta: place } : {}),
    ...(used !== null ? { time: formatRelativeShort(used), timeTitle: formatDateTime(used) } : {}),
  };
}

export function cleanupGroups(items: readonly StorageCleanupItem[]): ReviewGroup[] {
  return GROUPS.map((group) => {
    const held = items.filter(group.holds);
    return {
      key: group.key,
      label: group.label(),
      ...(group.note !== undefined ? { note: group.note() } : {}),
      total: formatSize(held.reduce((n, item) => n + item.bytes, 0)),
      items: held.map((item) => rowOf(item)),
    };
  }).filter((group) => group.items.length > 0);
}

/** What the review keeps while another page is on screen (`SettingsPageProps.kept`). */
const STORE = "review:temporary-files";
const DAYS = "review:temporary-files:days";

export function StorageCleanupReview({ openSubPage, kept, foot }: SettingsPageProps) {
  const store = useKept(kept, STORE, () => createCleanupStore(reportFailure));
  const state = useStore(store);
  const [days, setDays] = useKeptState(kept, DAYS, String(CLEANUP_DEFAULT_DAYS));
  const [confirming, setConfirming] = useState(false);
  const field = useId();
  /** Whether the page is still on screen when the removal ends. */
  const onScreen = useRef(false);

  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      store.getState().dispose();
    };
  }, [store]);

  // A review at once on entering; for a new age, once typing rests.
  const typed = useRef(false);
  const age = parseCleanupDays(days);
  useEffect(() => {
    if (age === null) return;
    const rest = typed.current ? DAYS_DEBOUNCE_MS : 0;
    const timer = setTimeout(() => void store.getState().load(age), rest);
    return () => clearTimeout(timer);
  }, [store, age]);

  const count = chosenItems(state).length;
  const bytes = chosenBytes(state);

  const remove = async () => {
    const result = await store.getState().remove();
    setConfirming(false);
    if (result === null) return;
    const failed = result.skipped.filter((s) => s.reason === "failed").length;
    const skipped = result.skipped.length - failed;
    const text = S.storage.temp.summary(result.removed, formatSize(result.bytes), skipped, failed);
    if (failed > 0) toastAttention(text);
    else if (result.removed > 0) toastSuccess(text);
    else toastInfo(text);
    // This review is done: the next one starts from what the server picks then.
    kept.delete(STORE);
    kept.delete(DAYS);
    if (onScreen.current) openSubPage(null);
  };

  const review = state.review;
  const listed = review !== null && review.items.length > 0;
  return (
    <>
      <ReviewPage
        label={S.storage.cleanTemp}
        view={
          review === null
            ? state.error !== null
              ? "failed"
              : "waiting"
            : listed
              ? "list"
              : "empty"
        }
        controls={
          <InsetGroup>
            <InsetGroupContent>
              <Item size="sm">
                <ItemContent>
                  <ItemTitle className="font-normal">
                    <label htmlFor={field}>{S.storage.temp.idleDays}</label>
                    {state.loading && review !== null && (
                      <Spinner
                        aria-label={S.storage.temp.reviewing}
                        className="text-muted-foreground"
                      />
                    )}
                  </ItemTitle>
                  <ItemDescription id={`${field}-hint`}>
                    {S.storage.temp.idleDaysHint}
                  </ItemDescription>
                  {age === null && (
                    <FieldError id={`${field}-error`}>
                      {S.storage.temp.idleDaysInvalid(CLEANUP_MIN_DAYS, CLEANUP_MAX_DAYS)}
                    </FieldError>
                  )}
                </ItemContent>
                <ItemActions>
                  <Input
                    id={field}
                    type="number"
                    inputMode="numeric"
                    data-size="sm"
                    className="w-20"
                    min={CLEANUP_MIN_DAYS}
                    max={CLEANUP_MAX_DAYS}
                    value={days}
                    aria-invalid={age === null || undefined}
                    aria-describedby={`${field}-hint${age === null ? ` ${field}-error` : ""}`}
                    onChange={(e) => {
                      typed.current = true;
                      setDays(e.target.value);
                    }}
                  />
                  <span className="text-sm text-muted-foreground">{S.storage.temp.idleUnit}</span>
                </ItemActions>
              </Item>
            </InsetGroupContent>
          </InsetGroup>
        }
      >
        {review === null ? (
          state.error !== null ? (
            <ReviewEmpty>{S.storage.temp.reviewFailed(state.error)}</ReviewEmpty>
          ) : (
            <ReviewWaiting label={S.storage.temp.reviewing} />
          )
        ) : (
          <>
            {state.error !== null && (
              <p className="px-4 text-sm text-muted-foreground">
                {S.storage.temp.reviewFailed(state.error)}
              </p>
            )}
            {listed ? (
              <ReviewList
                groups={cleanupGroups(review.items)}
                selected={state.selected}
                onChange={(next) => store.getState().setSelected(next)}
              />
            ) : (
              <ReviewEmpty>{S.storage.temp.empty}</ReviewEmpty>
            )}
          </>
        )}
      </ReviewPage>
      {foot(
        listed ? (
          <ReviewFoot
            count={count}
            status={S.storage.selected(count, formatSize(bytes))}
            label={S.storage.delete}
            busy={state.busy}
            onDelete={() => setConfirming(true)}
          />
        ) : null,
      )}
      <DeleteConfirm
        open={confirming}
        title={S.storage.temp.confirmTitle(count)}
        body={S.storage.temp.confirmBody(count, formatSize(bytes))}
        label={S.storage.delete}
        busy={state.busy}
        onClose={() => setConfirming(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
