import './workspaces.css'

import { useStore } from '@nanostores/react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { sessionRowKey } from '@/app/chat/sidebar/simplified-session-identity'
import { agentOwner, type SimplifiedAgent, useSimplifiedAgents } from '@/app/chat/sidebar/use-simplified-agents'
import type { WiringActions } from '@/app/contrib/types'
import { WorkspacePageHeaderControl } from '@/app/contrib/workspace-page-header'
import { togglePageSidebar } from '@/app/overlays/page-sidebar'
import { $widthClass } from '@/app/redesign/breakpoints'
import { $shellSheet } from '@/app/shell/shell-sheet'
import { TitlebarIcon } from '@/app/shell/titlebar-icon'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { EmptyState } from '@/components/ui/empty-state'
import { Tip } from '@/components/ui/tooltip'
import { listAllProfileSessions, type SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { lazyView } from '@/lib/lazy-view'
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
import { $selectedStoredSessionId, $sessions, sessionPinId } from '@/store/session'
import { usePortalShell } from '@/store/shell-variant'

import type { WorkspacePickerAgent } from './add-member-dialog'
import { CreateWorkspaceForm } from './create-form'
import { WorkspaceInspector } from './inspector'
import {
  buildWorkspaceListTargets,
  mergeWorkspaceEntries,
  resolveSelectedWorkspace,
  workspaceConnectionKey,
  type WorkspaceEntry,
  workspaceEntryKey,
  type WorkspaceListTarget,
  workspaceMemberKey,
  type WorkspaceWire,
  type WorkspaceWireMember
} from './model'
import { connectionForInstallId, installIdForConnection } from './resolve'
import { WorkspacesSidebar } from './sidebar'
import { useWorkspacesCopy } from './workspaces-copy'

// Code-split so preloading the Workspaces page never pulls the full chat/thread bundle
// until a member chat is actually opened in the center pane.
const PrimaryChatSurface = lazyView(async () => (await import('@/app/chat/primary-chat-view')).PrimaryChatSurface)

interface WorkspacesViewProps {
  actions: WiringActions
}

function WorkspacesPanelToggle({ open }: { open: boolean }) {
  const { t } = useI18n()
  const label = open ? t.simplifiedAgents.hidePanel : t.simplifiedAgents.showPanel

  return (
    <Tip label={label} placement="toolbar">
      <Button
        aria-expanded={open}
        aria-label={label}
        className="portal-chrome-button"
        data-slot="workspaces-panel-toggle"
        onClick={togglePageSidebar}
        onPointerDown={event => event.stopPropagation()}
        size="icon-titlebar"
        type="button"
        variant="ghost"
      >
        <TitlebarIcon name={open ? 'layout-sidebar-left' : 'layout-sidebar-left-off'} />
      </Button>
    </Tip>
  )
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
  const [fetchedSessions, setFetchedSessions] = useState<readonly SessionInfo[]>([])
  const sessions = useMemo(() => {
    const merged = new Map<string, SessionInfo>()

    for (const row of [...fetchedSessions, ...liveSessions]) {
      merged.set(sessionRowKey(row), row)
    }

    return [...merged.values()]
  }, [fetchedSessions, liveSessions])
  const registry = useStore($connectionsRegistry)
  const { agents } = useSimplifiedAgents(sessions)
  const rooms = useGatewayGroupRooms()
  const roster = useStore($lastRoster)
  const activeConnectionId = useStore($activeConnectionId)
  const activeGatewayProfile = useStore($activeGatewayProfile)
  const currentSessionId = useStore($selectedStoredSessionId)
  const persistedWorkspace = useStore($portalWorkspaceSelected)
  const lastMembers = useStore($portalWorkspaceLastMember)
  const widthClass = useStore($widthClass)
  const sidebarDocked = useStore($sidebarOpen)
  const openSheet = useStore($shellSheet)
  const localLabel = t.settings.gateway.webappHostTitle

  // The sidebar's `$sessions` page is only the most recent window (50 rows merged across
  // profiles and devices), so a busy agent can crowd every other agent out of "Add a chat".
  // Fetch a dedicated page for the Workspaces pickers and member resolution instead. Keep
  // messaging-sourced chats: they are real conversations under their profile (the sidebar's
  // recents slice excludes them only because it fetches messaging as a separate slice).
  // min_messages is 0 because a Workspaces "New chat" files its freshly created session before
  // the first turn; with 1, an unsent chat could not resolve its own member and rendered as a
  // raw local-<hash> ghost after a reload.
  useEffect(() => {
    let cancelled = false
    const excludedSources = ['acp', 'cron', 'kanban', 'oneshot', 'subagent', 'tool']

    void listAllProfileSessions(500, 0, 'exclude', 'recent', 'all', { excludeSources: excludedSources })
      .then(result => {
        if (!cancelled) {
          setFetchedSessions(result?.sessions ?? [])
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [])

  // Mirrors usePageSidebarOpen(): docked on wide, the page sheet on tablet, and pinned in flow on
  // compact, where no rail column exists to toggle it away.
  const compact = widthClass === 'compact'
  const panelOpen = compact || (widthClass === 'wide' ? sidebarDocked : openSheet === 'page')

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

  const [entries, setEntries] = useState<WorkspaceEntry[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newRoomEntryKey, setNewRoomEntryKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(widthClass === 'wide')
  const [reconciledWorkspace, setReconciledWorkspace] = useState<string | null>(null)
  const loadSequence = useRef(0)

  const installIdFor = useCallback(
    (connectionId: string | null | undefined): string => installIdForConnection(registry?.connections, connectionId),
    [registry]
  )
  const connectionForInstall = useCallback(
    (installId: string): string | null => connectionForInstallId(registry?.connections, installId),
    [registry]
  )

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current
    setLoading(true)
    const settled = await Promise.allSettled(
      targets.map(async target => {
        const response = await requestGatewayForAgent<{ workspaces?: WorkspaceWire[] }>(
          target.connectionId,
          target.profile,
          'workspaces.list',
          { profile: target.profile },
          15_000
        )
        return response.workspaces ?? []
      })
    )
    if (sequence !== loadSequence.current) {
      return
    }
    const results: (WorkspaceWire[] | undefined)[] = []
    const failures: string[] = []
    settled.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        results[index] = result.value
      } else {
        const target = targets[index]
        const message = result.reason instanceof Error ? result.reason.message : String(result.reason)
        failures.push(`${target.deviceLabel}: ${message}`)
      }
    })
    setEntries(mergeWorkspaceEntries(targets, results))
    setErrors(failures)
    setLoading(false)
    setLoaded(true)
  }, [targets])

  useEffect(() => {
    void load()
  }, [load])

  const selectedEntry = resolveSelectedWorkspace(entries, persistedWorkspace)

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
          sessionPinId(row) === member.resource_id &&
          row.profile === member.profile &&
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
    await setGoalForChat(entry.authority, entry.workspace, row)
    await rpcFor(entry.authority, 'workspaces.add_member', {
      id: entry.workspace.id,
      kind: 'chat',
      connection_id: installIdFor(row.connection_id),
      member_profile: row.profile || 'default',
      resource_id: sessionPinId(row)
    })
    await load()
  }

  // Reconciliation sweep (design H1/H9): re-write each chat member's goal snapshot on
  // its owner gateway — idempotent overwrite; covers a crash between the owner-first
  // state write and the membership write at filing time.
  const reconcileWorkspace = useCallback(
    async (entry: WorkspaceEntry) => {
      await Promise.allSettled(
        entry.workspace.members
          .filter(member => member.kind === 'chat')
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
    if ($widthClass.get() !== 'compact' && $shellSheet.get() === 'page') {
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

  const rememberMember = (entry: WorkspaceEntry, member: WorkspaceWireMember, roomKey?: string) => {
    $portalWorkspaceLastMember.set({
      ...$portalWorkspaceLastMember.get(),
      [entry.key]: { memberKey: workspaceMemberKey(member), ...(roomKey ? { roomKey } : {}) }
    })
  }

  const selectChat = (entry: WorkspaceEntry, member: WorkspaceWireMember) => {
    setCreating(false)
    rememberMember(entry, member)
    dismissPanelSheet()
  }

  const selectRoom = (entry: WorkspaceEntry, member: WorkspaceWireMember, room: GatewayGroupRoom) => {
    setCreating(false)
    rememberMember(entry, member, bindGatewayGroupRoom(room))
    dismissPanelSheet()
  }

  /** Create a chat for the chosen agent, file it into this Workspace with its goal snapshot, and
   *  select it in the center pane. */
  const newChat = async (entry: WorkspaceEntry, agent: SimplifiedAgent) => {
    try {
      const row = await actions.createWorkspaceChat({
        connectionId: agent.connectionId,
        profile: agent.profile,
        targetProfile: agent.targetProfile
      })

      if (!row) {
        return
      }

      const member: WorkspaceWireMember = {
        kind: 'chat',
        connection_id: installIdFor(row.connection_id),
        profile: row.profile || 'default',
        resource_id: sessionPinId(row)
      }

      await addChat(entry, row)
      rememberMember(entry, member)
      dismissPanelSheet()
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)])
    }
  }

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
        setErrors([copy.unavailableItem])

        return
      }

      const member = await addRoom(entry, room)
      rememberMember(entry, member, bindGatewayGroupRoom(room))
      dismissPanelSheet()
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  const clearSelectedMember = (workspaceKey: string) => {
    const current = $portalWorkspaceLastMember.get()

    if (!current[workspaceKey]) {
      return
    }

    const next = { ...current }
    delete next[workspaceKey]
    $portalWorkspaceLastMember.set(next)
  }

  const selectedTarget = selectedEntry ? lastMembers[selectedEntry.key] : undefined
  const selectedMember =
    selectedEntry && selectedTarget
      ? (selectedEntry.workspace.members.find(member => workspaceMemberKey(member) === selectedTarget.memberKey) ??
        null)
      : null
  const centerChatRow = selectedMember?.kind === 'chat' ? rowForChatMember(selectedMember) : undefined
  const newRoomEntry = newRoomEntryKey ? (entries.find(entry => entry.key === newRoomEntryKey) ?? null) : null

  // Keep the primary chat surface on the selected workspace chat without changing
  // the `/workspaces` page route (the page's center pane shows it).
  useEffect(() => {
    if (creating || !centerChatRow) {
      return
    }
    if (currentSessionId === centerChatRow.id) {
      return
    }
    void actions.openWorkspaceChat(centerChatRow.id, centerChatRow)
  }, [actions, centerChatRow, creating, currentSessionId])

  const saveGoal = async (entry: WorkspaceEntry, goal: string) => {
    await rpcFor(entry.authority, 'workspaces.update', { id: entry.workspace.id, goal })
    const updated = { ...entry.workspace, goal }
    await Promise.allSettled(
      updated.members
        .filter(member => member.kind === 'chat')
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
      clearSelectedMember(entry.key)
      await load()
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)])
    }
  }

  const createWorkspace = async (name: string, goal: string) => {
    if (!createTarget) {
      return
    }
    try {
      const response = (await rpcFor(createTarget, 'workspaces.create', { name, goal })) as {
        workspace?: WorkspaceWire
      }
      setCreating(false)
      await load()
      if (response.workspace?.id) {
        $portalWorkspaceSelected.set(workspaceEntryKey(createTarget.ownerKey, response.workspace.id))
      }
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)])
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

  if (creating) {
    center = <CreateWorkspaceForm copy={copy} onCancel={() => setCreating(false)} onCreate={createWorkspace} />
  } else if (selectedMember?.kind === 'chat' && centerChatRow) {
    center = (
      <div className="workspaces-center" data-kind="chat">
        <Suspense fallback={<p className="workspaces-status">…</p>}>
          <PrimaryChatSurface actions={actions} />
        </Suspense>
      </div>
    )
  } else if (selectedMember?.kind === 'room' && selectedTarget?.roomKey) {
    center = (
      <div className="workspaces-center" data-kind="room">
        <GroupChatWorkspace
          group={selectedTarget.roomKey}
          members={[]}
          onBack={() => selectedEntry && clearSelectedMember(selectedEntry.key)}
          origin="key"
          visible
        />
      </div>
    )
  } else if (selectedMember) {
    center = <EmptyState className="workspaces-empty" description={copy.unavailableItem} title={copy.title} />
  } else if (loading && entries.length === 0 && !loaded) {
    center = <p className="workspaces-status">…</p>
  }

  const centerEmbedsSurface =
    (selectedMember?.kind === 'chat' && Boolean(centerChatRow)) ||
    (selectedMember?.kind === 'room' && Boolean(selectedTarget?.roomKey))

  const sidebarNode = portal ? (
    <div className="contents" data-page-surface="">
      <WorkspacesSidebar
        agentLabel={agentLabel}
        chatAgent={chatAgentForSession}
        copy={copy}
        entries={entries}
        errors={errors}
        loading={loading}
        notice={null}
        onAddChat={(entry, row) => void addChat(entry, row)}
        onAddRoom={(entry, room) => void addRoom(entry, room)}
        onNew={openCreate}
        onNewChat={(entry, agent) => void newChat(entry, agent)}
        onNewGroupChat={entry => setNewRoomEntryKey(entry.key)}
        onRemoveChat={(entry, member) => void removeChat(entry, member)}
        onRemoveRoom={(entry, member) => void removeRoom(entry, member)}
        onSelectChat={(entry, member) => selectChat(entry, member)}
        onSelectRoom={(entry, member, room) => selectRoom(entry, member, room)}
        onSelectWorkspace={selectWorkspace}
        resolveChat={rowForChatMember}
        resolveRoom={roomForMember}
        roomAgents={roomAgentChoices}
        rooms={rooms}
        selectedEntry={selectedEntry}
        selectedMemberKey={selectedMember ? workspaceMemberKey(selectedMember) : null}
        sessions={sessions}
      />
    </div>
  ) : null

  // On tablet the page sidebar is a fixed sheet. The layout frame is its own isolated stacking
  // context, so a sheet rendered inside it sits beneath the root sheet scrim; portal it to the
  // body so it participates in the scrim's stacking order and its rows stay clickable. Compact
  // keeps the sidebar in the page flow (workspaces.css); wide docks it.
  const sidebarInSheet = widthClass === 'medium' && panelOpen && sidebarNode !== null

  return (
    <>
      <section
        aria-label={copy.title}
        className={cn('workspaces-page flex h-full min-h-0 min-w-0 flex-col', !portal && 'gap-2 p-3')}
      >
        {portal && (
          <WorkspacePageHeaderControl id="workspaces:page-actions">
            <div className="workspaces-page-header-actions" data-slot="workspaces-page-header-actions">
              {!compact && <WorkspacesPanelToggle open={panelOpen} />}
              <WorkspacesInspectorToggle
                label={copy.details}
                onToggle={() => setInspectorOpen(value => !value)}
                open={inspectorOpen}
              />
            </div>
          </WorkspacePageHeaderControl>
        )}

        {sidebarNode && !sidebarInSheet && sidebarNode}
        {sidebarNode && sidebarInSheet && createPortal(sidebarNode, document.body)}

        <div
          className="workspaces-shell"
          data-inspector-open={inspectorOpen ? '' : undefined}
          data-portal={portal ? '' : undefined}
        >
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

          <div className="workspaces-center-wrap" data-page-surface={portal && !centerEmbedsSurface ? '' : undefined}>
            {notice && (
              <p className="workspaces-notice">
                {notice} — {copy.takeoverDeferred}
              </p>
            )}
            {center}
          </div>

          {selectedEntry && inspectorOpen && (
            <div className="contents" data-page-surface={portal ? '' : undefined}>
              <WorkspaceInspector
                copy={copy}
                entry={selectedEntry}
                key={selectedEntry.key}
                onDelete={() => deleteWorkspace(selectedEntry)}
                onSaveGoal={goal => saveGoal(selectedEntry, goal)}
              />
            </div>
          )}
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
