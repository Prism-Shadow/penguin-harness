import { Activity, type ReactNode } from "react";
import { WallpaperSurface, Button, EmptyState, Skeleton } from "@prismshadow/penguin-ui";
import { ListFailedState, S, apiErrorText } from "@prismshadow/penguin-web/internal";
import { MessageStream } from "../message-stream";
import { ChatDropRegion } from "../drop-zone";
import { ConversationOutline } from "../conversation-outline";
import { ComposerFooter } from "./composer-footer";
import { DraftView } from "./draft-view";
import { GoalStatusBanner } from "../goal-banner";
import { RouteOfflineNotice } from "../route-offline-notice";
import {
  OFFLINE_CONTEXT,
  OfflineHistoryNote,
  OfflineSessionHistory,
  dockMachineCover,
  offlineItems,
} from "../offline-session-history";
import { HistoryLoadFailed } from "../history-load-failed";
import { HistoryLoading } from "../history-loading";
import { HistoryUnread } from "../history-unread";
import { RequestFailureDialog } from "../request-failure-dialog";
import { MachineRestartNotice } from "../machine-restart-notice";
import { UnsavedNotice } from "../unsaved-notice";
import {
  ChatDockArea,
  DockCoverProvider,
  DockPanel,
  DockLauncher,
  measureComposer,
  measureMergedComposer,
} from "../../dock";
import { ChatDockProvider } from "../session/main-dock-context";
import {
  ConversationCitedFiles,
  ModelPickerModal,
  PathCapsulesProvider,
} from "@prismshadow/penguin-web/internal-hub";
import { ArchivedSessionStub } from "../archived-session-stub";
import { GoneConversation } from "../gone-conversation";
import { AFTER_DELETE, pathAfterDelete } from "../../lib/leaving-session";
import type { MainChatView } from "./main-chat-view";

/** The scroll-up backfill while the conversation's machine is out of reach. */
const NO_LOAD = () => {};

export function renderMainChatBody(scope: MainChatView, toolbar: ReactNode) {
  const {
    navigate,
    location,
    company,
    projectId,
    sessionsLoading,
    listFailure,
    machineLabels,
    removeSession,
    replace,
    models,
    modelsRead,
    parkedDraftId,
    draft,
    pageMachineId,
    onDraftWorkspace,
    onDraftAgent,
    setFetchedSession,
    routed,
    selected,
    archivedRow,
    stream,
    allItems,
    failureShown,
    setFailureShown,
    modelAsked,
    setModelAsked,
    onPickSessionModel,
    activeModelRef,
    outline,
    streamScrollRef,
    railFit,
    routeSessionOwner,
    routeSessionPending,
    routeSessionOffline,
    offlineHistory,
    routeOutcome,
    composerRef,
    addComposerReference,
    newChat,
    ctx,
    subagentQuestions,
    rightMount,
    bottomMount,
    chatDock,
    emptyChat,
    input,
    folderNotice,
  } = scope;
  const showDocks =
    scope.hostsAppPanel ||
    (scope.paneFocused && archivedRow === null && routeOutcome !== "deleted");
  // A conversation whose machine is out of reach (or was, and is being read afresh): its
  // transcript stays where it is, read-only, and the input box carries the machine's state.
  const offline = offlineHistory && (selected || routeSessionPending) ? offlineHistory : null;
  const liveReady = !stream.loading && !stream.error;
  const copy = offline !== null ? offlineItems(offline) : null;
  // While the live read cannot show (held for the machine, reading again now that it is back,
  // given up), the copy stands in — in the same stream, so the reader stays where they were.
  const showCopy = copy !== null && !liveReady;
  // The same machine, said the same way, over the dock's panels while it is out of reach.
  return (
    <DockCoverProvider
      cover={dockMachineCover(offline, liveReady)}
      sessionId={scope.draft ? null : scope.routeSessionId}
    >
      <ChatDockProvider value={chatDock}>
        <ChatDockArea
          mounts={showDocks ? [rightMount, bottomMount] : null}
          sessionId={scope.draft ? null : scope.routeSessionId}
          toolbar={toolbar}
          right={
            showDocks &&
            rightMount.view && (
              <DockPanel
                view={rightMount.view}
                open={rightMount.open}
                animateEntrance={rightMount.animateEntrance}
                panelBadges={{ agents: subagentQuestions !== null }}
              />
            )
          }
        >
          <div data-dock-bottom-area className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* The chat area, and the only region a dragged file may be dropped on (#311): it
                covers the conversation and the composer in both branches below, and nothing else
                — the sidebar, the mobile top bar, the toolbar above and the docked panels beside
                it (terminal panes included) are all outside, where a file drop is inert (see
                drop-zone.tsx). `relative` bounds the drop overlay to this column. */}
            <ChatDropRegion className="relative flex min-h-0 min-w-0 flex-1 flex-col">
              {draft ? (
                // Draft state: DraftView's vertically centered input card + Agent / Workspace
                // selection panel; the Session is only created once the first message is sent. Keyed
                // by Project (switching Project remounts onto that Project's draft cache) and by the
                // parked-draft id — falling back to location.key for `/chat/new`, so clicking "New
                // chat" while already on the draft page (which just parked the typed text) remounts
                // onto the freshly cleared cache. (Agent selection happens inside the draft itself,
                // so it's not part of the key.)
                <DraftView
                  key={`draft:${projectId}:${parkedDraftId ?? location.key}`}
                  projectId={projectId}
                  models={models}
                  {...(modelsRead ? { onModelsNeeded: modelsRead.again } : {})}
                  modelsRead={modelsRead}
                  {...(parkedDraftId !== null ? { draftId: parkedDraftId } : {})}
                  composerRef={composerRef}
                  ownsDocks={scope.ownsDocks}
                  onWorkspaceChange={onDraftWorkspace}
                  onAgentChange={onDraftAgent}
                />
              ) : (
                // Keyed by Session: the whole block does a light fade-in when switching sessions.
                <div
                  key={routed?.sessionId ?? "empty"}
                  data-prompt-input-room=""
                  className="relative anim-fade flex min-h-0 flex-1 flex-col"
                >
                  {archivedRow ? (
                    <ArchivedSessionStub
                      session={archivedRow}
                      onUnarchived={(row) => {
                        // Back among the conversations: the list takes the row (and counts it),
                        // and this page loads the conversation in its place.
                        setFetchedSession(row);
                        replace(row);
                      }}
                      onDeleted={(row) => {
                        removeSession(row.sessionId);
                        navigate(pathAfterDelete(scope.sessions, row), { state: AFTER_DELETE });
                      }}
                    />
                  ) : selected ? (
                    <>
                      {offline !== null ? (
                        copy === null && <OfflineHistoryNote copy={offline.copy} />
                      ) : stream.error ? (
                        // History failed to load: say why and offer the way on, instead of staying on
                        // a misleading empty state — for a conversation on a machine out of reach,
                        // the machine's state rather than the transport's error.
                        <div className="style-penguin contents">
                          <HistoryLoadFailed
                            projectId={projectId}
                            sessionId={selected.sessionId}
                            error={stream.error}
                            cause={stream.errorCause}
                            onRetry={stream.retry}
                          />
                        </div>
                      ) : stream.loading ? (
                        // The skeleton, and past a second, for a conversation on a machine, how far
                        // its newest messages have come over and how the link stands.
                        <div className="style-penguin contents">
                          <HistoryLoading
                            projectId={projectId}
                            sessionId={selected.sessionId}
                            progress={stream.transfer.window}
                            onRetryNow={stream.retryNow}
                          />
                        </div>
                      ) : null}
                      {/* A resumed pane reopens its stream. Keep the composer mounted while
                          history loads so its unsent text, files and selection survive. */}
                      <Activity mode={liveReady || showCopy ? "visible" : "hidden"}>
                        {/* The empty state shares the same structure as the message stream (message
                           area + bottom input area). The first message leaves the composer in place. */}
                        {/* `relative`: the floating dock launcher below anchors to this body —
                            the region between the toolbar and the composer — so clamping to
                            it keeps the launcher off both. On a phone the ball rides over the
                            transcript's right edge, so a Compact work group's head
                            (ActivityGroup) ends its pager short of it through
                            --activity-head-reserve. */}
                        <div className="style-penguin relative min-h-0 flex-1 max-sm:[--activity-head-reserve:62px]">
                          {showCopy && copy.length === 0 ? (
                            <OfflineHistoryNote copy={{ items: copy }} />
                          ) : emptyChat ? (
                            <div className="flex h-full items-center justify-center px-4">
                              <p className="text-lg font-medium text-gray-400 dark:text-gray-500">
                                {S.chat.emptyGreeting}
                              </p>
                            </div>
                          ) : (
                            // An organization's conversation cites the organization's files
                            // by path; they read as capsules, as they do in its channels, and a
                            // file capsule opens the file in the dock's preview tab.
                            <PathCapsulesProvider
                              projectId={
                                selected?.orgId !== undefined || company.workMode === "company"
                                  ? projectId
                                  : null
                              }
                            >
                              <ConversationCitedFiles projectId={projectId} orgId={selected?.orgId}>
                                <MessageStream
                                  items={showCopy ? copy : allItems}
                                  // The copy's own count, apart from every live version.
                                  version={showCopy ? -1 - copy.length : stream.version}
                                  ctx={offline !== null ? OFFLINE_CONTEXT : ctx}
                                  scrollElRef={streamScrollRef}
                                  // The selection menu's "Add to conversation": the excerpt is staged
                                  // in this composer as a chip, the same way the Files panel stages a
                                  // quoted range.
                                  onAddExcerpt={addComposerReference}
                                  // Scroll-up backfill of older history windows (tail-first
                                  // loading): near-top scrolling prepends the previous window,
                                  // scroll position anchored (see MessageStream).
                                  older={{
                                    hasMore: stream.older.hasMore,
                                    loading: stream.older.loading,
                                    error: stream.older.error,
                                    errorCause: stream.older.errorCause,
                                    prependedCount: stream.prefixItems.length,
                                    // Nothing earlier is asked of a machine out of reach; the
                                    // row above keeps its place, saying nothing, until it is back.
                                    onLoad: offline === null ? stream.loadOlder : NO_LOAD,
                                    transfer: stream.transfer,
                                    beyondTail: stream.older.beyondTail,
                                    rereads: stream.older.rereads,
                                    held: stream.older.held,
                                  }}
                                  // Tick-rail minimap over the stream's left gutter (zero layout
                                  // width; hides itself when the gutter is too narrow or the
                                  // pointer can't hover).
                                  outline={
                                    !showCopy && (
                                      <ConversationOutline
                                        entries={outline}
                                        turnOffset={stream.outlineOffset}
                                        version={stream.version}
                                        scrollRef={streamScrollRef}
                                        running={stream.taskState !== "idle"}
                                        fit={railFit}
                                      />
                                    )
                                  }
                                />
                              </ConversationCitedFiles>
                            </PathCapsulesProvider>
                          )}
                          {/* Not under a copy, whose own cover says where the machine stands. */}
                          <div className="style-penguin contents">
                            <HistoryUnread
                              unread={showCopy ? null : stream.unread}
                              onRetry={stream.retry}
                            />
                          </div>
                          {/* The right dock's floating launcher: rides this body's right edge
                              while that dock is hidden, and opens its panels in one click. */}
                          {scope.paneFocused && (
                            <DockLauncher agentsPending={subagentQuestions !== null} />
                          )}
                          <RequestFailureDialog
                            failure={failureShown?.failure ?? null}
                            press={failureShown?.press ?? null}
                            sessionId={selected?.sessionId ?? null}
                            sessionModel={activeModelRef}
                            workspace={selected?.workspace ?? null}
                            onClose={() => setFailureShown(null)}
                          />
                          {models !== null && (
                            <ModelPickerModal
                              open={modelAsked}
                              onClose={() => setModelAsked(false)}
                              title={S.chat.switchModelTitle}
                              models={models.models}
                              value={activeModelRef}
                              {...(models.defaultModel !== undefined
                                ? { defaultModel: models.defaultModel }
                                : {})}
                              onPick={({ provider, modelId }) => {
                                setModelAsked(false);
                                onPickSessionModel({ provider, modelId }, true);
                              }}
                            />
                          )}
                        </div>
                      </Activity>
                      {/* Its own Activity: the input box stands while the machine is out of
                          reach, its cover saying where things stand, over the copy or a note. */}
                      <Activity mode={liveReady || offline !== null ? "visible" : "hidden"}>
                        <div
                          ref={
                            bottomMount.open && bottomMount.view?.merged
                              ? measureMergedComposer
                              : measureComposer
                          }
                          className="style-penguin shrink-0"
                        >
                          {/* The page's foot (ComposerFooter): the goal bar, notices and composer on
                              the transcript's centred column. */}
                          <ComposerFooter>
                            {/* Goal banner docked above the composer: an in-flight goal's progress
                                (restored on load while still active), or the terminal state reached
                                during this page's lifetime. The stop button is the composer's
                                regular stop (one abort ends the whole goal loop). */}
                            {/* A conversation on a machine whose server needs a restart: its live
                                updates stay away until then, and this says so instead of the
                                stream retrying in silence. */}
                            {!draft && pageMachineId !== null && (
                              <MachineRestartNotice machineId={pageMachineId} />
                            )}
                            {!draft && selected?.unsaved && (
                              <UnsavedNotice unsaved={selected.unsaved} />
                            )}
                            {stream.goal && <GoalStatusBanner goal={stream.goal} />}
                            {folderNotice}
                            {input}
                          </ComposerFooter>
                        </div>
                      </Activity>
                    </>
                  ) : offline !== null ? (
                    // A link the list does not hold yet: the copy, and the cover where the
                    // input box stands once the conversation is known.
                    <OfflineSessionHistory {...offline} />
                  ) : routeSessionOffline ? (
                    <RouteOfflineNotice
                      owner={routeSessionOwner}
                      offline={scope.offlineMachineIds}
                      disconnected={scope.disconnectedMachineIds}
                      labels={machineLabels}
                    />
                  ) : routeOutcome === "deleted" ||
                    ((!sessionsLoading || listFailure !== null) && routeOutcome === "notFound") ? (
                    // Gone, or a dead link: said in place, with the one way on that fits the mode
                    // — a new conversation, or back to the organization in company mode.
                    <GoneConversation
                      deleted={routeOutcome === "deleted"}
                      typed={scope.typedText}
                      keep={scope.keepTyped}
                      onNewChat={company.workMode === "company" ? null : scope.newChatWithTyped}
                      onOverview={() => navigate("/org")}
                    />
                  ) : (!sessionsLoading || listFailure !== null) &&
                    scope.probeUnanswered &&
                    scope.routeSessionId ? (
                    <HistoryLoadFailed
                      projectId={projectId}
                      sessionId={scope.routeSessionId}
                      error={apiErrorText(scope.probeUnanswered.cause)}
                      cause={scope.probeUnanswered.cause}
                      onRetry={() => {
                        scope.retryRoute();
                        void listFailure?.retry();
                      }}
                    />
                  ) : listFailure !== null && !scope.routeSessionId ? (
                    // No conversation is named, and which one was last isn't known.
                    <ListFailedState failure={listFailure} />
                  ) : sessionsLoading || routeSessionPending ? (
                    <div className="space-y-3 p-6">
                      <Skeleton className="h-5 w-1/2" />
                    </div>
                  ) : (
                    <EmptyState
                      title={S.chat.noSessions}
                      action={<Button onClick={newChat}>{S.nav.newChat}</Button>}
                    />
                  )}
                </div>
              )}
            </ChatDropRegion>

            {showDocks && bottomMount.view && (
              <DockPanel
                view={bottomMount.view}
                open={bottomMount.open}
                animateEntrance={bottomMount.animateEntrance}
                panelBadges={{ agents: subagentQuestions !== null }}
              />
            )}
          </div>
        </ChatDockArea>
      </ChatDockProvider>
    </DockCoverProvider>
  );
}
