import { useStore } from '@nanostores/react'
import { type ComponentProps, type SetStateAction, useCallback, useEffect, useMemo, useState } from 'react'

import { useChatWorkspaceNames } from '@/app/workspaces/session-workspaces'
import { type SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { sessionMatchesSearch } from '@/lib/session-search'
import { allMessagingSessionSourceIds, normalizeSessionSource } from '@/lib/session-source'
import { useStoreSelector } from '@/lib/use-session-slice'
import { $hiddenSidebarAgents, $sidebarAgentExpanded } from '@/store/agent-sidebar-preferences'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import {
  $pinnedSessionIds,
  $sessionsLimit,
  $sidebarOrdering,
  $sidebarShowArchived,
  $sidebarStatusFilter
} from '@/store/layout'
import { notifyError } from '@/store/notifications'
import { $portalNonExplicitShelfSessions, $portalProjectSessions } from '@/store/portal-projects'
import {
  $portalCarriedSessions,
  $portalNoProjectPreviewSessions,
  sidebarPortalCarriedRows,
  sidebarPortalNoProjectPreviewRows,
  withPortalCarriedMembership
} from '@/store/portal-projects-carried'
import { $sessionListProfileScope, messagingTotalsKey, sidebarProfileForScope } from '@/store/profile'
import {
  $cronSessions,
  $messagingPlatformTotals,
  $messagingSessions,
  $messagingTruncated,
  $sessionProfilesTruncated,
  $sessions,
  $sessionsLoadError,
  $sessionsLoading,
  sessionPinId
} from '@/store/session'
import { $sessionDotStateById, type SessionDotState } from '@/store/session-dot-state'
import { $unconfirmedPinWrites } from '@/store/session-pin-sync'
import { $removedSessionIds } from '@/store/session-removal'
import { markSessionUnread } from '@/store/session-unread-remote'
import { $sessionWindows } from '@/store/session-windows'
import { $archivedSessions, $archivedSessionsLoading, loadArchivedSessions } from '@/store/sidebar-archive'
import { $sidebarEffectiveHideMessaging, $sidebarMessagingEligible } from '@/store/sidebar-messaging'

import { byChatActivity } from './portal/agent-chat-order'
import { fullWindowConnections, messagingPageOwners } from './portal/agent-paging'
import { isDelegatedSubagent } from './portal/portal-branch-groups'
import {
  effectivePortalOrdering,
  filterPortalSessions,
  hasPortalSessionFilter,
  narrowingStatusFilter
} from './portal/portal-session-filter'
import { openProvisionalChat, useProvisionalChats } from './provisional-chats'
import { sessionOwnerKey, sessionRowKey, useAmbientOwnerConnectionId } from './simplified-session-identity'
import { ambiguousSessionIds, simplifiedPins } from './simplified-session-model'
import { useIaSearchMetrics } from './use-ia-search-metrics'
import { useSidebarTurnActivity } from './use-sidebar-turn-activity'
import { agentKey, type SimplifiedAgent, useSimplifiedAgents, useSimplifiedOwner } from './use-simplified-agents'
import { useSimplifiedPinWrites } from './use-simplified-pin-writes'
import { useSimplifiedSessionSearch } from './use-simplified-session-search'

import type { ChatSidebar } from './index'

// A loaded row owns the rich metadata, but must not make a session look older than its search hit.
function withReportedActivity(row: SessionInfo, reportedActivity: ReadonlyMap<string, number>): SessionInfo {
  const reported = reportedActivity.get(sessionRowKey(row))

  return reported !== undefined && reported > (row.last_active || row.started_at)
    ? { ...row, last_active: reported }
    : row
}

/** Session ownership and writes for the normal agent sidebar. */
const NO_DOT_STATES: Readonly<Record<string, SessionDotState>> = Object.freeze({})

export function useAgentSidebar(props: ComponentProps<typeof ChatSidebar>) {
  const { t } = useI18n()
  const owner = useSimplifiedOwner()
  // The twin guard and the merged search rows read the ambient owner at render; subscribing
  // here keys their memos on it, so a connection switch cannot leave them on the old machine.
  const ambientOwner = useAmbientOwnerConnectionId()
  const pinWrites = useSimplifiedPinWrites(owner, props.onRetrySessions)
  const sessions = useStore($sessions)
  const sessionsLimit = useStore($sessionsLimit)
  const sessionWindows = useStore($sessionWindows)
  const messaging = useStore($messagingSessions)
  const cron = useStore($cronSessions)
  const removed = useStore($removedSessionIds)
  const carried = useStore($portalCarriedSessions)
  const portalProjectSessions = useStore($portalProjectSessions)
  const portalNonExplicitShelf = useStore($portalNonExplicitShelfSessions)
  const portalNoProjectPreview = useStore($portalNoProjectPreviewSessions)
  const pinIds = useStore($pinnedSessionIds)
  const unconfirmed = useStore($unconfirmedPinWrites)
  const loading = useStore($sessionsLoading)
  const archivedLoading = useStore($archivedSessionsLoading)
  const error = useStore($sessionsLoadError)
  const truncated = useStore($sessionProfilesTruncated)
  const messagingTruncated = useStore($messagingTruncated)
  const messagingTotals = useStore($messagingPlatformTotals)
  const messagingProfile = sidebarProfileForScope(useStore($sessionListProfileScope))
  const ordering = useStore($sidebarOrdering)
  const statusFilter = useStore($sidebarStatusFilter)
  const showArchived = useStore($sidebarShowArchived)
  const messagingEligible = useStore($sidebarMessagingEligible)
  const hideMessaging = useStore($sidebarEffectiveHideMessaging)
  const archivedSessions = useStore($archivedSessions)
  // Each row paints its own dot. Up here live status is read by the status sort and a narrowing
  // status filter alone, so only they subscribe: otherwise every turn starting or ending anywhere
  // would re-render the whole sidebar.
  const readsStatus = ordering === 'status' || narrowingStatusFilter(statusFilter).length > 0
  const dotStates = useStoreSelector($sessionDotStateById, states => (readsStatus ? states : NO_DOT_STATES))
  const statusOrArchivedFiltering = hasPortalSessionFilter(statusFilter, showArchived)
  const filtering = hasPortalSessionFilter(statusFilter, showArchived, hideMessaging)
  // Unsent new chats are never in `$sessions`; they ride one provisional row each
  // until a send turns the same identity into a listed chat (HADESK-587).
  const provisionalChats = useProvisionalChats()

  useEffect(() => {
    if (showArchived) {
      void loadArchivedSessions()
    }
  }, [showArchived])
  const pageableMessaging = useMemo(
    () =>
      allMessagingSessionSourceIds().filter(platform => {
        const loaded = messaging.filter(
          row =>
            normalizeSessionSource(row.source) === platform &&
            (messagingProfile === 'all' || (row.profile || 'default') === messagingProfile)
        ).length

        const total = messagingTotals[messagingTotalsKey(messagingProfile, platform)]

        return loaded > 0 && (total === undefined ? messagingTruncated : loaded < total)
      }),
    [messaging, messagingProfile, messagingTotals, messagingTruncated]
  )

  const [query, setQuery] = useState('')
  const expanded = useStore($sidebarAgentExpanded)
  const hiddenAgents = useStore($hiddenSidebarAgents)
  const connectionsRegistry = useStore($connectionsRegistry)

  const setExpanded = (value: SetStateAction<Record<string, boolean>>) => {
    $sidebarAgentExpanded.set(typeof value === 'function' ? value($sidebarAgentExpanded.get()) : value)
  }

  const [loadingMore, setLoadingMore] = useState(false)

  const trimmedQuery = query.trim()
  const isSearching = Boolean(trimmedQuery)
  const liveActivity = useSidebarTurnActivity(owner)
  const turnActivity =
    effectivePortalOrdering(ordering) === 'updated' && !isSearching && !showArchived ? liveActivity : undefined

  const allCandidates = useMemo(() => {
    const keyFor = (row: SessionInfo) => sessionRowKey(row, sessionPinId(row))
    const carriedRows = sidebarPortalCarriedRows(carried, owner)
    const liveConnectionIds = connectionsRegistry
      ? new Set(connectionsRegistry.connections.map(connection => connection.id))
      : null
    const shelfRowAllowed = (row: SessionInfo) => {
      if (!liveConnectionIds) {
        return true
      }

      const cid = row.connection_id?.trim()

      return !cid || cid === 'local' || liveConnectionIds.has(cid)
    }
    const shelfRows: SessionInfo[] = []

    for (const entry of Object.values(portalProjectSessions)) {
      if (entry.shelfSessions?.length) {
        for (const row of entry.shelfSessions) {
          if (shelfRowAllowed(row)) {
            shelfRows.push(row)
          }
        }
      }
    }

    for (const rows of Object.values(portalNonExplicitShelf)) {
      if (rows.length) {
        for (const row of rows) {
          if (shelfRowAllowed(row)) {
            shelfRows.push(row)
          }
        }
      }
    }

    const noProjectPreviewRows = sidebarPortalNoProjectPreviewRows(portalNoProjectPreview, owner).filter(
      shelfRowAllowed
    )

    // Older chats this window moved or pinned/running/loose-preview rows come first, so a loaded row for the same chat replaces them.
    const pinned = withPortalCarriedMembership(pinWrites.rows, carriedRows, keyFor)

    return [
      ...new Map(
        [...noProjectPreviewRows, ...shelfRows, ...carriedRows, ...pinned, ...cron, ...messaging, ...sessions].map(
          row => [keyFor(row), row]
        )
      ).values()
    ]
      .filter(
        row => !row.hidden && !isDelegatedSubagent(row) && !removed.has(row.id) && !removed.has(sessionRowKey(row))
      )
      .sort(byChatActivity(turnActivity))
  }, [
    carried,
    connectionsRegistry,
    portalNoProjectPreview,
    portalNonExplicitShelf,
    portalProjectSessions,
    owner,
    sessions,
    messaging,
    cron,
    removed,
    turnActivity,
    pinWrites.rows
  ])

  const all = useMemo(() => allCandidates.filter(row => !row.archived), [allCandidates])

  const archivedCandidates = useMemo(
    () =>
      archivedSessions
        .filter(row => !row.hidden && row.archived && !removed.has(row.id) && !removed.has(sessionRowKey(row)))
        .sort((a, b) => (b.last_active ?? b.started_at) - (a.last_active ?? a.started_at)),
    [archivedSessions, removed]
  )

  const matches = useCallback(
    (row: SessionInfo) =>
      !trimmedQuery ||
      sessionMatchesSearch(row, trimmedQuery) ||
      (row.profile ?? 'default').toLowerCase().includes(trimmedQuery.toLowerCase()),
    [trimmedQuery]
  )

  const search = useSimplifiedSessionSearch(trimmedQuery)
  const restingPool = showArchived ? archivedCandidates : all
  const searchRows = useMemo(
    () =>
      isSearching
        ? [
            ...new Map(
              [
                ...search.rows,
                ...(showArchived ? archivedCandidates : allCandidates)
                  .filter(matches)
                  .map(row => withReportedActivity(row, search.reportedActivity))
              ].map(row => [sessionOwnerKey(row, row.id, ambientOwner), row])
            ).values()
          ]
        : restingPool,
    [
      allCandidates,
      ambientOwner,
      archivedCandidates,
      isSearching,
      matches,
      restingPool,
      search.reportedActivity,
      search.rows,
      showArchived
    ]
  )

  // Search keystrokes re-render this hook; the pin bucket, its key set and owner collisions only move
  // when the sessions, pins or filters they read from do.
  const pinnedBase = useMemo(
    () =>
      showArchived
        ? []
        : filterPortalSessions(
            simplifiedPins(all, pinIds, unconfirmed, pinWrites.value, ambientOwner),
            statusFilter,
            dotStates,
            hideMessaging
          ),
    [all, ambientOwner, dotStates, hideMessaging, pinIds, pinWrites.value, showArchived, statusFilter, unconfirmed]
  )
  const pinnedIds = useMemo(() => new Set(pinnedBase.map(row => sessionRowKey(row))), [pinnedBase])

  // Archived chats stay out of the resting list unless the Archived filter or search is active;
  // routine runs stay out of the per-agent chats unless search is active (Classic parity:
  // Routines owns run history). A pinned run stays under its agent, and search can still find one
  // to open.
  const rows = useMemo(() => {
    const visible = searchRows.filter(
      row =>
        !row.hidden &&
        !isDelegatedSubagent(row) &&
        (showArchived
          ? Boolean(row.archived)
          : isSearching ||
            (!row.archived && (normalizeSessionSource(row.source) !== 'cron' || pinnedIds.has(sessionRowKey(row))))) &&
        !removed.has(row.id) &&
        !removed.has(sessionRowKey(row))
    )

    const filtered = filterPortalSessions(visible, statusFilter, dotStates, hideMessaging)
    // Provisional rows belong to the resting, unfiltered list: a status filter
    // (running, unread, …) has nothing to say about a chat that has never run,
    // and the archived view is history the draft is not part of yet. Hiding
    // messaging chats still keeps local unsent drafts visible. In a search they
    // compete by their own title like any other row.
    const provisional =
      showArchived || statusOrArchivedFiltering
        ? []
        : isSearching
          ? provisionalChats.filter(row => matches(row))
          : provisionalChats

    return provisional.length ? [...provisional, ...filtered] : filtered
  }, [
    dotStates,
    hideMessaging,
    isSearching,
    matches,
    pinnedIds,
    provisionalChats,
    removed,
    searchRows,
    showArchived,
    statusFilter,
    statusOrArchivedFiltering
  ])
  useIaSearchMetrics(trimmedQuery, search.pending, search.failed, rows.length)
  const agents = useSimplifiedAgents(rows)
  // Workspace lookups use the unfiltered roster: searching or filtering chats must not shrink the
  // target set and make the shared Workspaces list refetch.
  const workspaceAgents = useSimplifiedAgents(all)
  const workspaceNameForRow = useChatWorkspaceNames(workspaceAgents.agents)
  const ambiguousIds = useMemo(() => ambiguousSessionIds([...all, ...rows], ambientOwner), [all, ambientOwner, rows])
  const shared = {
    contextSessions: all,
    searching: Boolean(query.trim()),
    markArchived: !showArchived,
    workspaceNameForRow,
    pinnedIds,
    pinPending: pinWrites.pending,
    onResumeSession: (id: string, row?: SessionInfo) => {
      // A provisional row has no stored conversation to resume: it fronts the
      // draft tab (or main workspace) that already owns the unsent prompt.
      if (row?.provisional) {
        openProvisionalChat(row.id)

        return
      }

      props.onResumeSession(id, row)
    },
    onDeleteSession: props.onDeleteSession,
    onArchiveSession: props.onArchiveSession,
    onBranchSession: props.onBranchSession,
    ambiguousIds,
    onUpdate: (row: SessionInfo, field: 'pinned' | 'unread', value: boolean) => {
      void updateRow(row, field, value)
    }
  }

  async function updateRow(row: SessionInfo, field: 'pinned' | 'unread', value: boolean) {
    try {
      if (field === 'pinned') {
        await pinWrites.setPinned(row, value)

        return
      }

      await markSessionUnread(row, value)
      search.saveUnread(row, value)
      await props.onRetrySessions()
    } catch (error) {
      notifyError(error, t.errors.genericFailure)
    }
  }

  async function loadMore() {
    setLoadingMore(true)

    try {
      await Promise.all([
        props.onLoadMoreSessions(),
        ...(props.onLoadMoreMessaging ? pageableMessaging.map(platform => props.onLoadMoreMessaging!(platform)) : [])
      ])
    } catch (error) {
      notifyError(error, t.errors.genericFailure)
    } finally {
      setLoadingMore(false)
    }
  }

  // Older chats are paged in from inside the agent that owns them (HADESK-268), so each agent answers
  // for its own profile's page flag. The flags are keyed by profile alone and come from the machine
  // the list was read from (portal-agent-groups' chat counts read them the same way).
  const messagingPages = useMemo(
    () =>
      messagingPageOwners({
        messaging,
        platforms: props.onLoadMoreMessaging ? pageableMessaging : [],
        scope: messagingProfile,
        totals: messagingTotals
      }),
    [messaging, messagingProfile, messagingTotals, pageableMessaging, props.onLoadMoreMessaging]
  )

  const fullConnections = useMemo(
    () => fullWindowConnections(sessions, sessionWindows, sessionsLimit, agents.owner),
    [agents.owner, sessionWindows, sessions, sessionsLimit]
  )

  const agentHasMore = useCallback(
    (agent: SimplifiedAgent) => {
      const profile = agent.targetProfile || agent.profile
      const open = (other: SimplifiedAgent) =>
        !hiddenAgents.includes(agentKey(other)) && (expanded[agentKey(other)] ?? true)

      // Until a page says whose they are, unloaded messaging chats stay reachable: from the agents
      // they were loaded from, or from every open agent once all of those are folded.
      const unowned =
        messagingPages.maybe.has(profile) ||
        (messagingPages.unknown &&
          !agents.agents.some(
            other =>
              other.connectionId === agents.owner &&
              messagingPages.maybe.has(other.targetProfile || other.profile) &&
              open(other)
          ))

      if (showArchived) {
        return false
      }

      // Another machine's agent pages by its connection's window: the per-profile flags and messaging
      // totals describe only the window's own connection.
      if (agent.connectionId !== agents.owner) {
        return fullConnections.has(agent.connectionId ?? '')
      }

      return Boolean(truncated[profile]) || (!hideMessaging && (messagingPages.owners.has(profile) || unowned))
    },
    [agents, expanded, fullConnections, hiddenAgents, hideMessaging, messagingPages, showArchived, truncated]
  )

  return {
    t,
    all,
    query,
    setQuery,
    search,
    rows,
    shared,
    agents,
    expanded,
    setExpanded,
    loading: loading || (showArchived && archivedLoading),
    error,
    loadingMore,
    loadMore,
    ordering,
    turnActivity,
    statusFilter,
    showArchived,
    hideMessaging,
    messagingEligible,
    dotStates,
    filtering,
    statusOrArchivedFiltering,
    agentHasMore
  }
}
