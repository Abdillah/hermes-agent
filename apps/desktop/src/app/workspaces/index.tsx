import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { agentOwner, type SimplifiedAgent, useSimplifiedAgents } from '@/app/chat/sidebar/use-simplified-agents'
import { sessionRoute } from '@/app/routes'
import { Codicon } from '@/components/ui/codicon'
import type { SessionInfo } from '@/hermes'
import { bindGatewayGroupRoom, useGatewayGroupRooms } from '@/plugins/hermes-bots/canonical-group-registry'
import { canonicalGroupRequest } from '@/plugins/hermes-bots/canonical-groups'
import { openGroupChat } from '@/plugins/hermes-bots/group-chat-view'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { requestGatewayForAgent } from '@/store/gateway'
import { $sessions, sessionPinId } from '@/store/session'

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

export function WorkspacesView({ onClose }: WorkspacesViewProps) {
  const copy = useWorkspacesCopy()
  const navigate = useNavigate()
  const sessions = useStore($sessions)
  const registry = useStore($connectionsRegistry)
  const { agents } = useSimplifiedAgents(sessions)
  const rooms = useGatewayGroupRooms()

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
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [loading, setLoading] = useState(false)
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
    }
  }, [owner])

  // Keyed by the owner *key*, not object identity: a roster refresh must not
  // reset the entered workspace (load itself is re-created per owner object).
  const ownerKeyStr = owner ? JSON.stringify([owner.connectionId, owner.profile]) : ''
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    setSelectedId(null)
    void loadRef.current()
  }, [ownerKeyStr])

  const selected = workspaces.find(w => w.id === selectedId) ?? null

  // Auto-select the first workspace once loaded; an empty owner opens the
  // creation prompt immediately (the switcher's create entry does the same later).
  useEffect(() => {
    if (!loading && workspaces.length === 0) {
      setCreating(true)
    }
  }, [loading, workspaces.length])
  useEffect(() => {
    if (!selectedId && workspaces.length > 0) {
      setSelectedId(workspaces[0].id)
    }
  }, [selectedId, workspaces])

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
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm opacity-70 sm:p-6">
          <p>—</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Keep in sync with OVERLAY_TOP_CLEARANCE in app/overlays/overlay-view.tsx */}
      <header className="shrink-0 px-4 pt-[calc(var(--titlebar-height)/2-0.4375rem)] sm:px-6">
        <h1 className="text-2xl font-semibold">{copy.title}</h1>
        <p className="mt-1 text-sm opacity-70">{copy.subtitle}</p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
          {/* Workspace switcher — peer of Chats' New-chat row; create lives here too. */}
          <div className="relative">
            <button
              className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm hover:bg-white/10"
              onClick={() => setSwitcherOpen(v => !v)}
              type="button"
            >
              <Codicon name="folder-library" />
              <span className="truncate font-medium">{selected?.name ?? copy.createTitle}</span>
              <Codicon className="ml-auto shrink-0 opacity-60" name="chevron-down" />
            </button>
            {switcherOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setSwitcherOpen(false)} />
                <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-white/10 bg-[#14141c] p-1 shadow-xl">
                  {workspaces.filter(w => !w.archived).map(w => (
                    <button
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-white/10"
                      key={w.id}
                      onClick={() => { setSelectedId(w.id); setSwitcherOpen(false) }}
                      type="button"
                    >
                      <span className="truncate">{w.name}</span>
                      {w.id === selected?.id && <Codicon className="ml-auto shrink-0" name="check" />}
                    </button>
                  ))}
                  <div className="mx-2 my-1 border-t border-white/10" />
                  <button
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-white/10"
                    onClick={() => { setCreating(true); setSwitcherOpen(false) }}
                    type="button"
                  >
                    <Codicon name="plus" /> {copy.createTitle}
                  </button>
                </div>
              </>
            )}
          </div>

          <label className="block text-xs uppercase opacity-60">
            {ownerAgent?.label}
            <select
              className="mt-1 block w-full rounded border bg-transparent px-2 py-1 text-sm normal-case"
              onChange={e => setOwnerKey(e.target.value)}
              value={ownerKey || JSON.stringify([owner.connectionId, owner.profile])}
            >
              {owners.map(a => {
                const o = agentOwner(a)
                const key = JSON.stringify([o.connectionId, o.profile])
                return <option key={key} value={key}>{a.label} · {a.gateway}</option>
              })}
            </select>
          </label>

          {error && <p className="text-sm text-red-500">{error}</p>}
          {notice && <p className="text-sm opacity-70">{notice} — {copy.takeoverDeferred}</p>}
          {loading && workspaces.length === 0 && <p className="text-sm opacity-60">…</p>}

          {creating && (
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
          )}

      {selected && (
        <WorkspaceDetail
          agentLabel={(m) => agentForMember(m)?.label ?? m.profile}
          copy={copy}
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
      )}
        </div>
      </div>
    </div>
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
    <form
      className="space-y-3 rounded-lg border border-white/10 bg-white/[0.03] p-4"
      onSubmit={e => {
        e.preventDefault()
        if (!name.trim() || busy) {
          return
        }
        setBusy(true)
        void props.onCreate(name.trim(), goal).finally(() => setBusy(false))
      }}
    >
      <h2 className="text-sm font-medium">{copy.createTitle}</h2>
      <label className="block text-xs opacity-70">
        {copy.nameLabel}
        <input
          className="mt-1 block w-full rounded border border-white/10 bg-transparent px-2 py-1.5 text-sm"
          maxLength={25}
          onChange={e => setName(e.target.value)}
          placeholder={copy.namePlaceholder}
          value={name}
        />
      </label>
      <label className="block text-xs opacity-70">
        {copy.goalLabel}
        <textarea
          className="mt-1 block w-full rounded border border-white/10 bg-transparent px-2 py-1.5 text-sm"
          maxLength={500}
          onChange={e => setGoal(e.target.value)}
          placeholder={copy.goalPlaceholder}
          rows={3}
          value={goal}
        />
      </label>
      <div className="flex gap-2">
        <button
          className="rounded border border-white/15 px-3 py-1.5 text-sm disabled:opacity-40"
          disabled={!name.trim() || busy}
          type="submit"
        >
          {copy.create}
        </button>
        <button className="px-3 py-1.5 text-sm opacity-70 hover:opacity-100" onClick={props.onCancel} type="button">
          {copy.cancel}
        </button>
      </div>
    </form>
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
    <div className="flex items-center gap-1">
      <button
        className="flex items-center gap-1.5 text-[13px] font-medium"
        onClick={props.onToggle}
        type="button"
      >
        <Codicon className="opacity-60" name={props.open ? 'chevron-down' : 'chevron-right'} />
        {props.label}
        <span className="text-xs font-normal opacity-50">{props.count}</span>
      </button>
      {props.action && <span className="ml-auto shrink-0">{props.action}</span>}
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
    <button
      aria-label={copy.remove}
      className="shrink-0 rounded px-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
      onClick={onRemove}
      type="button"
    >
      <Codicon name="close" />
    </button>
  )

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <SectionHeader
          action={(
            <button
              aria-label={copy.goalLabel}
              className="rounded px-1 opacity-70 hover:opacity-100"
              onClick={() => setEditingGoal(v => !v)}
              type="button"
            >
              <Codicon name="edit" />
            </button>
          )}
          count={ws.goal.length}
          label={copy.goalLabel}
          onToggle={() => setEditingGoal(v => !v)}
          open={editingGoal}
        />
        {editingGoal ? (
          <form
            className="space-y-2"
            onSubmit={e => {
              e.preventDefault()
              void props.onSaveGoal(goalDraft).then(() => setEditingGoal(false))
            }}
          >
            <textarea
              className="block w-full rounded border border-white/10 bg-transparent px-2 py-1.5 text-sm"
              maxLength={500}
              onChange={e => setGoalDraft(e.target.value)}
              placeholder={copy.goalPlaceholder}
              rows={3}
              value={goalDraft}
            />
            <div className="flex gap-2">
              <button className="rounded border border-white/15 px-3 py-1.5 text-sm" type="submit">
                {copy.save}
              </button>
              <button
                className="px-3 py-1.5 text-sm opacity-70 hover:opacity-100"
                onClick={() => { setEditingGoal(false); setGoalDraft(ws.goal) }}
                type="button"
              >
                {copy.cancel}
              </button>
            </div>
          </form>
        ) : (
          <p className="whitespace-pre-wrap rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm">
            {ws.goal || '—'}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <SectionHeader
          action={(
            <button
              aria-label={copy.addChat}
              className="rounded px-1 opacity-70 hover:opacity-100"
              onClick={() => setShowAddChat(v => !v)}
              type="button"
            >
              <Codicon name="add" />
            </button>
          )}
          count={chatMembers.length}
          label={copy.chats}
          onToggle={() => setChatsOpen(v => !v)}
          open={chatsOpen}
        />
        {chatsOpen && (
          <>
            {chatMembers.length === 0 ? (
              <p className="px-2 text-sm opacity-60">{copy.noMembers}</p>
            ) : (
              [...chatsByAgent.entries()].map(([label, members]) => (
                <div className="space-y-0.5" key={label}>
                  <div className="flex items-center gap-2 px-2 pt-2 text-sm">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-medium">
                      {label.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate">{label}</span>
                    <span className="text-xs opacity-50">{members.length}</span>
                  </div>
                  {members.map(m => {
                    const row = props.resolveChat(m)
                    if (!row) {
                      return (
                        <div
                          className="group flex items-center gap-2 rounded-lg border border-dashed border-white/15 px-3 py-2 text-sm"
                          key={`${m.connection_id}:${m.profile}:${m.resource_id}`}
                        >
                          <span className="truncate font-mono text-xs opacity-60">{m.resource_id}</span>
                          <span className="ml-auto shrink-0 text-xs opacity-50">{compactAgo(undefined)}</span>
                          {removeButton(() => props.onRemoveChat(m))}
                        </div>
                      )
                    }
                    return (
                      <div
                        className="group flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-white/5"
                        key={`${m.connection_id}:${m.profile}:${m.resource_id}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.is_active ? 'bg-emerald-400' : row.unread ? 'bg-amber-400' : 'border border-white/40'}`}
                        />
                        <button
                          className="min-w-0 flex-1 truncate text-left hover:underline"
                          onClick={() => props.onOpenChat(row)}
                          type="button"
                        >
                          {row.title || row.preview || row.id}
                        </button>
                        <span className="shrink-0 text-xs opacity-50">
                          {compactAgo(row.last_active ?? row.started_at)}
                        </span>
                        {removeButton(() => props.onRemoveChat(m))}
                      </div>
                    )
                  })}
                </div>
              ))
            )}
            {showAddChat && addableChats.length > 0 && (
              <select
                className="block w-full rounded border border-white/10 bg-transparent px-2 py-1.5 text-sm"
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

      <section className="space-y-2">
        <SectionHeader
          action={(
            <button
              aria-label={copy.addRoom}
              className="rounded px-1 opacity-70 hover:opacity-100"
              onClick={() => setShowAddRoom(v => !v)}
              type="button"
            >
              <Codicon name="add" />
            </button>
          )}
          count={roomMembers.length}
          label={copy.rooms}
          onToggle={() => setRoomsOpen(v => !v)}
          open={roomsOpen}
        />
        {roomsOpen && (
          <>
            {roomMembers.length === 0 ? (
              <p className="px-2 text-sm opacity-60">{copy.noMembers}</p>
            ) : (
              <div className="space-y-0.5">
                {roomMembers.map(m => {
                  const room = props.resolveRoom(m)
                  const handles = room?.members.map(mm => mm.display_name || mm.handle || mm.member_id).filter(Boolean)
                  return (
                    <div
                      className={`group flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-white/5 ${room ? '' : 'border border-dashed border-white/15'}`}
                      key={`${m.connection_id}:${m.profile}:${m.resource_id}`}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10">
                        <Codicon name="people" />
                      </span>
                      <span className="min-w-0 flex-1">
                        {room ? (
                          <button
                            className="block w-full truncate text-left hover:underline"
                            onClick={() => props.onOpenRoom(room)}
                            type="button"
                          >
                            {room.name}
                          </button>
                        ) : (
                          <span className="block truncate font-mono text-xs opacity-60">{m.resource_id}</span>
                        )}
                        <span className="block truncate text-xs opacity-50">
                          {room && handles && handles.length > 0 ? handles.join(' · ') : props.agentLabel(m)}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs opacity-50">
                        {room ? compactAgo(room.updatedAt / 1000) : ''}
                      </span>
                      {removeButton(() => props.onRemoveRoom(m))}
                    </div>
                  )
                })}
              </div>
            )}
            {showAddRoom && addableRooms.length > 0 && (
              <select
                className="block w-full rounded border border-white/10 bg-transparent px-2 py-1.5 text-sm"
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

      <div>
        {confirmDelete ? (
          <button
            className="rounded border border-red-500/60 px-3 py-1.5 text-sm text-red-400"
            onClick={() => void props.onDelete()}
            type="button"
          >
            {copy.deleteWorkspace}?
          </button>
        ) : (
          <button
            className="text-xs opacity-60 hover:opacity-100"
            onClick={() => setConfirmDelete(true)}
            type="button"
          >
            {copy.deleteWorkspace}
          </button>
        )}
      </div>
    </div>
  )
}
