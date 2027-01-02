import './workspaces.css'

import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { sessionRowKey } from '@/app/chat/sidebar/simplified-session-identity'
import { agentOwner, type SimplifiedAgent, useSimplifiedAgents } from '@/app/chat/sidebar/use-simplified-agents'
import {
  $workspaceChatTiles,
  closeWorkspaceChatTile,
  openWorkspaceChatTile,
  WORKSPACE_ANCHOR_PANE,
  WorkspacePrimaryChatPane
} from '@/app/chat/workspace-chat-tile'
import {
  $workspaceRoomTiles,
  clearWorkspaceRoomTiles,
  closeWorkspaceRoomTile,
  openWorkspaceRoomTile,
  workspaceRoomPaneId
} from '@/app/chat/workspace-room-tile'
import type { WiringActions } from '@/app/contrib/types'
import { $widthClass } from '@/app/redesign/breakpoints'
import { CompactNavButton } from '@/app/shell/compact-nav'
import { $shellSheet } from '@/app/shell/shell-sheet'
import { TitlebarIcon } from '@/app/shell/titlebar-icon'
import { togglePaneReveal } from '@/components/pane-shell'
import { $narrowOverlayPaneIds } from '@/components/pane-shell/narrow-overlay-state'
import { setForegroundPaneTree } from '@/components/pane-shell/tree/foreground'
import { findGroup, findGroupOfPane } from '@/components/pane-shell/tree/model'
import { LayoutTreeRoot } from '@/components/pane-shell/tree/renderer'
import { defaultTreeStore } from '@/components/pane-shell/tree/store'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { EmptyState } from '@/components/ui/empty-state'
import { Tip } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { qualifiedAgentLabel } from '@/lib/machine-label'
import { cn } from '@/lib/utils'
import {
  bindGatewayGroupRoom,
  type GatewayGroupRoom,
  useGatewayGroupRooms
} from '@/plugins/hermes-bots/canonical-group-registry'
import { canonicalGroupRequest } from '@/plugins/hermes-bots/canonical-groups'
import { CreateGroupChatDialog } from '@/plugins/hermes-bots/create-dialog'
import { $lastRoster } from '@/plugins/hermes-bots/data'
import { GroupChatWorkspace } from '@/plugins/hermes-bots/group-chat-view'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $activeConnectionId } from '@/store/connections'
import { requestGatewayForAgent } from '@/store/gateway'
import { $sidebarOpen } from '@/store/layout'
import { $portalWorkspaceLastMember, $portalWorkspaceSelected } from '@/store/portal-workspaces'
import { $activeGatewayProfile } from '@/store/profile'
import {
  $selectedStoredSessionId,
  $sessions,
  sessionMatchesStoredId,
  sessionOwnerRouteFromRow,
  sessionPinId
} from '@/store/session'
import { isWorkspaceDraftId } from '@/store/session-tile-identity'
import { usePortalShell } from '@/store/shell-variant'

import type { WorkspacePickerAgent } from './add-member-dialog'
import { WorkspacesTreeChromeContext } from './chrome'
import { CreateWorkspaceForm } from './create-form'
import {
  $workspaceDrafts,
  createWorkspaceDraft,
  discardWorkspaceDraft,
  findReusableWorkspaceDraft,
  syncWorkspaceDraftWorkspace,
  workspaceDraftById,
  workspaceDraftMember,
  workspaceDraftOwnerRoute,
  workspaceDraftSessionRow
} from './draft-chat'
import { WorkspaceInspector } from './inspector'
import {
  buildWorkspaceListTargets,
  resolveSelectedWorkspace,
  type WorkspaceAppearancePatch,
  workspaceConnectionKey,
  type WorkspaceEntry,
  workspaceEntryKey,
  type WorkspaceListTarget,
  workspaceMemberKey,
  type WorkspaceWire,
  type WorkspaceWireMember
} from './model'
import { initWorkspacesPaneTree } from './pane-tree'
import { WORKSPACES_INSPECTOR_PANE, WORKSPACES_MAIN_PANE, WorkspacesPaneContentProvider } from './panes'
import { connectionForInstallId, installIdForConnection } from './resolve'
import { WorkspacesSidebar } from './sidebar'
import {
  $workspaceEntries,
  $workspaceErrors,
  $workspaceFetchedSessions,
  $workspaceKnownSessions,
  $workspaceListLoaded,
  $workspaceListLoading,
  ensureWorkspaceList,
  ensureWorkspaceSessions,
  loadWorkspaceList,
  refreshWorkspaceSessions,
  rememberWorkspaceSessionRow,
  setWorkspaceErrors
} from './store'
import { useWorkspacesCopy } from './workspaces-copy'

// The Workspaces pane-tree instance is independent from Chats' default tree; initialise its root
// zone + pane mirrors before this page mounts.
initWorkspacesPaneTree()

interface WorkspacesViewProps {
  actions: WiringActions
}

function WorkspacesInspectorToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <Tip label={label} placement="toolbar">
      <Button
        aria-expanded={open}
        aria-label={label}
        className="portal-chrome-button"
        data-slot="workspaces-inspector-toggle"
        onClick={onToggle}
        onPointerDown={event => event.stopPropagation()}
        size="icon-titlebar"
        type="button"
        variant="ghost"
      >
        <TitlebarIcon name={open ? 'layout-sidebar-right' : 'layout-sidebar-right-off'} />
      </Button>
    </Tip>
  )
}

export function WorkspacesView({ actions }: WorkspacesViewProps) {
  const copy = useWorkspacesCopy()
  const { t } = useI18n()
  const portal = usePortalShell()
  const liveSessions = useStore($sessions)
  const drafts = useStore($workspaceDrafts)
  const fetchedSessions = useStore($workspaceFetchedSessions)
  // Rows this page itself created or filed. An unsent chat is absent from the
  // sidebar's recents page (min_messages=1), so a sidebar refresh drops its
  // optimistic row from `$sessions`; keep the Workspaces copy until the
  // dedicated list (or a later live refresh) knows it.
  const knownSessions = useStore($workspaceKnownSessions)
  const sessions = useMemo(() => {
    const merged = new Map<string, SessionInfo>()

    // Authoritative pages and live rows come first and win the same identity;
    // a locally known fallback only fills identities they omit, so member
    // lookups prefer fresher titles/activity whenever the row is listed.
    for (const row of [...fetchedSessions, ...liveSessions]) {
      merged.set(sessionRowKey(row), row)
    }

    for (const row of knownSessions) {
      const key = sessionRowKey(row)
      if (!merged.has(key)) {
        merged.set(key, row)
      }
    }

    for (const draft of drafts) {
      if (draft.status !== 'draft') {
        continue
      }

      const row = workspaceDraftSessionRow(draft)
      const key = sessionRowKey(row)
      if (!merged.has(key)) {
        merged.set(key, row)
      }
    }

    return [...merged.values()]
  }, [drafts, fetchedSessions, knownSessions, liveSessions])
  const registry = useStore($connectionsRegistry)
  const { agents } = useSimplifiedAgents(sessions)
  const rooms = useGatewayGroupRooms()
  const roster = useStore($lastRoster)
  const activeConnectionId = useStore($activeConnectionId)
  const activeGatewayProfile = useStore($activeGatewayProfile)
  const currentSessionId = useStore($selectedStoredSessionId)
  const persistedWorkspace = useStore($portalWorkspaceSelected)
  const lastMembers = useStore($portalWorkspaceLastMember)
  const workspaceTree = useStore(workspacesTreeStore.$layoutTree)
  const activeWorkspaceGroupId = useStore(workspacesTreeStore.$activeTreeGroup)
  const workspaceChatTiles = useStore($workspaceChatTiles)
  const workspaceRoomTiles = useStore($workspaceRoomTiles)
  const widthClass = useStore($widthClass)
  const narrowViewport = useStore(workspacesTreeStore.$narrowViewport)
  const overlayPaneIds = useStore($narrowOverlayPaneIds)
  const inspectorOverlayOpen = overlayPaneIds.has(WORKSPACES_INSPECTOR_PANE)
  const sidebarDocked = useStore($sidebarOpen)
  const openSheet = useStore($shellSheet)
  const localLabel = t.settings.gateway.webappHostTitle

  // The sidebar's `$sessions` page is only the most recent window (50 rows merged across
  // profiles and devices), so a busy agent can crowd every other agent out of "Add a chat".
  // The global Workspaces store keeps a dedicated page for pickers/member resolution and
  // refreshes it on sessions.changed; the cache survives route remounts.
  const refreshSessions = useCallback(() => refreshWorkspaceSessions(), [])
  const rememberSessionRow = useCallback((row: SessionInfo) => rememberWorkspaceSessionRow(row), [])

  useEffect(() => {
    void ensureWorkspaceSessions()
  }, [])

  // Mirrors usePageSidebarOpen(): docked on wide, the page sheet on tablet, and beside the compact
  // rail sheet whenever the rail is showing.
  const panelOpen =
    widthClass === 'wide' ? sidebarDocked : openSheet === 'page' || (widthClass === 'compact' && openSheet === 'nav')

  const targets = useMemo(
    () =>
      buildWorkspaceListTargets({
        activeConnectionId,
        activeProfile: activeGatewayProfile,
        agents,
        fallbackLocalLabel: localLabel,
        registry
      }),
    [activeConnectionId, activeGatewayProfile, agents, localLabel, registry]
  )

  const entries = useStore($workspaceEntries)
  const errors = useStore($workspaceErrors)
  const loading = useStore($workspaceListLoading)
  const loaded = useStore($workspaceListLoaded)
  const [creating, setCreating] = useState(false)
  const [newRoomEntryKey, setNewRoomEntryKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(widthClass === 'wide')
  const [reconciledWorkspace, setReconciledWorkspace] = useState<string | null>(null)

  const installIdFor = useCallback(
    (connectionId: string | null | undefined): string => installIdForConnection(registry?.connections, connectionId),
    [registry]
  )
  const connectionForInstall = useCallback(
    (installId: string): string | null => connectionForInstallId(registry?.connections, installId),
    [registry]
  )

  const load = useCallback(() => loadWorkspaceList(targets, { force: true }), [targets])

  useEffect(() => {
    void ensureWorkspaceList(targets)
  }, [targets])

  const selectedEntry = resolveSelectedWorkspace(entries, persistedWorkspace)
  const selectedEntryKey = selectedEntry?.key ?? null
  const selectedEntryView = useMemo(() => {
    if (!selectedEntry) {
      return null
    }

    const serverMembers = selectedEntry.workspace.members
    const serverMemberKeys = new Set(serverMembers.map(workspaceMemberKey))
    const draftMembers = drafts
      .filter(draft => draft.workspaceKey === selectedEntry.key)
      .flatMap(draft =>
        draft.status === 'draft' ? [workspaceDraftMember(draft)] : draft.filed ? [draft.filed.member] : []
      )
      .filter(member => !serverMemberKeys.has(workspaceMemberKey(member)))

    return draftMembers.length
      ? {
          ...selectedEntry,
          workspace: { ...selectedEntry.workspace, members: [...serverMembers, ...draftMembers] }
        }
      : selectedEntry
  }, [drafts, selectedEntry])

  useEffect(() => {
    if (!selectedEntryKey) {
      return
    }

    for (const draft of drafts) {
      if (draft.status !== 'draft' || draft.workspaceKey !== selectedEntryKey) {
        continue
      }

      const entry = entries.find(candidate => candidate.key === selectedEntryKey)
      if (entry && (entry.workspace.name !== draft.workspaceName || entry.workspace.goal !== draft.workspaceGoal)) {
        syncWorkspaceDraftWorkspace(draft.id, {
          workspaceName: entry.workspace.name,
          workspaceGoal: entry.workspace.goal
        })
      }
    }
  }, [drafts, entries, selectedEntryKey])

  const createTarget = useMemo(() => {
    const activeKey = workspaceConnectionKey(activeConnectionId)
    return (
      targets.find(target => target.connectionKey === activeKey && target.profile === activeGatewayProfile) ??
      targets.find(target => target.connectionKey === activeKey) ??
      targets.find(target => target.connectionKey === 'local') ??
      targets[0] ??
      null
    )
  }, [activeConnectionId, activeGatewayProfile, targets])

  const rpcFor = useCallback(
    async (authority: WorkspaceListTarget, method: string, params: Record<string, unknown>) =>
      requestGatewayForAgent(
        authority.connectionId,
        authority.profile,
        method,
        { ...params, profile: authority.profile },
        15_000
      ),
    []
  )

  const agentForMember = useCallback(
    (member: WorkspaceWireMember) =>
      agents.find(candidate => {
        const owner = agentOwner(candidate)
        return owner.profile === member.profile && installIdFor(owner.connectionId) === member.connection_id
      }),
    [agents, installIdFor]
  )

  const agentLabel = useCallback(
    (member: WorkspaceWireMember): string => agentForMember(member)?.label ?? member.profile,
    [agentForMember]
  )

  const chatAgentForSession = useCallback(
    (row: SessionInfo): WorkspacePickerAgent => {
      const agent = agents.find(
        candidate =>
          candidate.profile === (row.profile || 'default') &&
          installIdFor(candidate.connectionId) === installIdFor(row.connection_id)
      )

      return agent
        ? { id: agent.id, label: qualifiedAgentLabel(agent.label, agent.gateway) }
        : {
            id: `session:${installIdFor(row.connection_id)}:${row.profile || 'default'}`,
            label: row.profile || 'default'
          }
    },
    [agents, installIdFor]
  )

  const roomAgentChoices = useCallback(
    (room: GatewayGroupRoom): WorkspacePickerAgent[] => {
      const choices = new Map<string, WorkspacePickerAgent>()
      const remember = (agent: (typeof agents)[number]) => {
        if (!choices.has(agent.id)) {
          choices.set(agent.id, { id: agent.id, label: qualifiedAgentLabel(agent.label, agent.gateway) })
        }
      }
      const bindingInstallId = installIdFor(room.binding.connectionId)

      for (const member of room.members) {
        const target = member.target as
          | { installation_id?: string; kind?: string; peer_id?: string; profile?: string }
          | undefined
        const peerInstallId =
          target?.kind === 'peer' ? String(target.installation_id || target.peer_id || '').replace(/^install:/, '') : ''
        const installId = peerInstallId || bindingInstallId
        const profile =
          (typeof target?.profile === 'string' && target.profile.trim()) ||
          member.profile ||
          member.handle ||
          member.member_id
        const agent = agents.find(
          candidate => candidate.profile === profile && installIdFor(candidate.connectionId) === installId
        )
        if (agent) {
          remember(agent)
        }
      }

      if (choices.size === 0) {
        const profile = room.binding.profile || 'default'
        const agent = agents.find(
          candidate => candidate.profile === profile && installIdFor(candidate.connectionId) === bindingInstallId
        )
        if (agent) {
          remember(agent)
        } else {
          const id = `room:${bindingInstallId}:${profile}`
          choices.set(id, { id, label: profile })
        }
      }

      return [...choices.values()]
    },
    [agents, installIdFor]
  )

  const rowForChatMember = useCallback(
    (member: WorkspaceWireMember): SessionInfo | undefined =>
      sessions.find(
        row =>
          sessionMatchesStoredId(row, member.resource_id) &&
          (row.profile || 'default') === member.profile &&
          installIdFor(row.connection_id) === member.connection_id
      ),
    [installIdFor, sessions]
  )

  const roomForMember = useCallback(
    (member: WorkspaceWireMember): GatewayGroupRoom | undefined =>
      rooms.find(
        room =>
          room.room.room_id === member.resource_id && installIdFor(room.binding.connectionId) === member.connection_id
      ),
    [installIdFor, rooms]
  )

  const focusWorkspacePane = useCallback((paneId: string) => {
    const tree = workspacesTreeStore.$layoutTree.get()
    const group = tree ? findGroupOfPane(tree, paneId) : null

    // revealTreePane is the idempotent "show + front" primitive and commits
    // only when the pane actually needs activating/restoring.
    if (!group || group.minimized || group.active !== paneId) {
      workspacesTreeStore.revealTreePane(paneId)
    }

    const nextTree = workspacesTreeStore.$layoutTree.get()
    const nextGroup = nextTree ? findGroupOfPane(nextTree, paneId) : null

    if (nextGroup) {
      workspacesTreeStore.noteActiveTreeGroup(nextGroup.id)
    }
  }, [])

  const openChatMember = useCallback(
    (row: SessionInfo) => {
      const draft = isWorkspaceDraftId(row.id) ? workspaceDraftById(row.id) : undefined
      const ownerRoute = draft ? (workspaceDraftOwnerRoute(draft) ?? undefined) : sessionOwnerRouteFromRow(row)
      openWorkspaceChatTile(row.id, 'center', WORKSPACE_ANCHOR_PANE, {
        ownerRoute,
        workspaceMode: 'sessions'
      })
      focusWorkspacePane(`workspace-chat:${row.id}`)
    },
    [focusWorkspacePane]
  )

  const openRoomMember = useCallback(
    (member: WorkspaceWireMember, room: GatewayGroupRoom | undefined, roomKey: string | undefined, title?: string) => {
      const memberKey = workspaceMemberKey(member)
      const resolvedKey = roomKey ?? (room ? bindGatewayGroupRoom(room) : undefined)

      if (!resolvedKey) {
        return
      }

      openWorkspaceRoomTile(memberKey, resolvedKey, title || room?.name || member.resource_id)
      focusWorkspacePane(workspaceRoomPaneId(memberKey))
    },
    [focusWorkspacePane]
  )

  const setGoalForChat = useCallback(
    async (authority: WorkspaceListTarget, workspace: WorkspaceWire, row: SessionInfo) => {
      const agent = agents.find(candidate => {
        const owner = agentOwner(candidate)

        return (
          (candidate.profile === row.profile || owner.profile === row.profile) &&
          installIdFor(owner.connectionId ?? candidate.connectionId) === installIdFor(row.connection_id)
        )
      })
      const target = agent ? agentOwner(agent) : { connectionId: authority.connectionId, profile: authority.profile }
      try {
        await requestGatewayForAgent(
          target.connectionId,
          target.profile,
          'workspaces.set_member_goal',
          {
            profile: target.profile,
            session_id: row.id,
            workspace_id: workspace.id,
            name: workspace.name,
            goal: workspace.goal
          },
          15_000
        )
      } catch {
        // Best-effort: the reconciliation sweep on next load re-writes rows whose owner missed theirs.
      }
    },
    [agents, installIdFor]
  )

  const addChat = async (entry: WorkspaceEntry, row: SessionInfo) => {
    if (isWorkspaceDraftId(row.id)) {
      return
    }

    rememberSessionRow(row)
    await setGoalForChat(entry.authority, entry.workspace, row)
    await rpcFor(entry.authority, 'workspaces.add_member', {
      id: entry.workspace.id,
      kind: 'chat',
      connection_id: installIdFor(row.connection_id),
      member_profile: row.profile || 'default',
      resource_id: sessionPinId(row)
    })
    await load()
    void refreshSessions()
  }

  // Reconciliation sweep (design H1/H9): re-write each chat member's goal snapshot on
  // its owner gateway — idempotent overwrite; covers a crash between the owner-first
  // state write and the membership write at filing time.
  const reconcileWorkspace = useCallback(
    async (entry: WorkspaceEntry) => {
      await Promise.allSettled(
        entry.workspace.members
          .filter(member => member.kind === 'chat' && !isWorkspaceDraftId(member.resource_id))
          .map(member => {
            const row = rowForChatMember(member)
            return row ? setGoalForChat(entry.authority, entry.workspace, row) : Promise.resolve()
          })
      )
    },
    [rowForChatMember, setGoalForChat]
  )

  useEffect(() => {
    if (creating || !selectedEntry || reconciledWorkspace === selectedEntry.key) {
      return
    }
    setReconciledWorkspace(selectedEntry.key)
    void reconcileWorkspace(selectedEntry)
  }, [creating, reconcileWorkspace, reconciledWorkspace, selectedEntry])

  // The create form lives in the primary `workspace` pane. A member chat/room tab may be the active
  // tab (restored on entry or opened by the user), so bring the primary pane forward or the form
  // stays unmounted behind an open chat.
  useEffect(() => {
    if (creating) {
      focusWorkspacePane(WORKSPACES_MAIN_PANE)
    }
  }, [creating, focusWorkspacePane])

  const clearSelectionIfMember = (entry: WorkspaceEntry, member: WorkspaceWireMember) => {
    const memberKey = workspaceMemberKey(member)
    const current = $portalWorkspaceLastMember.get()

    if (current[entry.key]?.memberKey !== memberKey) {
      return
    }

    const next = { ...current }
    delete next[entry.key]
    $portalWorkspaceLastMember.set(next)
  }

  const removeChat = async (entry: WorkspaceEntry, member: WorkspaceWireMember) => {
    if (isWorkspaceDraftId(member.resource_id)) {
      discardWorkspaceDraft(member.resource_id)
      closeWorkspaceChatTile(member.resource_id)
      clearSelectionIfMember(entry, member)

      return
    }

    const row = rowForChatMember(member)
    const agent = agentForMember(member)
    if (row && agent) {
      const owner = agentOwner(agent)
      try {
        await requestGatewayForAgent(
          owner.connectionId,
          owner.profile,
          'workspaces.clear_member_goal',
          { profile: owner.profile, session_id: row.id },
          15_000
        )
      } catch {
        // owner unreachable: membership removal still proceeds
      }
    }
    await rpcFor(entry.authority, 'workspaces.remove_member', {
      id: entry.workspace.id,
      kind: member.kind,
      connection_id: member.connection_id,
      member_profile: member.profile,
      resource_id: member.resource_id
    })
    clearSelectionIfMember(entry, member)
    if (row) {
      closeWorkspaceChatTile(row.id)
    }
    await load()
  }

  // Room takeover (design/20261226-workspaces.md M3): joining a Workspace moves the
  // room's authority to the Workspace owner — replicate the log, promote at epoch+1,
  // demote the old authority, then re-issue peer grants for cross-gateway members.
  const takeoverRoom = async (
    authority: WorkspaceListTarget,
    room: GatewayGroupRoom
  ): Promise<'took' | 'same' | 'failed'> => {
    const oldRoute = { connectionId: room.binding.connectionId, profile: room.binding.profile }
    if (installIdFor(oldRoute.connectionId) === installIdFor(authority.connectionId)) {
      return 'same'
    }
    const newRoute = { connectionId: authority.connectionId || 'local', profile: authority.profile }
    const state = await canonicalGroupRequest<{ driver_status?: { working?: boolean } }>(oldRoute, 'groups.state', {
      room_id: room.room.room_id
    })
    if (state?.driver_status?.working) {
      throw new Error('room is working')
    }
    await canonicalGroupRequest(oldRoute, 'groups.stop', {
      room_id: room.room.room_id,
      cancel_id: `workspace-join:${room.room.room_id}`
    })
    let cursor = 0
    for (let page = 0; page < 1000; page++) {
      const logPage = await canonicalGroupRequest<{ cursor?: number; has_more?: boolean }>(oldRoute, 'groups.log', {
        room_id: room.room.room_id,
        since_seq: cursor,
        limit: 500
      })
      const replicated = await canonicalGroupRequest<{ stored_seq?: number; caught_up?: boolean }>(
        newRoute,
        'groups.replicate',
        { room_id: room.room.room_id, room_name: room.name, members: room.room.members, page: logPage }
      )
      cursor = replicated.stored_seq ?? logPage.cursor ?? cursor
      if (replicated.caught_up || !logPage.has_more) {
        break
      }
    }
    const promoted = await canonicalGroupRequest<{ authority_gateway_id?: string; authority_epoch?: number }>(
      newRoute,
      'groups.promote',
      { room_id: room.room.room_id, confirm: true, reason: 'workspace-join' }
    )
    try {
      await canonicalGroupRequest(oldRoute, 'groups.demote', {
        room_id: room.room.room_id,
        observed_gateway_id: promoted.authority_gateway_id ?? '',
        observed_epoch: promoted.authority_epoch ?? 0
      })
    } catch {
      // old authority unreachable: its epoch is fenced anyway once it observes the claim
    }
    let peersOk = true
    for (const member of room.room.members ?? []) {
      const target = member.target as { kind?: string; installation_id?: string; profile?: string } | undefined
      if (target?.kind !== 'peer' || !target.installation_id || !target.profile) {
        continue
      }
      const targetConnection = connectionForInstall(target.installation_id)
      if (!targetConnection) {
        peersOk = false
        continue
      }
      try {
        const invite = await canonicalGroupRequest<{
          grant: string
          target_profile: string
          catalog: Record<string, unknown>
          endpoint: { url: string }
        }>({ connectionId: targetConnection, profile: target.profile }, 'groups.peer.invite', {
          room_id: room.room.room_id,
          home_install_id: promoted.authority_gateway_id ?? '',
          authority_gateway_id: promoted.authority_gateway_id ?? '',
          authority_epoch: promoted.authority_epoch ?? 0,
          member_id: member.member_id,
          ttl_seconds: 3600
        })
        await canonicalGroupRequest(newRoute, 'groups.peer.register', {
          room_id: room.room.room_id,
          member_id: member.member_id,
          target_url: invite.endpoint.url,
          target_profile: invite.target_profile,
          grant: invite.grant,
          catalog: invite.catalog
        })
      } catch {
        peersOk = false
      }
    }
    if (!peersOk) {
      setNotice(room.name)
    }
    return 'took'
  }

  const addRoom = async (entry: WorkspaceEntry, room: GatewayGroupRoom): Promise<WorkspaceWireMember> => {
    setNotice(null)
    let outcome: 'took' | 'same' | 'failed' = 'failed'
    try {
      outcome = await takeoverRoom(entry.authority, room)
    } catch {
      outcome = 'failed'
    }
    const takenOver = outcome !== 'failed'
    const member: WorkspaceWireMember = {
      kind: 'room',
      connection_id: takenOver ? installIdFor(entry.authority.connectionId) : installIdFor(room.binding.connectionId),
      profile: takenOver ? entry.authority.profile : room.binding.profile,
      resource_id: room.room.room_id
    }
    if (!takenOver) {
      setNotice(room.name)
    }
    await rpcFor(entry.authority, 'workspaces.add_member', {
      id: entry.workspace.id,
      kind: member.kind,
      connection_id: member.connection_id,
      member_profile: member.profile,
      resource_id: member.resource_id
    })
    await load()

    return member
  }

  const removeRoom = async (entry: WorkspaceEntry, member: WorkspaceWireMember) => {
    await rpcFor(entry.authority, 'workspaces.remove_member', {
      id: entry.workspace.id,
      kind: member.kind,
      connection_id: member.connection_id,
      member_profile: member.profile,
      resource_id: member.resource_id
    })
    clearSelectionIfMember(entry, member)
    closeWorkspaceRoomTile(workspaceMemberKey(member))
    await load()
  }

  // Auto-select the creation prompt on a truly empty install; a failed list read
  // keeps the error visible instead of pretending there are no workspaces.
  useEffect(() => {
    if (loaded && !loading && entries.length === 0 && errors.length === 0) {
      setCreating(true)
    }
  }, [entries.length, errors.length, loaded, loading])

  const dismissPanelSheet = () => {
    const sheet = $shellSheet.get()

    if (sheet === 'page' || (sheet === 'nav' && $widthClass.get() === 'compact')) {
      $shellSheet.set(null)
    }
  }

  const openCreate = () => {
    setCreating(true)
    dismissPanelSheet()
  }

  const selectWorkspace = (entry: WorkspaceEntry) => {
    setCreating(false)
    $portalWorkspaceSelected.set(entry.key)
    dismissPanelSheet()
  }

  const rememberMember = useCallback(
    (entry: Pick<WorkspaceEntry, 'key'>, member: WorkspaceWireMember, roomKey?: string) => {
      $portalWorkspaceLastMember.set({
        ...$portalWorkspaceLastMember.get(),
        [entry.key]: { memberKey: workspaceMemberKey(member), ...(roomKey ? { roomKey } : {}) }
      })
    },
    []
  )

  const selectChat = (entry: WorkspaceEntry, member: WorkspaceWireMember) => {
    setCreating(false)
    rememberMember(entry, member)
    const row = rowForChatMember(member)

    if (row) {
      openChatMember(row)
    }

    dismissPanelSheet()
  }

  const selectRoom = (entry: WorkspaceEntry, member: WorkspaceWireMember, room: GatewayGroupRoom) => {
    setCreating(false)
    const roomKey = bindGatewayGroupRoom(room)
    rememberMember(entry, member, roomKey)
    openRoomMember(member, room, roomKey, room.name)
    dismissPanelSheet()
  }

  /** Open an unsent draft chat for the chosen agent. No backend session exists until its first
   *  submit; that submit creates the real session and files it into this Workspace with its goal. */
  const newChat = (entry: WorkspaceEntry, agent: SimplifiedAgent) => {
    try {
      const draft =
        findReusableWorkspaceDraft(entry.key, {
          connectionId: agent.connectionId,
          profile: agent.profile,
          targetProfile: agent.targetProfile
        }) ??
        createWorkspaceDraft({
          workspaceKey: entry.key,
          workspaceId: entry.workspace.id,
          workspaceName: entry.workspace.name,
          workspaceGoal: entry.workspace.goal,
          authorityConnectionId: entry.authority.connectionId,
          authorityProfile: entry.authority.profile,
          owner: {
            connectionId: agent.connectionId,
            profile: agent.profile,
            targetProfile: agent.targetProfile
          },
          memberConnectionId: installIdFor(agent.connectionId)
        })

      const member = workspaceDraftMember(draft)
      rememberMember(entry, member)
      openChatMember(workspaceDraftSessionRow(draft))
      dismissPanelSheet()
    } catch (error) {
      setWorkspaceErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  // A draft's first submit creates its real session, files the Workspace membership on the
  // backend, then hands back the row. Keep the filed draft as the synthetic member until the
  // refreshed workspace list contains the real member, then retire it.
  const handledFiledDraftsRef = useRef<ReadonlySet<string>>(new Set())
  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- one-shot handler ledger, not an atom mirror
  useEffect(() => {
    const filed = drafts.filter(draft => draft.status === 'filed' && draft.filed)

    if (filed.length === 0) {
      return
    }

    const fresh = filed.filter(draft => !handledFiledDraftsRef.current.has(draft.id))
    if (fresh.length > 0) {
      handledFiledDraftsRef.current = new Set([...handledFiledDraftsRef.current, ...fresh.map(draft => draft.id)])

      for (const draft of fresh) {
        const record = draft.filed!

        rememberSessionRow(record.row)
        rememberMember({ key: draft.workspaceKey }, record.member)
        openChatMember(record.row)
      }

      void load()
      void refreshSessions()
    }
  }, [drafts, load, openChatMember, refreshSessions, rememberMember, rememberSessionRow])

  useEffect(() => {
    for (const draft of drafts) {
      if (draft.status !== 'filed' || !draft.filed) {
        continue
      }

      const entry = entries.find(candidate => candidate.key === draft.workspaceKey)
      const present = entry?.workspace.members.some(
        member =>
          member.kind === 'chat' &&
          member.resource_id === draft.filed!.storedSessionId &&
          member.profile === draft.filed!.member.profile &&
          member.connection_id === draft.filed!.member.connection_id
      )

      if (present) {
        discardWorkspaceDraft(draft.id)
      }
    }
  }, [drafts, entries])

  const newGroupChat = async (
    entry: WorkspaceEntry,
    group: string,
    _origin: 'key' | 'name',
    created: { binding: GatewayGroupRoom['binding']; room: GatewayGroupRoom['room'] } | undefined
  ) => {
    try {
      const room: GatewayGroupRoom | undefined = created
        ? {
            binding: created.binding,
            key: group,
            members: created.room.members ?? [],
            name: created.room.name,
            room: created.room,
            updatedAt: (created.room.updated_at ?? Math.floor(Date.now() / 1000)) * 1000
          }
        : rooms.find(candidate => candidate.key === group)

      if (!room) {
        setWorkspaceErrors([copy.unavailableItem])

        return
      }

      const member = await addRoom(entry, room)
      const roomKey = bindGatewayGroupRoom(room)
      rememberMember(entry, member, roomKey)
      openRoomMember(member, room, roomKey, room.name)
      dismissPanelSheet()
    } catch (error) {
      setWorkspaceErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  const clearSelectedMember = useCallback((workspaceKey: string) => {
    const current = $portalWorkspaceLastMember.get()

    if (!current[workspaceKey]) {
      return
    }

    const next = { ...current }
    delete next[workspaceKey]
    $portalWorkspaceLastMember.set(next)
  }, [])

  const selectedTarget = selectedEntryView ? lastMembers[selectedEntryView.key] : undefined
  const activeWorkspacePaneId = useMemo(() => {
    if (!workspaceTree) {
      return null
    }

    const group =
      (activeWorkspaceGroupId && findGroup(workspaceTree, activeWorkspaceGroupId)) ||
      findGroupOfPane(workspaceTree, WORKSPACE_ANCHOR_PANE) ||
      (workspaceTree.type === 'group' ? workspaceTree : null)

    return group?.active ?? null
  }, [activeWorkspaceGroupId, workspaceTree])

  const memberByPane = useMemo(() => {
    const map = new Map<string, WorkspaceWireMember>()

    if (!selectedEntryView) {
      return map
    }

    for (const member of selectedEntryView.workspace.members) {
      if (member.kind === 'chat') {
        const row = rowForChatMember(member)

        if (row) {
          map.set(`workspace-chat:${row.id}`, member)
        }
      } else {
        map.set(workspaceRoomPaneId(workspaceMemberKey(member)), member)
      }
    }

    return map
  }, [rowForChatMember, selectedEntryView])

  const activePaneMember =
    activeWorkspacePaneId && activeWorkspacePaneId !== WORKSPACES_MAIN_PANE
      ? memberByPane.get(activeWorkspacePaneId)
      : undefined
  const targetMember =
    selectedEntryView && selectedTarget
      ? (selectedEntryView.workspace.members.find(member => workspaceMemberKey(member) === selectedTarget.memberKey) ??
        null)
      : null
  const selectedMember = activePaneMember
  const activeChatRow = selectedMember?.kind === 'chat' ? rowForChatMember(selectedMember) : undefined
  const openWorkspacePaneIds = useMemo(
    () => [
      ...workspaceChatTiles.map(tile => `workspace-chat:${tile.storedSessionId}`),
      ...workspaceRoomTiles.map(tile => workspaceRoomPaneId(tile.key))
    ],
    [workspaceChatTiles, workspaceRoomTiles]
  )
  const newRoomEntry = newRoomEntryKey ? (entries.find(entry => entry.key === newRoomEntryKey) ?? null) : null

  const previousOpenPanesRef = useRef<ReadonlySet<string>>(new Set())

  // Restore/open the remembered member for the selected workspace (or after a member click updates
  // the remembered target), and focus its tab in the Workspaces pane tree.
  useEffect(() => {
    if (creating || loading || !selectedEntryView) {
      return
    }

    const workspaceKey = selectedEntryView.key
    const target = lastMembers[workspaceKey]

    if (!target) {
      return
    }

    const member = selectedEntryView.workspace.members.find(
      candidate => workspaceMemberKey(candidate) === target.memberKey
    )

    if (!member) {
      return
    }

    if (member.kind === 'chat') {
      const row = rowForChatMember(member)
      const paneId = row ? `workspace-chat:${row.id}` : null

      if (!row || !paneId) {
        return
      }

      // Restore only a member whose tab is not already open: re-focusing an open tab here would
      // yank the user back from another tab every time sessions data refreshes and this effect
      // re-runs.
      if ($workspaceChatTiles.get().some(tile => tile.storedSessionId === row.id)) {
        return
      }

      // The tab was open on the previous render and is gone: the user closed it. Forget the
      // remembered member instead of immediately reopening the tab they just dismissed.
      if (previousOpenPanesRef.current.has(paneId)) {
        clearSelectedMember(workspaceKey)

        return
      }

      openChatMember(row)

      return
    }

    const memberKey = workspaceMemberKey(member)
    const paneId = workspaceRoomPaneId(memberKey)

    if ($workspaceRoomTiles.get().some(tile => tile.key === memberKey)) {
      return
    }

    if (previousOpenPanesRef.current.has(paneId)) {
      clearSelectedMember(workspaceKey)

      return
    }

    const room = roomForMember(member)
    openRoomMember(member, room, target.roomKey, room?.name)
  }, [
    clearSelectedMember,
    creating,
    lastMembers,
    loading,
    openChatMember,
    openRoomMember,
    roomForMember,
    rowForChatMember,
    selectedEntryView
  ])

  // Reconcile open Workspaces panes against the selected workspace's members: switching workspaces
  // closes tabs belonging to the previous workspace, and removing a member closes its tab.
  useEffect(() => {
    if (!selectedEntryView) {
      return
    }

    const roomMemberKeys = new Set(
      selectedEntryView.workspace.members
        .filter(member => member.kind === 'room')
        .map(member => workspaceMemberKey(member))
    )

    for (const tile of $workspaceRoomTiles.get()) {
      if (!roomMemberKeys.has(tile.key)) {
        closeWorkspaceRoomTile(tile.key)
      }
    }

    for (const tile of $workspaceChatTiles.get()) {
      const row = sessions.find(candidate => sessionMatchesStoredId(candidate, tile.storedSessionId))
      const member = row
        ? selectedEntryView.workspace.members.find(
            candidate =>
              candidate.kind === 'chat' &&
              sessionMatchesStoredId(row, candidate.resource_id) &&
              (row.profile || 'default') === candidate.profile &&
              candidate.connection_id === installIdFor(row.connection_id)
          )
        : undefined

      if (!member) {
        closeWorkspaceChatTile(tile.storedSessionId)
      }
    }
  }, [installIdFor, selectedEntryView, sessions])

  // Keep Chats' workspace-tile path in sync with the active Workspaces chat (Chats' action only
  // claims/opens the Workspaces tile; it never mutates the Chats main conversation).
  useEffect(() => {
    if (creating || !activeChatRow) {
      return
    }

    if (currentSessionId === activeChatRow.id) {
      return
    }

    void actions.openWorkspaceChat(activeChatRow.id, activeChatRow)
  }, [actions, activeChatRow, creating, currentSessionId])

  // Mirror the active Workspaces tab back into the remembered member; clear it when the last tab
  // is closed so a later remount does not reopen a tab the user explicitly dismissed.
  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- transition history: detects a pane leaving the open set
  useEffect(() => {
    const open = new Set(openWorkspacePaneIds)

    if (!selectedEntryView) {
      previousOpenPanesRef.current = open

      return
    }

    const workspaceKey = selectedEntryView.key
    const current = $portalWorkspaceLastMember.get()[workspaceKey]

    if (activePaneMember) {
      const memberKey = workspaceMemberKey(activePaneMember)
      const roomTile =
        activePaneMember.kind === 'room' ? $workspaceRoomTiles.get().find(tile => tile.key === memberKey) : undefined
      const roomKey = roomTile?.roomKey

      if (current?.memberKey !== memberKey || (roomKey && current.roomKey !== roomKey)) {
        $portalWorkspaceLastMember.set({
          ...$portalWorkspaceLastMember.get(),
          [workspaceKey]: { memberKey, ...(roomKey ? { roomKey } : {}) }
        })
      }
    } else if (current) {
      const targetMember = selectedEntryView.workspace.members.find(
        member => workspaceMemberKey(member) === current.memberKey
      )
      const targetRow = targetMember?.kind === 'chat' ? rowForChatMember(targetMember) : undefined
      const targetPaneId =
        targetMember?.kind === 'room'
          ? workspaceRoomPaneId(current.memberKey)
          : targetRow
            ? `workspace-chat:${targetRow.id}`
            : null

      if (targetPaneId && !open.has(targetPaneId) && previousOpenPanesRef.current.has(targetPaneId)) {
        clearSelectedMember(workspaceKey)
      }
    }

    previousOpenPanesRef.current = open
  }, [activePaneMember, clearSelectedMember, openWorkspacePaneIds, rowForChatMember, selectedEntryView])

  // Mirror Chats' shell geometry: the left sidebar sits in the tree on wide portal windows (the page
  // sheet remains the below-wide presentation), and the inspector is a right tree pane toggled by
  // its page-header control.
  useEffect(() => {
    workspacesTreeStore.setTreeSideCollapsed('left', !portal || widthClass !== 'wide' || !sidebarDocked)
  }, [portal, sidebarDocked, widthClass])

  // Below wide the inspector behaves like Chats' right sidebar: a collapsible pane that leaves the
  // grid and opens as an overlay sheet. Its sheet visibility is the pane tree's reveal state; on
  // wide it is the docked toggle below. Keep the local toggle in step so a tap-outside dismiss (or
  // an edge reveal) is reflected if the window later widens.
  useEffect(() => {
    if (narrowViewport) {
      setInspectorOpen(inspectorOverlayOpen)
    }
  }, [inspectorOverlayOpen, narrowViewport])

  useEffect(() => {
    workspacesTreeStore.setTreePaneHidden(
      WORKSPACES_INSPECTOR_PANE,
      narrowViewport ? !selectedEntry : !(selectedEntry && inspectorOpen)
    )
  }, [inspectorOpen, narrowViewport, selectedEntry])

  // Shell keyboard/global actions target the active Workspaces surface while it is mounted.
  useEffect(() => {
    setForegroundPaneTree(workspacesTreeStore)

    return () => setForegroundPaneTree(defaultTreeStore)
  }, [])

  useEffect(() => {
    if (selectedEntry) {
      setForegroundPaneTree(workspacesTreeStore)
    }
  }, [openWorkspacePaneIds, selectedEntry])

  // Unmounting the Workspaces surface releases every Workspaces-owned pane/session-tile claim so
  // no orphan pane registration, pane closer, or session-tile surface claim survives.
  useEffect(
    () => () => {
      for (const tile of $workspaceChatTiles.get()) {
        closeWorkspaceChatTile(tile.storedSessionId)
      }

      $workspaceDrafts.set([])
      clearWorkspaceRoomTiles()
    },
    []
  )

  const saveAppearance = async (entry: WorkspaceEntry, patch: WorkspaceAppearancePatch) => {
    const optimistic: WorkspaceWire = {
      ...entry.workspace,
      ...(patch.color !== undefined ? { color: patch.color } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon } : {})
    }
    $workspaceEntries.set(
      $workspaceEntries
        .get()
        .map(candidate => (candidate.key === entry.key ? { ...candidate, workspace: optimistic } : candidate))
    )
    const params: Record<string, unknown> = { id: entry.workspace.id }
    if (patch.color !== undefined) {
      params.color = patch.color ?? ''
    }
    if (patch.icon !== undefined) {
      params.icon = patch.icon ?? ''
    }
    try {
      await rpcFor(entry.authority, 'workspaces.update', params)
      await load()
    } catch (error) {
      setWorkspaceErrors([error instanceof Error ? error.message : String(error)])
      await load()
    }
  }

  const saveGoal = async (entry: WorkspaceEntry, goal: string) => {
    await rpcFor(entry.authority, 'workspaces.update', { id: entry.workspace.id, goal })
    const updated = { ...entry.workspace, goal }
    await Promise.allSettled(
      updated.members
        .filter(member => member.kind === 'chat' && !isWorkspaceDraftId(member.resource_id))
        .map(member => {
          const row = rowForChatMember(member)
          return row ? setGoalForChat(entry.authority, updated, row) : Promise.resolve()
        })
    )
    await load()
  }

  const deleteWorkspace = async (entry: WorkspaceEntry) => {
    try {
      await rpcFor(entry.authority, 'workspaces.delete', { id: entry.workspace.id })
      if (persistedWorkspace === entry.key) {
        $portalWorkspaceSelected.set(null)
      }
      if (selectedEntry?.key === entry.key) {
        for (const tile of $workspaceChatTiles.get()) {
          closeWorkspaceChatTile(tile.storedSessionId)
        }
        clearWorkspaceRoomTiles()
      }
      clearSelectedMember(entry.key)
      await load()
    } catch (error) {
      setWorkspaceErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  const createWorkspace = async (
    target: WorkspaceListTarget,
    name: string,
    goal: string,
    appearance: { color: null | string; icon: null | string }
  ) => {
    try {
      const response = (await rpcFor(target, 'workspaces.create', {
        name,
        goal,
        ...(appearance.color ? { color: appearance.color } : {}),
        ...(appearance.icon ? { icon: appearance.icon } : {})
      })) as {
        workspace?: WorkspaceWire
      }
      setCreating(false)
      await load()
      if (response.workspace?.id) {
        $portalWorkspaceSelected.set(workspaceEntryKey(target.ownerKey, response.workspace.id))
      }
    } catch (error) {
      setWorkspaceErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  let center = (
    <EmptyState
      action={
        selectedEntry ? undefined : (
          <Button onClick={openCreate} variant="secondary">
            {copy.create}
          </Button>
        )
      }
      className="workspaces-empty"
      description={selectedEntry ? copy.selectItem : copy.emptyWorkspaces}
      title={selectedEntry ? selectedEntry.workspace.name : copy.title}
    />
  )

  const unavailableTarget =
    Boolean(selectedEntry) &&
    !selectedMember &&
    Boolean(targetMember) &&
    (targetMember?.kind === 'room' ? !selectedTarget?.roomKey : !rowForChatMember(targetMember!))

  if (creating) {
    center = (
      <CreateWorkspaceForm
        copy={copy}
        initialTarget={createTarget}
        onCancel={() => setCreating(false)}
        onCreate={createWorkspace}
        targets={targets}
      />
    )
  } else if (selectedMember?.kind === 'chat' && activeChatRow) {
    center = <WorkspacePrimaryChatPane storedSessionId={activeChatRow.id} />
  } else if (selectedMember?.kind === 'room' && selectedTarget?.roomKey) {
    center = (
      <div className="workspaces-center h-full" data-kind="room">
        <GroupChatWorkspace
          group={selectedTarget.roomKey}
          members={[]}
          onBack={() => selectedEntry && clearSelectedMember(selectedEntry.key)}
          origin="key"
          visible
        />
      </div>
    )
  } else if (unavailableTarget || selectedMember) {
    center = <EmptyState className="workspaces-empty" description={copy.unavailableItem} title={copy.title} />
  } else if (loading && entries.length === 0 && !loaded) {
    center = <p className="workspaces-status">…</p>
  }

  const sidebarNode = portal ? (
    <div className="contents" data-page-surface="">
      <WorkspacesSidebar
        agentLabel={agentLabel}
        agents={agents}
        chatAgent={chatAgentForSession}
        copy={copy}
        entries={entries}
        errors={errors}
        loading={loading}
        notice={null}
        onAddChat={(entry, row) => void addChat(entry, row)}
        onAddRoom={(entry, room) => void addRoom(entry, room)}
        onArchiveSession={actions.onArchiveSession}
        onBranchSession={actions.onBranchSession}
        onDeleteSession={actions.onDeleteSession}
        onNew={openCreate}
        onNewChat={(entry, agent) => void newChat(entry, agent)}
        onNewGroupChat={entry => setNewRoomEntryKey(entry.key)}
        onRemoveChat={(entry, member) => void removeChat(entry, member)}
        onRemoveRoom={(entry, member) => void removeRoom(entry, member)}
        onRetrySessions={actions.onRetrySessions}
        onSelectChat={(entry, member) => selectChat(entry, member)}
        onSelectRoom={(entry, member, room) => selectRoom(entry, member, room)}
        onSelectWorkspace={selectWorkspace}
        onWorkspaceAppearance={(entry, patch) => void saveAppearance(entry, patch)}
        resolveChat={rowForChatMember}
        resolveRoom={roomForMember}
        roomAgents={roomAgentChoices}
        rooms={rooms}
        selectedEntry={selectedEntryView}
        selectedMemberKey={selectedMember ? workspaceMemberKey(selectedMember) : null}
        sessions={sessions}
      />
    </div>
  ) : null

  const toggleInspector = () => {
    if (!narrowViewport) {
      setInspectorOpen(value => !value)

      return
    }

    if (!selectedEntry) {
      return
    }

    if (inspectorOverlayOpen) {
      togglePaneReveal(WORKSPACES_INSPECTOR_PANE, 'close')

      return
    }

    // The reveal event skips a hidden pane; the page's own effect normally leaves it shown on
    // narrow, but heal it synchronously so a toggle right after selecting a workspace still opens.
    workspacesTreeStore.setTreePaneHidden(WORKSPACES_INSPECTOR_PANE, false)
    togglePaneReveal(WORKSPACES_INSPECTOR_PANE, 'open')
  }

  const inspectorNode =
    selectedEntry && (narrowViewport || inspectorOpen) ? (
      <WorkspaceInspector
        copy={copy}
        entry={selectedEntry}
        key={selectedEntry.key}
        onDelete={() => deleteWorkspace(selectedEntry)}
        onSaveGoal={goal => saveGoal(selectedEntry, goal)}
      />
    ) : null

  const mainContent = (
    <div className="workspaces-main-content flex h-full min-h-0 min-w-0 flex-col">
      {!portal && (
        <div className="workspaces-classic-bar">
          <select
            aria-label={copy.title}
            className="workspaces-select"
            onChange={event => {
              const entry = entries.find(candidate => candidate.key === event.target.value)
              if (entry) {
                selectWorkspace(entry)
              }
            }}
            value={selectedEntry?.key ?? ''}
          >
            {entries.map(entry => (
              <option key={entry.key} value={entry.key}>
                {entry.workspace.name} · {entry.authority.deviceLabel}
              </option>
            ))}
          </select>
          <Button onClick={openCreate} variant="secondary">
            <Codicon name="add" />
            {copy.createTitle}
          </Button>
        </div>
      )}
      {notice && (
        <p className="workspaces-notice">
          {notice} — {copy.takeoverDeferred}
        </p>
      )}
      <div className="workspaces-main-body relative flex min-h-0 min-w-0 flex-1 flex-col">{center}</div>
    </div>
  )

  // Below wide the page sidebar is a fixed sheet. The layout frame is its own isolated stacking
  // context, so a sheet rendered inside it sits beneath the root sheet scrim; portal it to the
  // body so it participates in the scrim's stacking order and its rows stay clickable.
  const sidebarInSheet = widthClass !== 'wide' && panelOpen && sidebarNode !== null

  return (
    <>
      <section
        aria-label={copy.title}
        className={cn('workspaces-page relative flex h-full min-h-0 min-w-0 flex-col', !portal && 'gap-2 p-3')}
      >
        {widthClass !== 'wide' && sidebarNode && !sidebarInSheet && sidebarNode}
        {widthClass !== 'wide' && sidebarNode && sidebarInSheet && createPortal(sidebarNode, document.body)}

        <div className="workspaces-tree-host relative flex min-h-0 min-w-0 flex-1 flex-col">
          <WorkspacesTreeChromeContext.Provider
            value={{
              leading: (
                <div className="portal-chat-bar-leading" data-slot="portal-chat-bar-leading">
                  <CompactNavButton />
                </div>
              ),
              tools: (
                <div className="portal-chat-bar-tools" data-slot="portal-chat-bar-tools">
                  <WorkspacesInspectorToggle
                    label={copy.details}
                    onToggle={toggleInspector}
                    open={narrowViewport ? inspectorOverlayOpen : inspectorOpen}
                  />
                </div>
              )
            }}
          >
            <WorkspacesPaneContentProvider
              value={{
                inspector: inspectorNode,
                inspectorTitle: selectedEntry?.workspace.name ?? copy.details,
                main: mainContent,
                mainTitle: selectedEntry?.workspace.name ?? copy.title,
                showSidebar: portal && widthClass === 'wide',
                sidebar: sidebarNode
              }}
            >
              <LayoutTreeRoot store={workspacesTreeStore} />
            </WorkspacesPaneContentProvider>
          </WorkspacesTreeChromeContext.Provider>
        </div>
      </section>
      {newRoomEntry && (
        <CreateGroupChatDialog
          onClose={() => setNewRoomEntryKey(null)}
          onCreated={(group, origin, created) => {
            setNewRoomEntryKey(null)
            void newGroupChat(newRoomEntry, group, origin, created)
          }}
          open
          roster={roster}
        />
      )}
    </>
  )
}
