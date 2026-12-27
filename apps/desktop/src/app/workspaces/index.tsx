import './workspaces.css'

import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { agentOwner, type SimplifiedAgent, useSimplifiedAgents } from '@/app/chat/sidebar/use-simplified-agents'
import { PageSidebarList, PageSidebarPanel, PageSidebarRow, togglePageSidebar } from '@/app/overlays/page-sidebar'
import { Panel, PanelHeader } from '@/app/overlays/panel'
import { $widthClass } from '@/app/redesign/breakpoints'
import { PageCard } from '@/app/redesign/page-section'
import { sessionRoute } from '@/app/routes'
import { $shellSheet } from '@/app/shell/shell-sheet'
import { TitlebarIcon } from '@/app/shell/titlebar-icon'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tip } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { bindGatewayGroupRoom, useGatewayGroupRooms } from '@/plugins/hermes-bots/canonical-group-registry'
import { canonicalGroupRequest } from '@/plugins/hermes-bots/canonical-groups'
import { openGroupChat } from '@/plugins/hermes-bots/group-chat-view'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { requestGatewayForAgent } from '@/store/gateway'
import { $sidebarOpen } from '@/store/layout'
import { $sessions, sessionPinId } from '@/store/session'
import { usePortalShell } from '@/store/shell-variant'

import { connectionForInstallId, installIdForConnection } from './resolve'
import { useWorkspacesCopy } from './workspaces-copy'

// MVP scope (design/20261226-workspaces.md M1+M2): the Workspace authority is the
// selected agent's home; rows for members on other gateways store the gateway's
// stable install_id and resolve back through this Desktop's registry. Room
// authority takeover on join is M3 — rooms file by reference until then.

interface WorkspaceWireMember {
  kind: 'chat' | 'room'
  connection_id: string
  profile: string
  resource_id: string
  added_at?: number
}

interface WorkspaceWire {
  id: string
  slug: string
  name: string
  goal: string
  icon?: string | null
  color?: string | null
  archived: boolean
  created_at: number
  members: WorkspaceWireMember[]
}

interface WorkspacesViewProps {
  onClose: () => void
}

/** Compact relative time in the Chats rail's style (`5d`, `20h`, `35m`, `now`). */
function compactAgo(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) {
    return ''
  }
  const mins = Math.max(0, Math.floor((Date.now() / 1000 - epochSeconds) / 60))
  if (mins < 1) {
    return 'now'
  }
  if (mins < 60) {
    return `${mins}m`
  }
  const hours = Math.floor(mins / 60)
  if (hours < 24) {
    return `${hours}h`
  }
  return `${Math.floor(hours / 24)}d`
}

/** The Chats sidebar's sidebar-toggle control (portal): hides or brings back the page panel. */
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

export function WorkspacesView({ onClose }: WorkspacesViewProps) {
  const copy = useWorkspacesCopy()
  const { t } = useI18n()
  const navigate = useNavigate()
  const portal = usePortalShell()
  const sessions = useStore($sessions)
  const registry = useStore($connectionsRegistry)
  const { agents } = useSimplifiedAgents(sessions)
  const rooms = useGatewayGroupRooms()
  const widthClass = useStore($widthClass)
  const sidebarDocked = useStore($sidebarOpen)
  const openSheet = useStore($shellSheet)
  const ownerSelectId = useId()

  // Mirrors usePageSidebarOpen(): docked on wide, the page sheet below it.
  const panelOpen = widthClass === 'wide' ? sidebarDocked : openSheet === 'page'

  const [ownerKey, setOwnerKey] = useState<string>('')
  const owners = useMemo(() => {
    const seen = new Map<string, SimplifiedAgent>()
    for (const agent of agents) {
      const owner = agentOwner(agent)
      const key = JSON.stringify([owner.connectionId, owner.profile])
      if (!seen.has(key)) {seen.set(key, agent)}
    }
    return [...seen.values()]
  }, [agents])
  const ownerAgent = owners.find(a => JSON.stringify([agentOwner(a).connectionId, agentOwner(a).profile]) === ownerKey) ?? owners[0]
  // Memoized: `load`/`rpc` key off this identity, and the load effect resets the
  // entered workspace — a fresh object per render would close the detail view instantly.
  const owner: AgentSidebarOwner | null = useMemo(
    () => (ownerAgent ? agentOwner(ownerAgent) : null),
    [ownerAgent]
  )

  const [workspaces, setWorkspaces] = useState<WorkspaceWire[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const installIdFor = useCallback(
    (connectionId: string | null | undefined): string => installIdForConnection(registry?.connections, connectionId),
    [registry]
  )
  const connectionForInstall = useCallback(
    (installId: string): string | null => connectionForInstallId(registry?.connections, installId),
    [registry]
  )

  const load = useCallback(async () => {
    if (!owner) {return}
    setLoading(true)
    setError(null)
    try {
      const res = await requestGatewayForAgent<{ workspaces?: WorkspaceWire[] }>(
        owner.connectionId, owner.profile, 'workspaces.list', { profile: owner.profile }, 15_000
      )
      setWorkspaces(res.workspaces ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
      setLoaded(true)
    }
  }, [owner])

  // Keyed by the owner *key*, not object identity: a roster refresh must not
  // reset the entered workspace (load itself is re-created per owner object).
  const ownerKeyStr = owner ? JSON.stringify([owner.connectionId, owner.profile]) : ''
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    setSelectedId(null)
    setCreating(false)
    setLoaded(false)
    void loadRef.current()
  }, [ownerKeyStr])

  const selected = workspaces.find(w => w.id === selectedId) ?? null

  // Auto-select the first workspace once loaded; an empty owner opens the
  // creation prompt once the list actually came back empty.
  useEffect(() => {
    if (loaded && !loading && !error && workspaces.length === 0) {
      setCreating(true)
    }
  }, [error, loaded, loading, workspaces.length])
  useEffect(() => {
    if (!selectedId && workspaces.length > 0) {
      setSelectedId(workspaces[0].id)
    }
  }, [selectedId, workspaces])

  const dismissPanelSheet = () => {
    if (openSheet === 'page') {
      $shellSheet.set(null)
    }
  }

  const openCreate = () => {
    setCreating(true)
    dismissPanelSheet()
  }

  const selectWorkspace = (id: string) => {
    setCreating(false)
    setSelectedId(id)
    dismissPanelSheet()
  }

  const rpc = useCallback(async (method: string, params: Record<string, unknown>) => {
    if (!owner) {throw new Error('no owner')}
    return requestGatewayForAgent(owner.connectionId, owner.profile, method, { ...params, profile: owner.profile }, 15_000)
  }, [owner])

  const agentForMember = useCallback(
    (m: WorkspaceWireMember): SimplifiedAgent | undefined =>
      agents.find(a => {
        const o = agentOwner(a)
        return o.profile === m.profile && installIdFor(o.connectionId) === m.connection_id
      }),
    [agents, installIdFor]
  )

  const rowForChatMember = useCallback(
    (m: WorkspaceWireMember): SessionInfo | undefined =>
      sessions.find(row => sessionPinId(row) === m.resource_id && row.profile === m.profile && installIdFor(row.connection_id) === m.connection_id),
    [sessions, installIdFor]
  )

  const setGoalForChat = useCallback(
    async (ws: WorkspaceWire, row: SessionInfo) => {
      const agent = agents.find(a => a.profile === row.profile && installIdFor(a.connectionId) === installIdFor(row.connection_id))
      const target = agent ? agentOwner(agent) : owner
      if (!target) {return}
      try {
        await requestGatewayForAgent(
          target.connectionId, target.profile, 'workspaces.set_member_goal',
          { profile: target.profile, session_id: row.id, workspace_id: ws.id, name: ws.name, goal: ws.goal },
          15_000
        )
      } catch {
        // Best-effort: the reconciliation sweep on next load re-writes rows whose owner missed theirs.
      }
    },
    [agents, installIdFor, owner]
  )

  const addChat = async (ws: WorkspaceWire, row: SessionInfo) => {
    await setGoalForChat(ws, row)
    await rpc('workspaces.add_member', {
      id: ws.id, kind: 'chat',
      connection_id: installIdFor(row.connection_id),
      member_profile: row.profile || 'default',
      resource_id: sessionPinId(row),
    })
    await load()
  }

  // Reconciliation sweep (design H1/H9): re-write each chat member's goal snapshot on
  // its owner gateway — idempotent overwrite; covers a crash between the owner-first
  // state write and the membership write at filing time.
  const reconcileWorkspace = useCallback(
    async (ws: WorkspaceWire) => {
      await Promise.allSettled(
        ws.members.filter(m => m.kind === 'chat').map(m => {
          const row = rowForChatMember(m)
          return row ? setGoalForChat(ws, row) : Promise.resolve()
        })
      )
    },
    [rowForChatMember, setGoalForChat]
  )

  const removeChat = async (ws: WorkspaceWire, m: WorkspaceWireMember) => {
    const row = rowForChatMember(m)
    const agent = agentForMember(m)
    if (row && agent) {
      const o = agentOwner(agent)
      try {
        await requestGatewayForAgent(o.connectionId, o.profile, 'workspaces.clear_member_goal',
          { profile: o.profile, session_id: row.id }, 15_000)
      } catch { /* owner unreachable: membership removal still proceeds */ }
    }
    await rpc('workspaces.remove_member', { id: ws.id, kind: m.kind, connection_id: m.connection_id, member_profile: m.profile, resource_id: m.resource_id })
    await load()
  }

  const [notice, setNotice] = useState<string | null>(null)

  // Room takeover (design/20261226-workspaces.md M3): joining a Workspace moves the
  // room's authority to the Workspace owner — replicate the log, promote at epoch+1,
  // demote the old authority, then re-issue peer grants for cross-gateway members
  // (invite on each member's home gateway, register on the new authority).
  const takeoverRoom = async (room: (typeof rooms)[number]): Promise<'took' | 'same' | 'failed'> => {
    if (!owner) {return 'failed'}
    const oldRoute = { connectionId: room.binding.connectionId, profile: room.binding.profile }
    if (installIdFor(oldRoute.connectionId) === installIdFor(owner.connectionId)) {return 'same'}
    const newRoute = { connectionId: owner.connectionId || 'local', profile: owner.profile }
    const state = await canonicalGroupRequest<{ driver_status?: { working?: boolean } }>(
      oldRoute, 'groups.state', { room_id: room.room.room_id }
    )
    if (state?.driver_status?.working) {throw new Error('room is working')}
    await canonicalGroupRequest(oldRoute, 'groups.stop', {
      room_id: room.room.room_id, cancel_id: `workspace-join:${room.room.room_id}`,
    })
    let cursor = 0
    for (let page = 0; page < 1000; page++) {
      const logPage = await canonicalGroupRequest<{ cursor?: number; has_more?: boolean }>(
        oldRoute, 'groups.log', { room_id: room.room.room_id, since_seq: cursor, limit: 500 }
      )
      const replicated = await canonicalGroupRequest<{ stored_seq?: number; caught_up?: boolean }>(
        newRoute, 'groups.replicate',
        { room_id: room.room.room_id, room_name: room.name, members: room.room.members, page: logPage }
      )
      cursor = replicated.stored_seq ?? logPage.cursor ?? cursor
      if (replicated.caught_up || !logPage.has_more) {break}
    }
    const promoted = await canonicalGroupRequest<{ authority_gateway_id?: string; authority_epoch?: number }>(
      newRoute, 'groups.promote', { room_id: room.room.room_id, confirm: true, reason: 'workspace-join' }
    )
    try {
      await canonicalGroupRequest(oldRoute, 'groups.demote', {
        room_id: room.room.room_id,
        observed_gateway_id: promoted.authority_gateway_id ?? '',
        observed_epoch: promoted.authority_epoch ?? 0,
      })
    } catch { /* old authority unreachable: its epoch is fenced anyway once it observes the claim */ }
    // Re-issue peer grants under the new authority (best-effort per member; failures
    // surface via the caller's notice, membership still lands under the new authority).
    let peersOk = true
    for (const member of room.room.members ?? []) {
      const target = member.target as { kind?: string; installation_id?: string; profile?: string } | undefined
      if (target?.kind !== 'peer' || !target.installation_id || !target.profile) {continue}
      const targetConn = connectionForInstall(target.installation_id)
      if (!targetConn) { peersOk = false; continue }
      try {
        const invite = await canonicalGroupRequest<{
          grant: string; target_profile: string; catalog: Record<string, unknown>; endpoint: { url: string }
        }>(
          { connectionId: targetConn, profile: target.profile }, 'groups.peer.invite',
          {
            room_id: room.room.room_id,
            home_install_id: promoted.authority_gateway_id ?? '',
            authority_gateway_id: promoted.authority_gateway_id ?? '',
            authority_epoch: promoted.authority_epoch ?? 0,
            member_id: member.member_id, ttl_seconds: 3600,
          }
        )
        await canonicalGroupRequest(newRoute, 'groups.peer.register', {
          room_id: room.room.room_id, member_id: member.member_id,
          target_url: invite.endpoint.url, target_profile: invite.target_profile,
          grant: invite.grant, catalog: invite.catalog,
        })
      } catch { peersOk = false }
    }
    if (!peersOk) {setNotice(room.name)}
    return 'took'
  }

  const addRoom = async (ws: WorkspaceWire, room: (typeof rooms)[number]) => {
    setNotice(null)
    let outcome: 'took' | 'same' | 'failed' = 'failed'
    try {
      outcome = await takeoverRoom(room)
    } catch {
      outcome = 'failed'
    }
    const takenOver = outcome !== 'failed'
    if (takenOver && owner) {
      await rpc('workspaces.add_member', {
        id: ws.id, kind: 'room',
        connection_id: installIdFor(owner.connectionId),
        member_profile: owner.profile,
        resource_id: room.room.room_id,
      })
    } else {
      setNotice(room.name)
      await rpc('workspaces.add_member', {
        id: ws.id, kind: 'room',
        connection_id: installIdFor(room.binding.connectionId),
        member_profile: room.binding.profile,
        resource_id: room.room.room_id,
      })
    }
    await load()
  }

  const removeRoom = async (ws: WorkspaceWire, m: WorkspaceWireMember) => {
    await rpc('workspaces.remove_member', { id: ws.id, kind: m.kind, connection_id: m.connection_id, member_profile: m.profile, resource_id: m.resource_id })
    await load()
  }

  if (!owner) {
    return (
      <Panel onClose={onClose}>
        <PanelHeader subtitle={copy.subtitle} title={copy.title} />
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm opacity-70 sm:p-6">
          <p>—</p>
        </div>
      </Panel>
    )
  }

  const ownerOptions = owners.map(a => {
    const o = agentOwner(a)
    const key = JSON.stringify([o.connectionId, o.profile])
    return <option key={key} value={key}>{a.label} · {a.gateway}</option>
  })
  const ownerValue = ownerKey || ownerKeyStr
  const selectOwner = (
    <select
      aria-label={ownerAgent?.label}
      className="workspaces-select"
      id={portal ? ownerSelectId : undefined}
      onChange={e => setOwnerKey(e.target.value)}
      value={ownerValue}
    >
      {ownerOptions}
    </select>
  )

  const heading = creating
    ? { title: copy.createTitle }
    : selected
      ? { title: selected.name }
      : { title: copy.title }

  return (
    <Panel
      compactNav={
        portal && widthClass === 'compact'
          ? {
              label: panelOpen ? t.simplifiedAgents.hidePanel : t.simplifiedAgents.showPanel,
              onToggle: togglePageSidebar,
              open: panelOpen
            }
          : undefined
      }
      contentClassName="workspaces-page page-stage"
      onClose={onClose}
      titlebarActions={portal && widthClass !== 'compact' ? <WorkspacesPanelToggle open={panelOpen} /> : undefined}
    >
      {portal && (
        <PageSidebarPanel
          action={
            <Button className="new-agent-row" onClick={openCreate} variant="secondary">
              <Codicon name="add" />
              <span className="new-agent-row-label">{copy.createTitle}</span>
            </Button>
          }
          title={copy.title}
        >
          <div className="workspaces-owner">
            <label className="workspaces-owner-label" htmlFor={ownerSelectId}>{ownerAgent?.label}</label>
            {selectOwner}
          </div>
          <PageSidebarList>
            {workspaces.map(ws => (
              <PageSidebarRow
                aria-label={ws.name}
                current={!creating && ws.id === selectedId}
                key={ws.id}
                onClick={() => selectWorkspace(ws.id)}
              >
                <Codicon aria-hidden className="page-sidebar-glyph" name="folder-library" />
                <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                <span className="page-sidebar-meta">{ws.members.length}</span>
              </PageSidebarRow>
            ))}
          </PageSidebarList>
        </PageSidebarPanel>
      )}

      <div className={portal ? 'workspaces-stage' : 'workspaces-classic'} data-scrolls={portal ? '' : undefined}>
        {!portal && (
          <div className="workspaces-classic-bar">
            <label className="workspaces-owner">
              <span className="workspaces-owner-label">{ownerAgent?.label}</span>
              {selectOwner}
            </label>
            {workspaces.length > 0 && (
              <select
                aria-label={copy.title}
                className="workspaces-select"
                onChange={e => selectWorkspace(e.target.value)}
                value={selectedId ?? ''}
              >
                {workspaces.map(ws => (
                  <option key={ws.id} value={ws.id}>{ws.name}</option>
                ))}
              </select>
            )}
            <Button onClick={openCreate} variant="secondary">
              <Codicon name="add" />
              {copy.createTitle}
            </Button>
          </div>
        )}

        <PanelHeader subtitle={copy.subtitle} title={heading.title} />

        {error && <p className="workspaces-error" role="alert">{error}</p>}
        {notice && <p className="workspaces-notice">{notice} — {copy.takeoverDeferred}</p>}

        {creating ? (
          <CreateWorkspaceForm
            copy={copy}
            onCancel={() => setCreating(false)}
            onCreate={async (name, goal) => {
              const res = await rpc('workspaces.create', { name, goal }) as { workspace?: WorkspaceWire }
              setCreating(false)
              await load()
              if (res.workspace?.id) {
                setSelectedId(res.workspace.id)
              }
            }}
          />
        ) : selected ? (
          <WorkspaceDetail
            agentLabel={(m) => agentForMember(m)?.label ?? m.profile}
            copy={copy}
            key={selected.id}
            onAddChat={row => void addChat(selected, row)}
            onAddRoom={r => void addRoom(selected, r)}
            onDelete={async () => {
              await rpc('workspaces.delete', { id: selected.id })
              setSelectedId(null)
              await load()
            }}
            onOpenChat={row => { onClose(); void navigate(sessionRoute(row.id)) }}
            onOpenRoom={room => { onClose(); openGroupChat(bindGatewayGroupRoom(room), 'key') }}
            onReconcile={() => void reconcileWorkspace(selected)}
            onRemoveChat={m => void removeChat(selected, m)}
            onRemoveRoom={m => void removeRoom(selected, m)}
            onSaveGoal={async goal => {
              await rpc('workspaces.update', { id: selected.id, goal })
              const updated = { ...selected, goal }
              await Promise.allSettled(
                selected.members.filter(m => m.kind === 'chat').map(m => {
                  const row = rowForChatMember(m)
                  return row ? setGoalForChat(updated, row) : Promise.resolve()
                })
              )
              await load()
            }}
            resolveChat={rowForChatMember}
            resolveRoom={(m) => rooms.find(r => r.room.room_id === m.resource_id && installIdFor(r.binding.connectionId) === m.connection_id)}
            rooms={rooms}
            sessions={sessions.filter(r => !r.hidden && !r.archived)}
            workspace={selected}
          />
        ) : loading ? (
          <p className="workspaces-status">…</p>
        ) : (
          <EmptyState
            action={<Button onClick={openCreate} variant="secondary">{copy.create}</Button>}
            className="workspaces-empty"
            description={copy.emptyWorkspaces}
            title={copy.title}
          />
        )}
      </div>
    </Panel>
  )
}

function CreateWorkspaceForm(props: {
  copy: ReturnType<typeof useWorkspacesCopy>
  onCancel: () => void
  onCreate: (name: string, goal: string) => Promise<void>
}) {
  const { copy } = props
  const [name, setName] = useState('')
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <PageCard as="section" className="workspaces-form-card">
      <form
        className="workspaces-form"
        onSubmit={e => {
          e.preventDefault()
          if (!name.trim() || busy) {
            return
          }
          setBusy(true)
          void props.onCreate(name.trim(), goal).finally(() => setBusy(false))
        }}
      >
        <label className="workspaces-field">
          <span className="workspaces-field-label">{copy.nameLabel}</span>
          <Input
            maxLength={25}
            onChange={e => setName(e.target.value)}
            placeholder={copy.namePlaceholder}
            value={name}
          />
        </label>
        <label className="workspaces-field">
          <span className="workspaces-field-label">{copy.goalLabel}</span>
          <Textarea
            maxLength={500}
            onChange={e => setGoal(e.target.value)}
            placeholder={copy.goalPlaceholder}
            rows={3}
            value={goal}
          />
        </label>
        <div className="workspaces-form-actions">
          <Button disabled={!name.trim() || busy} type="submit">
            {copy.create}
          </Button>
          <Button onClick={props.onCancel} type="button" variant="ghost">
            {copy.cancel}
          </Button>
        </div>
      </form>
    </PageCard>
  )
}

function SectionHeader(props: {
  action?: React.ReactNode
  count: number
  label: string
  onToggle: () => void
  open: boolean
}) {
  return (
    <div className="workspaces-section-head">
      <button className="workspaces-section-toggle" onClick={props.onToggle} type="button">
        <Codicon aria-hidden className="workspaces-section-chevron" name={props.open ? 'chevron-down' : 'chevron-right'} />
        <span>{props.label}</span>
        <span className="workspaces-count">{props.count}</span>
      </button>
      {props.action && <span className="workspaces-section-action">{props.action}</span>}
    </div>
  )
}

type RoomRow = ReturnType<typeof useGatewayGroupRooms>[number]

function WorkspaceDetail(props: {
  agentLabel: (m: WorkspaceWireMember) => string
  copy: ReturnType<typeof useWorkspacesCopy>
  onAddChat: (row: SessionInfo) => void
  onAddRoom: (r: RoomRow) => void
  onDelete: () => Promise<void>
  onOpenChat: (row: SessionInfo) => void
  onOpenRoom: (r: RoomRow) => void
  onReconcile: () => void
  onRemoveChat: (m: WorkspaceWireMember) => void
  onRemoveRoom: (m: WorkspaceWireMember) => void
  onSaveGoal: (goal: string) => Promise<void>
  resolveChat: (m: WorkspaceWireMember) => SessionInfo | undefined
  resolveRoom: (m: WorkspaceWireMember) => RoomRow | undefined
  rooms: RoomRow[]
  sessions: SessionInfo[]
  workspace: WorkspaceWire
}) {
  const { copy, workspace: ws } = props
  const onReconcile = props.onReconcile
  const [goalDraft, setGoalDraft] = useState(ws.goal)
  const [editingGoal, setEditingGoal] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [chatsOpen, setChatsOpen] = useState(true)
  const [roomsOpen, setRoomsOpen] = useState(true)
  const [showAddChat, setShowAddChat] = useState(false)
  const [showAddRoom, setShowAddRoom] = useState(false)
  const [reconciledFor, setReconciledFor] = useState<string | null>(null)
  useEffect(() => {
    if (reconciledFor !== ws.id) {
      setReconciledFor(ws.id)
      onReconcile()
    }
  }, [ws.id, reconciledFor, onReconcile])

  const chatMembers = ws.members.filter(m => m.kind === 'chat')
  const roomMembers = ws.members.filter(m => m.kind === 'room')
  const memberRoots = new Set(chatMembers.map(m => m.resource_id))
  const memberRoomIds = new Set(roomMembers.map(m => m.resource_id))
  const addableChats = props.sessions.filter(r => !memberRoots.has(sessionPinId(r)))
  const addableRooms = props.rooms.filter(r => !memberRoomIds.has(r.room.room_id))

  const chatsByAgent = new Map<string, WorkspaceWireMember[]>()
  for (const m of chatMembers) {
    const label = props.agentLabel(m)
    const group = chatsByAgent.get(label) ?? []
    group.push(m)
    chatsByAgent.set(label, group)
  }

  const removeButton = (onRemove: () => void) => (
    <Button
      aria-label={copy.remove}
      className="workspaces-row-remove"
      onClick={onRemove}
      size="icon-xs"
      type="button"
      variant="ghost"
    >
      <Codicon name="close" />
    </Button>
  )

  return (
    <div className="workspaces-detail">
      <section className="workspaces-section">
        <SectionHeader
          action={(
            <Button
              aria-label={copy.goalLabel}
              onClick={() => setEditingGoal(v => !v)}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <Codicon name="edit" />
            </Button>
          )}
          count={ws.goal.length}
          label={copy.goalLabel}
          onToggle={() => setEditingGoal(v => !v)}
          open={editingGoal}
        />
        {editingGoal ? (
          <PageCard as="section" className="workspaces-card">
            <form
              className="workspaces-goal-form"
              onSubmit={e => {
                e.preventDefault()
                void props.onSaveGoal(goalDraft).then(() => setEditingGoal(false))
              }}
            >
              <Textarea
                maxLength={500}
                onChange={e => setGoalDraft(e.target.value)}
                placeholder={copy.goalPlaceholder}
                rows={3}
                value={goalDraft}
              />
              <div className="workspaces-form-actions">
                <Button type="submit">{copy.save}</Button>
                <Button
                  onClick={() => { setEditingGoal(false); setGoalDraft(ws.goal) }}
                  type="button"
                  variant="ghost"
                >
                  {copy.cancel}
                </Button>
              </div>
            </form>
          </PageCard>
        ) : (
          <PageCard className="workspaces-card">
            <p className="workspaces-goal-text">{ws.goal || '—'}</p>
          </PageCard>
        )}
      </section>

      <section className="workspaces-section">
        <SectionHeader
          action={(
            <Button
              aria-label={copy.addChat}
              onClick={() => setShowAddChat(v => !v)}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <Codicon name="add" />
            </Button>
          )}
          count={chatMembers.length}
          label={copy.chats}
          onToggle={() => setChatsOpen(v => !v)}
          open={chatsOpen}
        />
        {chatsOpen && (
          <>
            {chatMembers.length === 0 ? (
              <PageCard className="workspaces-card">
                <p className="workspaces-empty-line">{copy.noMembers}</p>
              </PageCard>
            ) : (
              <PageCard className="workspaces-card workspaces-chat-groups">
                {[...chatsByAgent.entries()].map(([label, members]) => (
                  <div className="workspaces-chat-group" key={label}>
                    <div className="workspaces-chat-agent">
                      <span className="workspaces-avatar">{label.slice(0, 1).toUpperCase()}</span>
                      <span className="workspaces-chat-agent-name">{label}</span>
                      <span className="workspaces-count">{members.length}</span>
                    </div>
                    {members.map(m => {
                      const row = props.resolveChat(m)
                      if (!row) {
                        return (
                          <div
                            className="workspaces-row workspaces-row-ghost"
                            key={`${m.connection_id}:${m.profile}:${m.resource_id}`}
                          >
                            <span className="workspaces-row-id">{m.resource_id}</span>
                            <span className="workspaces-row-meta">{compactAgo(undefined)}</span>
                            {removeButton(() => props.onRemoveChat(m))}
                          </div>
                        )
                      }
                      return (
                        <div
                          className="workspaces-row group"
                          key={`${m.connection_id}:${m.profile}:${m.resource_id}`}
                        >
                          <span
                            className="workspaces-dot"
                            data-tone={row.is_active ? 'active' : row.unread ? 'unread' : undefined}
                          />
                          <button
                            className="workspaces-row-title"
                            onClick={() => props.onOpenChat(row)}
                            type="button"
                          >
                            {row.title || row.preview || row.id}
                          </button>
                          <span className="workspaces-row-meta">
                            {compactAgo(row.last_active ?? row.started_at)}
                          </span>
                          {removeButton(() => props.onRemoveChat(m))}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </PageCard>
            )}
            {showAddChat && addableChats.length > 0 && (
              <select
                aria-label={copy.addChat}
                className="workspaces-select workspaces-add-select"
                defaultValue=""
                onChange={e => {
                  const row = addableChats.find(r => r.id === e.target.value)
                  if (row) {
                    props.onAddChat(row)
                  }
                  setShowAddChat(false)
                }}
              >
                <option disabled value="">{copy.addChat}</option>
                {addableChats.map(r => (
                  <option key={r.id} value={r.id}>{r.title || r.preview || r.id}</option>
                ))}
              </select>
            )}
          </>
        )}
      </section>

      <section className="workspaces-section">
        <SectionHeader
          action={(
            <Button
              aria-label={copy.addRoom}
              onClick={() => setShowAddRoom(v => !v)}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <Codicon name="add" />
            </Button>
          )}
          count={roomMembers.length}
          label={copy.rooms}
          onToggle={() => setRoomsOpen(v => !v)}
          open={roomsOpen}
        />
        {roomsOpen && (
          <>
            {roomMembers.length === 0 ? (
              <PageCard className="workspaces-card">
                <p className="workspaces-empty-line">{copy.noMembers}</p>
              </PageCard>
            ) : (
              <PageCard className="workspaces-card">
                <div className="workspaces-rooms">
                  {roomMembers.map(m => {
                    const room = props.resolveRoom(m)
                    const handles = room?.members.map(mm => mm.display_name || mm.handle || mm.member_id).filter(Boolean)
                    return (
                      <div
                        className={room ? 'workspaces-row group' : 'workspaces-row workspaces-row-ghost'}
                        key={`${m.connection_id}:${m.profile}:${m.resource_id}`}
                      >
                        <span className="workspaces-room-icon">
                          <Codicon name="people" />
                        </span>
                        <span className="workspaces-room-copy">
                          {room ? (
                            <button
                              className="workspaces-row-title"
                              onClick={() => props.onOpenRoom(room)}
                              type="button"
                            >
                              {room.name}
                            </button>
                          ) : (
                            <span className="workspaces-row-id">{m.resource_id}</span>
                          )}
                          <span className="workspaces-row-sub">
                            {room && handles && handles.length > 0 ? handles.join(' · ') : props.agentLabel(m)}
                          </span>
                        </span>
                        <span className="workspaces-row-meta">
                          {room ? compactAgo(room.updatedAt / 1000) : ''}
                        </span>
                        {removeButton(() => props.onRemoveRoom(m))}
                      </div>
                    )
                  })}
                </div>
              </PageCard>
            )}
            {showAddRoom && addableRooms.length > 0 && (
              <select
                aria-label={copy.addRoom}
                className="workspaces-select workspaces-add-select"
                defaultValue=""
                onChange={e => {
                  const room = addableRooms.find(r => r.room.room_id === e.target.value)
                  if (room) {
                    props.onAddRoom(room)
                  }
                  setShowAddRoom(false)
                }}
              >
                <option disabled value="">{copy.addRoom}</option>
                {addableRooms.map(r => (
                  <option key={r.key} value={r.room.room_id}>{r.name}</option>
                ))}
              </select>
            )}
          </>
        )}
      </section>

      <div className="workspaces-danger">
        {confirmDelete ? (
          <Button
            onClick={() => void props.onDelete()}
            type="button"
            variant="destructiveOutline"
          >
            {copy.deleteWorkspace}?
          </Button>
        ) : (
          <Button
            className="workspaces-delete"
            onClick={() => setConfirmDelete(true)}
            type="button"
            variant="ghost"
          >
            {copy.deleteWorkspace}
          </Button>
        )}
      </div>
    </div>
  )
}
